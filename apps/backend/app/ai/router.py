"""Chooses which models may serve a request, in priority order."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.errors import NoModelAvailableError
from app.ai.model_registry import get_route, usable_targets
from app.ai.registry import ProviderRegistry
from app.ai.types import RoutePlan, Target
from app.models import ModelRoute
from app.models.enums import Capability, TaskType
from app.services.settings import RuntimeSettings

OPERATIONAL_TASKS = {TaskType.GENERAL_TEXT, TaskType.IMAGE, TaskType.CODING}
"""Task types whose processing exists. The others can be prepared but not switched on yet."""

ALWAYS_NEEDED = {
    TaskType.GENERAL_TEXT: frozenset({Capability.TEXT_INPUT, Capability.TEXT_OUTPUT}),
    TaskType.CODING: frozenset({Capability.TEXT_INPUT, Capability.TEXT_OUTPUT}),
    TaskType.IMAGE: frozenset({Capability.TEXT_INPUT, Capability.IMAGE_INPUT, Capability.TEXT_OUTPUT}),
    TaskType.MEETING_STT: frozenset[Capability](),
    TaskType.RESUME: frozenset({Capability.TEXT_INPUT, Capability.TEXT_OUTPUT}),
}


async def ready_targets(session: AsyncSession, registry: ProviderRegistry) -> dict[TaskType, list[Target]]:
    """The models that could answer if a request arrived now, by task type."""
    routes = (await session.scalars(select(ModelRoute).where(ModelRoute.is_enabled))).all()
    found = {}
    for route in routes:
        needed = ALWAYS_NEEDED[route.task_type] | {Capability(name) for name in route.required_capabilities}
        targets = [
            t for t in await usable_targets(session, route.targets, registry) if needed <= t.capabilities
        ]
        if route.task_type in OPERATIONAL_TASKS and targets:
            found[route.task_type] = targets
    return {task: found[task] for task in TaskType if task in found}


async def ready_tasks(session: AsyncSession, registry: ProviderRegistry) -> list[TaskType]:
    return list(await ready_targets(session, registry))


FIRST_TEXT_SECONDS = 15
FIRST_CODE_SECONDS = 30
"""A silent model gives way to the next one after this time, unless the route has a time of its own.
Models for code usually think before the first word."""


class ModelRouter:
    def __init__(self, registry: ProviderRegistry) -> None:
        self._registry = registry

    async def plan(
        self,
        session: AsyncSession,
        task_type: TaskType,
        required: frozenset[Capability],
        settings: RuntimeSettings,
    ) -> RoutePlan:
        """A model that is off, unconfirmed or lacks a capability is left out, never used anyway."""
        route = await get_route(session, task_type)
        if route is None or not route.is_enabled:
            raise NoModelAvailableError
        needed = required | {Capability(name) for name in route.required_capabilities}
        targets = [
            target
            for target in await usable_targets(session, route.targets, self._registry)
            if needed <= target.capabilities
        ]
        if not targets:
            raise NoModelAvailableError
        patience = FIRST_CODE_SECONDS if task_type is TaskType.CODING else FIRST_TEXT_SECONDS
        return RoutePlan(
            task_type=task_type,
            targets=targets,
            timeout_seconds=route.timeout_seconds or settings.request_timeout_seconds,
            max_retries=settings.max_retries if route.max_retries is None else route.max_retries,
            first_text_seconds=route.timeout_seconds or min(settings.request_timeout_seconds, patience),
            retries_before_fallback=(
                min(settings.max_retries, 1) if route.max_retries is None else route.max_retries
            ),
        )
