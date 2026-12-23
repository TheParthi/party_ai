"""Facts for client applications. Nothing here reveals providers, models or prices."""

from fastapi import APIRouter

from app.ai.router import ready_tasks
from app.api.deps import CurrentPrincipal, DbDep, ProvidersDep
from app.core.config import APP_VERSION
from app.schemas.assistant import AssistantConfig
from app.services.flags import ai_is_enabled
from app.services.settings import RuntimeSettings

router = APIRouter(prefix="/assistant", tags=["assistant"])


@router.get("/config")
async def assistant_config(_: CurrentPrincipal, db: DbDep, providers: ProvidersDep) -> AssistantConfig:
    settings = await RuntimeSettings.load(db)
    return AssistantConfig(
        version=APP_VERSION,
        ai_enabled=await ai_is_enabled(db),
        ready=await ready_tasks(db, providers.registry),
        max_message_chars=settings.max_message_chars,
        max_context_chars=settings.max_context_chars,
        coding_languages=settings.coding_languages,
        max_image_megabytes=settings.max_image_megabytes,
        max_images_per_message=settings.max_images_per_message,
        image_retention_days=settings.image_retention_days,
    )
