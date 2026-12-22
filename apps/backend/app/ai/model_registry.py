"""Reads configured routes and turns them into targets the engine can call."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.registry import ProviderRegistry
from app.ai.types import Prices, Target
from app.models import AiModel, ModelRoute, ModelRouteTarget, ProviderCredential
from app.models.enums import CredentialStatus, ModelAvailability, TaskType


async def get_route(session: AsyncSession, task_type: TaskType) -> ModelRoute | None:
    return await session.scalar(
        select(ModelRoute).where(ModelRoute.task_type == task_type).execution_options(populate_existing=True)
    )


def unusable_reason(model: AiModel, registry: ProviderRegistry) -> str | None:
    """Why this model cannot serve requests right now, or ``None``. Credentials are checked separately."""
    if registry.get(model.provider.provider_type) is None:
        return "Its provider type is not supported."
    if not model.provider.is_enabled:
        return "Its provider is turned off."
    if model.availability is not ModelAvailability.AVAILABLE:
        return "Its provider has not confirmed it."
    if not model.is_enabled:
        return "It is turned off."
    return None


async def usable_targets(
    session: AsyncSession, targets: list[ModelRouteTarget], registry: ProviderRegistry
) -> list[Target]:
    provider_ids = {target.model.provider_id for target in targets}
    query = select(ProviderCredential).where(
        ProviderCredential.provider_id.in_(provider_ids),
        ProviderCredential.status == CredentialStatus.ACTIVE,
    )
    credentials = {c.provider_id: c for c in (await session.scalars(query)).all()}
    return [
        _describe(target, credentials[target.model.provider_id], registry)
        for target in targets
        if target.model.provider_id in credentials and unusable_reason(target.model, registry) is None
    ]


def _describe(target: ModelRouteTarget, credential: ProviderCredential, registry: ProviderRegistry) -> Target:
    model, provider = target.model, target.model.provider
    adapter = registry.get(provider.provider_type)
    assert adapter is not None  # noqa: S101  (unusable_reason has checked it)
    prices = None
    if (
        model.input_price_per_million is not None
        and model.output_price_per_million is not None
        and model.price_currency is not None
    ):
        prices = Prices(
            model.input_price_per_million,
            model.output_price_per_million,
            model.price_currency,
            model.price_verified,
        )
    return Target(
        priority=target.priority,
        model_id=model.id,
        model_identifier=model.model_identifier,
        model_name=model.display_name,
        provider_id=provider.id,
        provider_name=provider.name,
        provider_type=provider.provider_type,
        base_url=provider.base_url,
        credential=credential,
        # What the model offers and our adapter can use.
        capabilities=frozenset(model.capabilities & adapter.info.capabilities),
        context_window=model.context_window,
        max_output_tokens=model.max_output_tokens,
        prices=prices,
    )
