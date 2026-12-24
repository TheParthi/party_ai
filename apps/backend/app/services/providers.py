"""Provider configuration, sealed credentials and connection tests."""

import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.ai.adapters.base import DiscoveredModel, ProviderAdapter, ProviderContext, ProviderError
from app.ai.registry import ProviderRegistry
from app.core.config import Settings
from app.core.crypto import CredentialCipher, SealedCredential, WrappedKey, mask_secret
from app.core.errors import ConflictError, InvalidInputError, NotFoundError
from app.core.urls import check_address_is_public, normalize_base_url
from app.models import AiModel, Provider, ProviderCredential
from app.models.enums import AuditOutcome, ConnectionStatus, CredentialStatus, ErrorCategory
from app.services.audit import Actor, AuditAction, record


@dataclass(frozen=True)
class TestOutcome:
    ok: bool
    latency_ms: int
    tested_at: datetime
    error_category: ErrorCategory | None = None

    __test__ = False  # not a pytest class


class ProviderService:
    """Holds the process-wide collaborators; the database session is passed to each call."""

    def __init__(
        self,
        settings: Settings,
        registry: ProviderRegistry,
        cipher: CredentialCipher,
        http: httpx.AsyncClient,
    ) -> None:
        self.settings = settings
        self.registry = registry
        self.cipher = cipher
        self.http = http

    # --- Reading -----------------------------------------------------------------------------

    async def list_all(self, session: AsyncSession) -> list[Provider]:
        query = select(Provider).options(selectinload(Provider.credentials)).order_by(Provider.name)
        return list((await session.scalars(query)).all())

    async def get(self, session: AsyncSession, provider_id: uuid.UUID, *, lock: bool = False) -> Provider:
        query = (
            select(Provider)
            .where(Provider.id == provider_id)
            .options(selectinload(Provider.credentials))
            .execution_options(populate_existing=True)
        )
        if lock:
            query = query.with_for_update(of=Provider)
        provider = await session.scalar(query)
        if provider is None:
            raise NotFoundError("This provider does not exist.")
        return provider

    async def companies_asked(self, session: AsyncSession) -> list[str]:
        """Who receives questions at the moment, for the page about privacy."""
        asked = select(AiModel.id).where(AiModel.provider_id == Provider.id, AiModel.is_enabled)
        names = set()
        for provider in (
            await session.scalars(select(Provider).where(Provider.is_enabled, asked.exists()))
        ).all():
            adapter = self.registry.get(provider.provider_type)
            # A server with an address of its own is known only by the name that an administrator gave it.
            known = adapter is not None and adapter.info.default_base_url is not None
            names.add(adapter.info.display_name if adapter and known else provider.name)
        return sorted(names)

    def adapter_for(self, provider_type: str) -> ProviderAdapter:
        adapter = self.registry.get(provider_type)
        if adapter is None:
            raise InvalidInputError("This provider type is not supported.", code="unknown_provider_type")
        return adapter

    # --- Configuration -----------------------------------------------------------------------

    async def create(
        self, session: AsyncSession, actor: Actor, *, name: str, provider_type: str, base_url: str | None
    ) -> Provider:
        adapter = self.adapter_for(provider_type)
        url = await self._checked_base_url(adapter, base_url)
        await self._check_name_is_free(session, name)
        provider = Provider(
            name=name,
            provider_type=provider_type,
            base_url=url,
            created_by=actor.user.id if actor.user else None,
        )
        session.add(provider)
        await session.flush()
        details = {"name": name, "type": provider_type}
        record(session, actor, AuditAction.PROVIDER_CREATED, resource=_ref(provider), details=details)
        await session.commit()
        return await self.get(session, provider.id)

    async def _checked_base_url(self, adapter: ProviderAdapter, base_url: str | None) -> str | None:
        if adapter.info.default_base_url is not None:
            if base_url:
                raise InvalidInputError(f"{adapter.info.display_name} always uses its official address.")
            return None
        if not base_url:
            raise InvalidInputError("Enter the server's base URL.")
        allow_private = self.settings.provider_allow_private_urls
        url = normalize_base_url(base_url, allow_private=allow_private)
        await check_address_is_public(url, allow_private=allow_private)
        return url

    async def _check_name_is_free(self, session: AsyncSession, name: str) -> None:
        if await session.scalar(select(Provider.id).where(Provider.name == name)):
            raise ConflictError("A provider with this name already exists.", code="name_in_use")

    async def update(
        self,
        session: AsyncSession,
        actor: Actor,
        provider_id: uuid.UUID,
        *,
        name: str | None,
        base_url: str | None,
    ) -> Provider:
        provider = await self.get(session, provider_id, lock=True)
        changes: dict[str, object] = {}
        if name is not None and name != provider.name:
            await self._check_name_is_free(session, name)
            changes["name"] = {"from": provider.name, "to": name}
            provider.name = name
        if base_url is not None:
            url = await self._checked_base_url(self.adapter_for(provider.provider_type), base_url)
            if url != provider.base_url:
                if active_credential(provider):
                    # Otherwise anyone who can edit the address could have the stored key sent to it.
                    raise ConflictError(
                        "Revoke the API key before changing the address, then add the key again.",
                        code="credential_in_use",
                    )
                changes["base_url"] = {"from": provider.base_url, "to": url}
                provider.base_url = url
        if changes:
            record(session, actor, AuditAction.PROVIDER_UPDATED, resource=_ref(provider), details=changes)
            await session.commit()
        return await self.get(session, provider_id)

    async def set_enabled(
        self, session: AsyncSession, actor: Actor, provider_id: uuid.UUID, enabled: bool
    ) -> Provider:
        provider = await self.get(session, provider_id, lock=True)
        if enabled and active_credential(provider) is None:
            raise ConflictError("Add an API key before enabling this provider.", code="not_configured")
        if enabled and provider.connection_status is not ConnectionStatus.HEALTHY:
            raise ConflictError(
                "Run a successful connection test before enabling this provider.", code="not_tested"
            )
        if provider.is_enabled != enabled:
            provider.is_enabled = enabled
            action = AuditAction.PROVIDER_ENABLED if enabled else AuditAction.PROVIDER_DISABLED
            record(session, actor, action, resource=_ref(provider))
            await session.commit()
        return await self.get(session, provider_id)

    # --- Credentials -------------------------------------------------------------------------

    def _check_key(self, provider: Provider, api_key: str) -> None:
        if reason := self.adapter_for(provider.provider_type).check_key_format(api_key):
            raise InvalidInputError(reason, code="invalid_key_format")

    def _seal(self, provider: Provider, api_key: str, actor: Actor) -> ProviderCredential:
        credential_id = uuid.uuid4()
        sealed = self.cipher.seal(api_key, provider.id, credential_id)
        return ProviderCredential(
            id=credential_id,
            provider_id=provider.id,
            status=CredentialStatus.ACTIVE,
            masked_hint=mask_secret(api_key),
            encryption_version=sealed.version,
            key_id=sealed.wrapped_key.key_id,
            ciphertext=sealed.ciphertext,
            nonce=sealed.nonce,
            wrapped_key=sealed.wrapped_key.data,
            wrap_nonce=sealed.wrapped_key.nonce,
            created_by=actor.user.id if actor.user else None,
        )

    async def add_credential(
        self, session: AsyncSession, actor: Actor, provider_id: uuid.UUID, api_key: str
    ) -> Provider:
        provider = await self.get(session, provider_id, lock=True)
        if active_credential(provider):
            raise ConflictError(
                "This provider already has an API key. Replace or rotate it.", code="credential_exists"
            )
        self._check_key(provider, api_key)
        credential = self._seal(provider, api_key, actor)
        session.add(credential)
        _reset_connection(provider)
        record(
            session, actor, AuditAction.CREDENTIAL_ADDED, resource=_ref(provider), details=_hint(credential)
        )
        await session.commit()
        return await self.get(session, provider_id)

    async def replace_credential(
        self, session: AsyncSession, actor: Actor, provider_id: uuid.UUID, api_key: str
    ) -> Provider:
        """Swap the key at once. The provider stays off until the new key passes a test."""
        provider = await self.get(session, provider_id, lock=True)
        current = self._require_credential(provider)
        self._check_key(provider, api_key)
        credential = await self._swap(session, current, self._seal(provider, api_key, actor))
        _reset_connection(provider)
        record(
            session,
            actor,
            AuditAction.CREDENTIAL_REPLACED,
            resource=_ref(provider),
            details=_hint(credential),
        )
        await session.commit()
        return await self.get(session, provider_id)

    async def rotate_credential(
        self, session: AsyncSession, actor: Actor, provider_id: uuid.UUID, api_key: str
    ) -> tuple[Provider, TestOutcome]:
        """Test the new key first and swap only if it works, so requests are never interrupted."""
        provider = await self.get(session, provider_id)
        before = self._require_credential(provider)
        self._check_key(provider, api_key)
        await session.commit()  # do not hold a connection while waiting for the provider

        outcome = await self._try_connection(provider, api_key)
        provider = await self.get(session, provider_id, lock=True)
        current = active_credential(provider)
        if current is None or current.id != before.id:
            raise ConflictError("The API key was changed by someone else meanwhile. Check it and try again.")
        if outcome.ok:
            credential = await self._swap(session, current, self._seal(provider, api_key, actor))
            credential.last_success_at = outcome.tested_at
            _apply_outcome(provider, outcome)
        record(
            session,
            actor,
            AuditAction.CREDENTIAL_ROTATED,
            resource=_ref(provider),
            outcome=AuditOutcome.SUCCESS if outcome.ok else AuditOutcome.FAILURE,
            details={"error": outcome.error_category} if outcome.error_category else _hint(credential),
        )
        await session.commit()
        return await self.get(session, provider_id), outcome

    async def revoke_credential(
        self, session: AsyncSession, actor: Actor, provider_id: uuid.UUID
    ) -> Provider:
        """Erase the sealed key and turn the provider off."""
        provider = await self.get(session, provider_id, lock=True)
        credential = self._require_credential(provider)
        credential.erase(CredentialStatus.REVOKED, datetime.now(UTC))
        _reset_connection(provider)
        record(
            session, actor, AuditAction.CREDENTIAL_REVOKED, resource=_ref(provider), details=_hint(credential)
        )
        await session.commit()
        return await self.get(session, provider_id)

    @staticmethod
    def _require_credential(provider: Provider) -> ProviderCredential:
        credential = active_credential(provider)
        if credential is None:
            raise ConflictError("This provider has no API key yet.", code="not_configured")
        return credential

    @staticmethod
    async def _swap(
        session: AsyncSession, old: ProviderCredential, new: ProviderCredential
    ) -> ProviderCredential:
        old.erase(CredentialStatus.REPLACED, datetime.now(UTC))
        await session.flush()  # the unique index allows one active credential at any moment
        session.add(new)
        await session.flush()
        return new

    def open_credential(self, credential: ProviderCredential) -> str:
        """Decrypt a key for immediate use. Never store, log or return the result."""
        sealed = _sealed(credential)
        return self.cipher.open(sealed, credential.provider_id, credential.id)

    async def rewrap_all(self, session: AsyncSession) -> int:
        """Move every active credential to the current key-encryption key."""
        query = select(ProviderCredential).where(ProviderCredential.status == CredentialStatus.ACTIVE)
        credentials = (await session.scalars(query.with_for_update())).all()
        for credential in credentials:
            wrapped = self.cipher.rewrap(_sealed(credential), credential.provider_id, credential.id)
            credential.key_id, credential.wrap_nonce = wrapped.key_id, wrapped.nonce
            credential.wrapped_key = wrapped.data
        await session.commit()
        return len(credentials)

    # --- Calling the provider ----------------------------------------------------------------

    async def context_for(
        self, provider_type: str, base_url: str | None, api_key: str, timeout_seconds: float
    ) -> ProviderContext:
        adapter = self.adapter_for(provider_type)
        url = adapter.info.default_base_url or base_url or ""
        if adapter.info.default_base_url is None:
            await check_address_is_public(url, allow_private=self.settings.provider_allow_private_urls)
        connect = min(self.settings.provider_connect_timeout_seconds, timeout_seconds)
        timeout = httpx.Timeout(timeout_seconds, connect=connect)
        return ProviderContext(http=self.http, api_key=api_key, base_url=url, timeout=timeout)

    async def admin_context(self, provider: Provider, api_key: str) -> ProviderContext:
        seconds = self.settings.provider_test_timeout_seconds
        return await self.context_for(provider.provider_type, provider.base_url, api_key, seconds)

    async def _try_connection(self, provider: Provider, api_key: str) -> TestOutcome:
        context = await self.admin_context(provider, api_key)
        started = time.perf_counter()
        category = None
        try:
            await self.adapter_for(provider.provider_type).verify_connection(context)
        except ProviderError as exc:
            category = exc.category
        latency = round((time.perf_counter() - started) * 1000)
        return TestOutcome(category is None, latency, datetime.now(UTC), category)

    async def test_connection(
        self, session: AsyncSession, actor: Actor, provider_id: uuid.UUID
    ) -> TestOutcome:
        provider = await self.get(session, provider_id)
        credential = self._require_credential(provider)
        api_key = self.open_credential(credential)
        await session.commit()
        outcome = await self._try_connection(provider, api_key)

        provider = await self.get(session, provider_id, lock=True)
        current = active_credential(provider)
        if current is not None and current.id == credential.id:
            _apply_outcome(provider, outcome)
            values: dict[str, object] = {"last_success_at": outcome.tested_at}
            if not outcome.ok:
                values = {
                    "last_failure_at": outcome.tested_at,
                    "last_failure_category": outcome.error_category,
                }
            await session.execute(
                update(ProviderCredential)
                .where(ProviderCredential.id == credential.id)
                # A test is not a change to the credential, so keep its update date.
                .values(**values, updated_at=ProviderCredential.updated_at)
            )
        record(
            session,
            actor,
            AuditAction.CREDENTIAL_TESTED,
            resource=_ref(provider),
            outcome=AuditOutcome.SUCCESS if outcome.ok else AuditOutcome.FAILURE,
            details={"latency_ms": outcome.latency_ms, "error": outcome.error_category},
        )
        await session.commit()
        return outcome

    async def discover_models(self, session: AsyncSession, provider_id: uuid.UUID) -> list[DiscoveredModel]:
        """Models the provider offers for generating text, or that it does not describe."""
        provider = await self.get(session, provider_id)
        api_key = self.open_credential(self._require_credential(provider))
        await session.commit()
        context = await self.admin_context(provider, api_key)
        models = await self.adapter_for(provider.provider_type).list_models(context)
        return [model for model in models if model.supports_generation is not False]


