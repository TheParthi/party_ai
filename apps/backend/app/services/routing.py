"""Route configuration. A route is checked before it is saved, so an enabled route can work."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.model_registry import get_route, unusable_reason
from app.ai.registry import ProviderRegistry
from app.core.errors import InvalidInputError, NotFoundError
from app.models import AiModel, ModelRoute, ModelRouteTarget
from app.models.enums import Capability, TaskType
from app.schemas.routing import RouteInput
from app.services.audit import Actor, AuditAction, record

OPERATIONAL_TASKS = {TaskType.GENERAL_TEXT}
"""Task types whose processing exists. The others can be prepared but not switched on yet."""

_ALWAYS_NEEDED = {
    TaskType.GENERAL_TEXT: {Capability.TEXT_INPUT, Capability.TEXT_OUTPUT},
    TaskType.CODING: {Capability.TEXT_INPUT, Capability.TEXT_OUTPUT},
    TaskType.IMAGE: {Capability.IMAGE_INPUT, Capability.TEXT_OUTPUT},
    TaskType.MEETING_STT: set[Capability](),
    TaskType.RESUME: {Capability.TEXT_INPUT, Capability.TEXT_OUTPUT},
}


async def list_routes(session: AsyncSession) -> list[ModelRoute]:
    routes = {route.task_type: route for route in (await session.scalars(select(ModelRoute))).all()}
    return [routes[task] for task in TaskType if task in routes]


def needed_capabilities(route: ModelRoute) -> set[Capability]:
    return _ALWAYS_NEEDED[route.task_type] | {Capability(name) for name in route.required_capabilities}


def target_problem(model: AiModel, needed: set[Capability], registry: ProviderRegistry) -> str | None:
    """Why requests on this route would skip the model, or ``None``."""
    if reason := unusable_reason(model, registry):
        return reason
    if missing := needed - model.capabilities:
        names = ", ".join(sorted(name.replace("_", " ").lower() for name in missing))
        return f"It does not support: {names}."
    return None


async def update_route(
    session: AsyncSession,
    actor: Actor,
    user_id: uuid.UUID,
    registry: ProviderRegistry,
    task_type: TaskType,
    values: RouteInput,
) -> ModelRoute:
    route = await get_route(session, task_type)
    if route is None:
        raise NotFoundError("This route does not exist.")
    query = select(AiModel).where(AiModel.id.in_(values.model_ids))
    models = {model.id: model for model in (await session.scalars(query)).all()}
    chosen = [models[model_id] for model_id in values.model_ids if model_id in models]
    if len(chosen) != len(values.model_ids):
        raise InvalidInputError("One of the chosen models does not exist.")

    before = _summary(route)
    route.is_enabled = values.is_enabled
    route.timeout_seconds = values.timeout_seconds
    route.max_retries = values.max_retries
    route.required_capabilities = [capability.value for capability in values.required_capabilities]
    route.updated_by = user_id
    if values.is_enabled:
        _check_can_enable(route, chosen, registry)

    route.targets = []
    await session.flush()  # frees the priorities before they are given out again
    route.targets = [
        ModelRouteTarget(model=model, priority=position) for position, model in enumerate(chosen, start=1)
    ]
    await session.flush()
    details = {"task_type": task_type.value, "from": before, "to": _summary(route)}
    record(session, actor, AuditAction.ROUTE_UPDATED, resource=("route", route.id), details=details)
    await session.commit()
    updated = await get_route(session, task_type)
    assert updated is not None  # noqa: S101
    return updated


def _check_can_enable(route: ModelRoute, chosen: list[AiModel], registry: ProviderRegistry) -> None:
    if route.task_type not in OPERATIONAL_TASKS:
        raise InvalidInputError(
            "This task type is not available yet. You can save its models, but not turn it on.",
            code="task_not_available",
        )
    if not chosen:
        raise InvalidInputError("Choose a primary model before turning the route on.")
    needed = needed_capabilities(route)
    problems = [
        {"field": f"model_ids.{position}", "message": f"{model.display_name}: {problem}"}
        for position, model in enumerate(chosen)
        if (problem := target_problem(model, needed, registry))
    ]
    if problems:
        raise InvalidInputError("Some models cannot serve this route.", details=problems)


def _summary(route: ModelRoute) -> dict[str, object]:
    return {
        "enabled": route.is_enabled,
        "models": [target.model.model_identifier for target in route.targets],
        "timeout_seconds": route.timeout_seconds,
        "max_retries": route.max_retries,
        "required_capabilities": route.required_capabilities,
    }
