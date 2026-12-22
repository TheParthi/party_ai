import uuid

from fastapi import APIRouter

from app.ai.adapters.base import ProviderError
from app.api.deps import AdminPrincipal, DbDep, ProvidersDep, SessionsDep
from app.core import rate_limit
from app.core.errors import AppError
from app.models import Provider, ProviderCredential
from app.models.enums import ErrorCategory
from app.schemas.providers import (
    AvailableModel,
    ConfigurationStatus,
    ConnectionTest,
    CredentialInput,
    CredentialOut,
    ProviderCreate,
    ProviderDetail,
    ProviderOut,
    ProviderType,
    ProviderUpdate,
    RotationResult,
)
from app.services import catalog
from app.services.providers import ProviderService, TestOutcome, active_credential

router = APIRouter(tags=["providers"])

PROVIDER_CALLS = rate_limit.Limit("provider-admin-calls", 30, 60)

MESSAGES = {
    ErrorCategory.INVALID_CREDENTIAL: "The provider does not accept this API key.",
    ErrorCategory.UNAUTHORIZED: "The key is known, but it is not allowed to use this service.",
    ErrorCategory.RATE_LIMITED: "The provider is limiting requests. Wait a moment and try again.",
    ErrorCategory.QUOTA_EXHAUSTED: "The provider account has no quota or credit left.",
    ErrorCategory.PROVIDER_UNAVAILABLE: "The provider has a problem at its end. Try again later.",
    ErrorCategory.NETWORK: "The server could not reach the provider. Check the address and the network.",
    ErrorCategory.TIMEOUT: "The provider did not answer in time.",
    ErrorCategory.UNSUPPORTED_MODEL: "The provider does not offer this model or address.",
    ErrorCategory.INVALID_REQUEST: "The provider refused the request as not valid.",
    ErrorCategory.CONTENT_BLOCKED: "The provider's content policy blocked the request.",
    ErrorCategory.UNKNOWN: "The provider returned an answer that could not be understood.",
}


def present(provider: Provider, service: ProviderService) -> ProviderOut:
    adapter = service.registry.get(provider.provider_type)
    credential = active_credential(provider)
    status = ConfigurationStatus.CONFIGURED if credential else ConfigurationStatus.UNCONFIGURED
    return ProviderOut(
        id=provider.id,
        name=provider.name,
        provider_type=provider.provider_type,
        type_name=adapter.info.display_name if adapter else provider.provider_type,
        base_url=provider.base_url or (adapter.info.default_base_url if adapter else None),
        is_enabled=provider.is_enabled,
        configuration_status=status,
        connection_status=provider.connection_status,
        last_test_at=provider.last_test_at,
        last_test_latency_ms=provider.last_test_latency_ms,
        last_success_at=provider.last_success_at,
        last_failure_at=provider.last_failure_at,
        last_failure_category=provider.last_failure_category,
        capabilities=sorted(adapter.info.capabilities) if adapter else [],
        credential=_credential(credential) if credential else None,
        created_at=provider.created_at,
        updated_at=provider.updated_at,
    )


def _credential(credential: ProviderCredential) -> CredentialOut:
    return CredentialOut.model_validate(credential)


def _test(outcome: TestOutcome) -> ConnectionTest:
    message = MESSAGES[outcome.error_category] if outcome.error_category else "The connection works."
    return ConnectionTest(
        ok=outcome.ok,
        latency_ms=outcome.latency_ms,
        tested_at=outcome.tested_at,
        error_category=outcome.error_category,
        message=message,
    )


async def limit_provider_calls(sessions: SessionsDep, principal: AdminPrincipal) -> None:
    message = "Too many provider checks. Wait a minute and try again."
    await rate_limit.hit(sessions, PROVIDER_CALLS, str(principal.user.id), message)


@router.get("/provider-types")
async def list_provider_types(_: AdminPrincipal, service: ProvidersDep) -> list[ProviderType]:
    return [
        ProviderType(
            type=info.type,
            display_name=info.display_name,
            description=info.description,
            default_base_url=info.default_base_url,
            key_page_url=info.key_page_url,
            setup_hint=info.setup_hint,
            capabilities=sorted(info.capabilities),
        )
        for info in (adapter.info for adapter in service.registry.all())
    ]


