import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime

from app.api.deps import AdminPrincipal, DbDep
from app.core.errors import InvalidInputError
from app.models.enums import TaskType, UsageStatus
from app.schemas.common import Page
from app.schemas.usage import UsageOut, UsageSummary
from app.services import usage
from app.services.settings import RuntimeSettings
from app.services.usage import UsageFilter

router = APIRouter(prefix="/usage", tags=["usage"])


async def usage_filter(
    db: DbDep,
    since: Annotated[AwareDatetime | None, Query(description="Defaults to the configured period")] = None,
    until: AwareDatetime | None = None,
    user_id: uuid.UUID | None = None,
    provider_id: uuid.UUID | None = None,
    model_id: uuid.UUID | None = None,
    task_type: TaskType | None = None,
    status: UsageStatus | None = None,
    category: Annotated[str | None, Query(max_length=40)] = None,
) -> UsageFilter:
    end = until or datetime.now(UTC) + timedelta(minutes=1)
    if since is None:
        days = (await RuntimeSettings.load(db)).usage_period_days
        since = end - timedelta(days=days)
    if since >= end:
        raise InvalidInputError("The start must be before the end.")
    if end - since > timedelta(days=370):
        raise InvalidInputError("Choose a period of at most one year.")
    return UsageFilter(since, end, user_id, provider_id, model_id, task_type, status, category)


FilterDep = Annotated[UsageFilter, Depends(usage_filter)]


@router.get("")
async def list_usage(
    _: AdminPrincipal,
    db: DbDep,
    where: FilterDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[UsageOut]:
    """One row per AI request. Records never contain message text."""
    items, total = await usage.list_usage(db, where, limit, offset)
    return Page(items=items, total=total, limit=limit, offset=offset)


@router.get("/summary")
async def usage_summary(_: AdminPrincipal, db: DbDep, where: FilterDep) -> UsageSummary:
    settings = await RuntimeSettings.load(db)
    return await usage.summarize(db, where, settings.timezone, settings.currency)
