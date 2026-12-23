from fastapi import APIRouter

from app.ai.registry import ProviderRegistry
from app.ai.router import OPERATIONAL_TASKS
from app.api.deps import AdminPrincipal, DbDep, ProvidersDep
from app.models import ModelRoute
from app.models.enums import TaskType
from app.schemas.routing import RouteInput, RouteOut, RouteTargetOut
from app.services import routing

router = APIRouter(prefix="/routing", tags=["routing"])


def present(route: ModelRoute, registry: ProviderRegistry) -> RouteOut:
    needed = routing.needed_capabilities(route)
    return RouteOut(
        task_type=route.task_type,
        is_available=route.task_type in OPERATIONAL_TASKS,
        is_enabled=route.is_enabled,
        timeout_seconds=route.timeout_seconds,
        max_retries=route.max_retries,
        required_capabilities=route.required_capabilities,
        targets=[
            RouteTargetOut(
                priority=target.priority,
                model_id=target.model_id,
                model_name=target.model.display_name,
                model_identifier=target.model.model_identifier,
                provider_id=target.model.provider_id,
                provider_name=target.model.provider.name,
                problem=routing.target_problem(target.model, needed, registry),
            )
            for target in route.targets
        ],
        updated_at=route.updated_at,
    )


@router.get("")
async def list_routes(_: AdminPrincipal, db: DbDep, service: ProvidersDep) -> list[RouteOut]:
    return [present(route, service.registry) for route in await routing.list_routes(db)]


@router.put("/{task_type}")
async def update_route(
    task_type: TaskType, body: RouteInput, principal: AdminPrincipal, db: DbDep, service: ProvidersDep
) -> RouteOut:
    """Replace a route. An enabled route must have usable models. Takes effect on the next request."""
    route = await routing.update_route(
        db, principal.actor, principal.user.id, service.registry, task_type, body
    )
    return present(route, service.registry)