def active_credential(provider: Provider) -> ProviderCredential | None:
    return next((c for c in provider.credentials if c.status is CredentialStatus.ACTIVE), None)


def _ref(provider: Provider) -> tuple[str, object]:
    return ("provider", provider.id)


def _hint(credential: ProviderCredential) -> dict[str, object]:
    return {"hint": credential.masked_hint}


def _reset_connection(provider: Provider) -> None:
    provider.is_enabled = False
    provider.connection_status = ConnectionStatus.UNTESTED


def _apply_outcome(provider: Provider, outcome: TestOutcome) -> None:
    provider.last_test_at = outcome.tested_at
    provider.last_test_latency_ms = outcome.latency_ms
    if outcome.ok:
        provider.connection_status = ConnectionStatus.HEALTHY
        provider.last_success_at = outcome.tested_at
    else:
        provider.connection_status = ConnectionStatus.FAILING
        provider.last_failure_at = outcome.tested_at
        provider.last_failure_category = outcome.error_category


def _sealed(credential: ProviderCredential) -> SealedCredential:
    if (
        credential.ciphertext is None
        or credential.nonce is None
        or credential.wrapped_key is None
        or credential.wrap_nonce is None
        or credential.key_id is None
    ):
        raise ConflictError("This API key has been erased.", code="not_configured")
    return SealedCredential(
        credential.encryption_version,
        credential.nonce,
        credential.ciphertext,
        WrappedKey(credential.key_id, credential.wrap_nonce, credential.wrapped_key),
    )
