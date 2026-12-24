"""Facts for client applications. Nothing here reveals keys, addresses or prices."""

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Request

from app.ai.router import ready_targets, ready_tasks
from app.api.deps import CurrentPrincipal, DbDep, ProvidersDep, SettingsDep
from app.core.config import APP_VERSION
from app.core.periods import period_start
from app.models.enums import BudgetPeriod
from app.schemas.assistant import AssistantConfig, OwnUsage, TaskModel
from app.schemas.meeting import SpeechSupport
from app.services import usage
from app.services.budgets import own_budgets
from app.services.flags import ai_is_enabled
from app.services.settings import RuntimeSettings
from app.services.usage import UsageFilter
from app.speech.models import SpeechModel

router = APIRouter(prefix="/assistant", tags=["assistant"])


@router.get("/config")
async def assistant_config(
    _: CurrentPrincipal,
    db: DbDep,
    providers: ProvidersDep,
    application: SettingsDep,
    request: Request,
) -> AssistantConfig:
    settings = await RuntimeSettings.load(db)
    speech: SpeechModel | None = request.app.state.speech.engine.model if settings.speech_enabled else None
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
        conversation_retention_days=settings.conversation_retention_days,
        speech=speech
        and SpeechSupport(
            model=speech.name, languages=list(speech.languages), max_minutes=settings.speech_max_minutes
        ),
        website_url=application.website_url,
    )


@router.get("/models")
async def assistant_models(_: CurrentPrincipal, db: DbDep, providers: ProvidersDep) -> list[TaskModel]:
    """The models that would answer now, in the order they are tried."""
    found = await ready_targets(db, providers.registry)
    return [
        TaskModel(
            task_type=task,
            provider=target.provider_name,
            model=target.model_name,
            is_fallback=position > 0,
        )
        for task, targets in found.items()
        for position, target in enumerate(targets)
    ]


@router.get("/usage")
async def own_usage(principal: CurrentPrincipal, db: DbDep) -> OwnUsage:
    """Your own requests, tokens and cost this month, and the budgets that apply to you."""
    settings = await RuntimeSettings.load(db)
    since = period_start(BudgetPeriod.MONTHLY, settings.timezone)
    where = UsageFilter(since, datetime.now(UTC) + timedelta(minutes=1), user_id=principal.user.id)
    summary = await usage.summarize(db, where, settings.timezone, settings.currency)
    return OwnUsage(
        since=since,
        currency=settings.currency,
        totals=summary.totals,
        by_model=summary.by_model,
        by_provider=summary.by_provider,
        budgets=await own_budgets(db, principal.user, settings.timezone),
    )
