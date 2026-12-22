"""The AI model catalogue. A model can be enabled only after its provider has confirmed it exists."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.adapters.base import DiscoveredModel, ProviderError
from app.core.errors import ConflictError, InvalidInputError, NotFoundError
from app.models import AiModel
from app.models.enums import AuditOutcome, ConfigSource, ErrorCategory, ModelAvailability
from app.services.audit import Actor, AuditAction, record
from app.services.providers import ProviderService, active_credential

_PRICE_FIELDS = ("input_price_per_million", "output_price_per_million", "price_currency")
_LIMIT_FIELDS = ("context_window", "max_output_tokens")


async def list_models(session: AsyncSession, provider_id: uuid.UUID | None = None) -> list[AiModel]:
    query = select(AiModel).order_by(AiModel.is_enabled.desc(), AiModel.display_name, AiModel.id)
    if provider_id:
        query = query.where(AiModel.provider_id == provider_id)
    return list((await session.scalars(query)).all())


async def get_model(session: AsyncSession, model_id: uuid.UUID, *, lock: bool = False) -> AiModel:
    query = select(AiModel).where(AiModel.id == model_id).execution_options(populate_existing=True)
    if lock:
        query = query.with_for_update(of=AiModel)
    model = await session.scalar(query)
    if model is None:
        raise NotFoundError("This model does not exist.")
    return model


def _check_prices(model: AiModel) -> None:
    prices = [getattr(model, field) for field in _PRICE_FIELDS]
    if any(value is None for value in prices) and any(value is not None for value in prices):
        raise InvalidInputError("Enter the input price, the output price and the currency together.")
    if model.price_verified and (prices[0] is None or not model.price_source):
        raise InvalidInputError("To mark prices as verified, enter them and say where they come from.")


async def create_model(
    session: AsyncSession, actor: Actor, providers: ProviderService, values: dict[str, Any]
) -> AiModel:
    """Add a model and, when the provider has a key, ask the provider about it straight away."""
    provider = await providers.get(session, values["provider_id"])
    exists = select(AiModel.id).where(
        AiModel.provider_id == provider.id, AiModel.model_identifier == values["model_identifier"]
    )
    if await session.scalar(exists):
        raise ConflictError("This provider already has a model with this identifier.", code="model_exists")
    model = AiModel(**values)
    model.price_verified = bool(values.get("price_verified"))
    _check_prices(model)
    session.add(model)
    await session.flush()
    details = {"provider": provider.name, "model": model.model_identifier}
    record(session, actor, AuditAction.MODEL_CREATED, resource=("model", model.id), details=details)
    await session.commit()
    if active_credential(provider):
        return await validate_model(session, actor, providers, model.id)
    return await get_model(session, model.id)


async def update_model(
    session: AsyncSession, actor: Actor, model_id: uuid.UUID, changes: dict[str, Any]
) -> AiModel:
    model = await get_model(session, model_id, lock=True)
    changed = {key: value for key, value in changes.items() if getattr(model, key) != value}
    if changed.get("is_enabled") and model.availability is not ModelAvailability.AVAILABLE:
        raise ConflictError("Check this model with its provider before enabling it.", code="not_validated")
    if any(field in changed for field in _PRICE_FIELDS) and "price_verified" not in changes:
        changed["price_verified"] = False  # a confirmation covers only the prices it was given for
    if any(field in changed for field in _LIMIT_FIELDS):
        changed["limits_verified"] = False
        changed["config_source"] = ConfigSource.MANUAL
    if not changed:
        return model
    before = {key: getattr(model, key) for key in changed}
    for key, value in changed.items():
        setattr(model, key, value)
    _check_prices(model)
    record(
        session,
        actor,
        AuditAction.MODEL_UPDATED,
        resource=("model", model.id),
        details={key: {"from": _plain(before[key]), "to": _plain(value)} for key, value in changed.items()},
    )
    await session.commit()
    return await get_model(session, model_id)


def _plain(value: Any) -> Any:
    return format(value.normalize(), "f") if isinstance(value, Decimal) else value


async def validate_model(
    session: AsyncSession, actor: Actor, providers: ProviderService, model_id: uuid.UUID
) -> AiModel:
    """Ask the provider whether the model exists, and copy the limits it reports."""
    model = await get_model(session, model_id)
    provider = await providers.get(session, model.provider_id)
    credential = active_credential(provider)
    if credential is None:
        raise ConflictError("Add an API key to this provider first.", code="not_configured")
    context = await providers.admin_context(provider, providers.open_credential(credential))
    await session.commit()

    found: DiscoveredModel | None = None
    error: ErrorCategory | None = None
    try:
        adapter = providers.adapter_for(provider.provider_type)
        found = await adapter.find_model(context, model.model_identifier)
        if found is None or found.supports_generation is False:
            error = ErrorCategory.UNSUPPORTED_MODEL
    except ProviderError as exc:
        error = exc.category

    model = await get_model(session, model_id, lock=True)
    model.last_validated_at = datetime.now(UTC)
    model.last_validation_error = error
    if error is ErrorCategory.UNSUPPORTED_MODEL:
        model.availability = ModelAvailability.UNAVAILABLE
        model.is_enabled = False
    elif error is None and found is not None:
        model.availability = ModelAvailability.AVAILABLE
        _copy_reported_facts(model, found)
    # Any other error says nothing about the model, so the earlier answer stands.
    record(
        session,
        actor,
        AuditAction.MODEL_VALIDATED,
        resource=("model", model.id),
        outcome=AuditOutcome.FAILURE if error else AuditOutcome.SUCCESS,
        details={"model": model.model_identifier, "error": error},
    )
    await session.commit()
    return await get_model(session, model_id)


def _copy_reported_facts(model: AiModel, found: DiscoveredModel) -> None:
    if found.context_window and found.max_output_tokens:
        model.context_window = found.context_window
        model.max_output_tokens = found.max_output_tokens
        model.limits_verified = True
        model.config_source = ConfigSource.PROVIDER_DISCOVERY
    if found.supports_streaming is not None:
        model.supports_streaming = found.supports_streaming