@router.get("/providers")
async def list_providers(_: AdminPrincipal, db: DbDep, service: ProvidersDep) -> list[ProviderOut]:
    return [present(provider, service) for provider in await service.list_all(db)]


@router.post("/providers", status_code=201)
async def create_provider(
    body: ProviderCreate, principal: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> ProviderOut:
    return present(await service.create(db, principal.actor, **body.model_dump()), service)


@router.get("/providers/{provider_id}")
async def get_provider(
    provider_id: uuid.UUID, _: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> ProviderDetail:
    provider = await service.get(db, provider_id)
    history = [_credential(credential) for credential in provider.credentials]
    return ProviderDetail(**present(provider, service).model_dump(), credential_history=history)


@router.patch("/providers/{provider_id}")
async def update_provider(
    provider_id: uuid.UUID, body: ProviderUpdate, principal: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> ProviderOut:
    provider = await service.update(db, principal.actor, provider_id, name=body.name, base_url=body.base_url)
    return present(provider, service)


@router.post("/providers/{provider_id}/test")
async def test_provider(
    provider_id: uuid.UUID,
    principal: AdminPrincipal,
    db: DbDep,
    service: ProvidersDep,
    sessions: SessionsDep,
) -> ConnectionTest:
    """Make a minimal authenticated request. A failed test is still a 200: read `ok`."""
    await limit_provider_calls(sessions, principal)
    return _test(await service.test_connection(db, principal.actor, provider_id))


@router.post("/providers/{provider_id}/enable")
async def enable_provider(
    provider_id: uuid.UUID, principal: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> ProviderOut:
    """Needs an API key and a successful connection test."""
    return present(await service.set_enabled(db, principal.actor, provider_id, True), service)


@router.post("/providers/{provider_id}/disable")
async def disable_provider(
    provider_id: uuid.UUID, principal: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> ProviderOut:
    return present(await service.set_enabled(db, principal.actor, provider_id, False), service)


@router.get("/providers/{provider_id}/available-models")
async def available_models(
    provider_id: uuid.UUID,
    principal: AdminPrincipal,
    db: DbDep,
    service: ProvidersDep,
    sessions: SessionsDep,
) -> list[AvailableModel]:
    """Ask the provider which models this key can use."""
    await limit_provider_calls(sessions, principal)
    try:
        found = await service.discover_models(db, provider_id)
    except ProviderError as exc:
        raise AppError(MESSAGES[exc.category], code="provider_error", status_code=502) from None
    added = {model.model_identifier for model in await catalog.list_models(db, provider_id)}
    return [
        AvailableModel(
            identifier=model.identifier,
            display_name=model.display_name,
            context_window=model.context_window,
            max_output_tokens=model.max_output_tokens,
            already_added=model.identifier in added,
        )
        for model in found
    ]


@router.post("/providers/{provider_id}/credentials", status_code=201)
async def add_credential(
    provider_id: uuid.UUID, body: CredentialInput, principal: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> ProviderOut:
    """Store the first API key. It is encrypted and can never be read back."""
    key = body.api_key.get_secret_value()
    return present(await service.add_credential(db, principal.actor, provider_id, key), service)


@router.patch("/providers/{provider_id}/credentials")
async def replace_credential(
    provider_id: uuid.UUID, body: CredentialInput, principal: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> ProviderOut:
    """Replace the key immediately. The provider is turned off until the new key passes a test."""
    key = body.api_key.get_secret_value()
    return present(await service.replace_credential(db, principal.actor, provider_id, key), service)


@router.post("/providers/{provider_id}/credentials/rotate")
async def rotate_credential(
    provider_id: uuid.UUID,
    body: CredentialInput,
    principal: AdminPrincipal,
    db: DbDep,
    service: ProvidersDep,
    sessions: SessionsDep,
) -> RotationResult:
    """Test the new key and switch to it only if it works. Otherwise the current key stays in use."""
    await limit_provider_calls(sessions, principal)
    key = body.api_key.get_secret_value()
    provider, outcome = await service.rotate_credential(db, principal.actor, provider_id, key)
    return RotationResult(test=_test(outcome), provider=present(provider, service))


@router.delete("/providers/{provider_id}/credentials")
async def revoke_credential(
    provider_id: uuid.UUID, principal: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> ProviderOut:
    """Erase the stored key and turn the provider off. This does not revoke the key at the provider."""
    return present(await service.revoke_credential(db, principal.actor, provider_id), service)
