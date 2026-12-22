"""Chooses which models may serve a request, in priority order."""

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.errors import NoModelAvailableError
from app.ai.model_registry import get_route, usable_targets
from app.ai.registry import ProviderRegistry
from app.ai.types import RoutePlan
from app.models.enums import Capability, TaskType
from app.services.settings import RuntimeSettings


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
        return RoutePlan(
            task_type=task_type,
            targets=targets,
            timeout_seconds=route.timeout_seconds or settings.request_timeout_seconds,
            max_retries=settings.max_retries if route.max_retries is None else route.max_retries,
        )
