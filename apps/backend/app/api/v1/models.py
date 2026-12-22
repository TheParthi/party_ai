import uuid

from fastapi import APIRouter

from app.api.deps import AdminPrincipal, DbDep, ProvidersDep, SessionsDep
from app.api.v1.providers import limit_provider_calls
from app.models import AiModel
from app.schemas.providers import ModelCreate, ModelOut, ModelUpdate
from app.services import catalog

router = APIRouter(prefix="/models", tags=["models"])

_COMPUTED = {"provider_name", "provider_enabled"}


def present(model: AiModel) -> ModelOut:
    values = {name: getattr(model, name) for name in ModelOut.model_fields.keys() - _COMPUTED}
    return ModelOut(**values, provider_name=model.provider.name, provider_enabled=model.provider.is_enabled)


@router.get("")
async def list_models(_: AdminPrincipal, db: DbDep, provider_id: uuid.UUID | None = None) -> list[ModelOut]:
    return [present(model) for model in await catalog.list_models(db, provider_id)]


@router.post("", status_code=201)
async def create_model(
    body: ModelCreate, principal: AdminPrincipal, db: DbDep, service: ProvidersDep, sessions: SessionsDep
) -> ModelOut:
    """Add a model, disabled. If its provider has a key, the provider is asked about it at once."""
    await limit_provider_calls(sessions, principal)
    return present(await catalog.create_model(db, principal.actor, service, body.model_dump()))


@router.patch("/{model_id}")
async def update_model(
    model_id: uuid.UUID, body: ModelUpdate, principal: AdminPrincipal, db: DbDep
) -> ModelOut:
    """Enabling needs a model that its provider has confirmed."""
    changes = body.model_dump(exclude_unset=True)
    return present(await catalog.update_model(db, principal.actor, model_id, changes))


@router.post("/{model_id}/validate")
async def validate_model(
    model_id: uuid.UUID, principal: AdminPrincipal, db: DbDep, service: ProvidersDep, sessions: SessionsDep
) -> ModelOut:
    """Ask the provider whether the model exists. Uses no tokens."""
    await limit_provider_calls(sessions, principal)
    return present(await catalog.validate_model(db, principal.actor, service, model_id))
