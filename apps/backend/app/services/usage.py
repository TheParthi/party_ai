"""Queries over usage records."""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, Date, Row, String, cast, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AiModel, Provider, UsageRecord, User
from app.models.enums import CostStatus, Currency, TaskType, UsageStatus
from app.schemas.usage import UsageDay, UsageGroup, UsageOut, UsageSummary, UsageTask, UsageTotals


@dataclass(frozen=True)
class UsageFilter:
    since: datetime
    until: datetime
    user_id: uuid.UUID | None = None
    provider_id: uuid.UUID | None = None
    model_id: uuid.UUID | None = None
    task_type: TaskType | None = None
    status: UsageStatus | None = None
    category: str | None = None

    def conditions(self) -> list[ColumnElement[bool]]:
        found = [UsageRecord.created_at >= self.since, UsageRecord.created_at < self.until]
        for column, value in (
            (UsageRecord.user_id, self.user_id),
            (UsageRecord.provider_id, self.provider_id),
            (UsageRecord.model_id, self.model_id),
            (UsageRecord.task_type, self.task_type),
            (UsageRecord.status, self.status),
            (UsageRecord.category, self.category),
        ):
            if value is not None:
                found.append(column == value)
        return found


async def list_usage(
    session: AsyncSession, where: UsageFilter, limit: int, offset: int
) -> tuple[list[UsageOut], int]:
    conditions = where.conditions()
    total = await session.scalar(select(func.count()).select_from(UsageRecord).where(*conditions)) or 0
    query = (
        select(UsageRecord, User.email, Provider.name, AiModel.display_name)
        .join(User, User.id == UsageRecord.user_id)
        .outerjoin(Provider, Provider.id == UsageRecord.provider_id)
        .outerjoin(AiModel, AiModel.id == UsageRecord.model_id)
        .where(*conditions)
        .order_by(UsageRecord.created_at.desc(), UsageRecord.id)
    )
    names = {"user_email", "provider_name", "model_name"}
    rows = (await session.execute(query.limit(limit).offset(offset))).all()
    return [
        UsageOut(
            **{name: getattr(record, name) for name in UsageOut.model_fields.keys() - names},
            user_email=email,
            provider_name=provider,
            model_name=model,
        )
        for record, email, provider, model in rows
    ], total


def _total_columns() -> list[ColumnElement[Any]]:
    record, count = UsageRecord, func.count()

    def total(column: Any) -> ColumnElement[Any]:
        return func.coalesce(func.sum(column), 0)

    columns: dict[str, ColumnElement[Any]] = {
        "requests": count,
        "succeeded": count.filter(record.status == UsageStatus.SUCCESS),
        "failed": count.filter(record.status == UsageStatus.FAILED),
        "cancelled": count.filter(record.status == UsageStatus.CANCELLED),
        "rejected": count.filter(record.status == UsageStatus.REJECTED),
        "input_tokens": total(record.input_tokens),
        "output_tokens": total(record.output_tokens),
        "total_tokens": total(record.total_tokens),
        "estimated_cost": total(record.estimated_cost),
        "requests_without_cost": count.filter(record.cost_status == CostStatus.UNAVAILABLE),
        "budget_charge": total(record.budget_charge),
        "fallback_requests": count.filter(record.used_fallback),
        "average_latency_ms": cast(
            func.round(func.avg(record.latency_ms).filter(record.status == UsageStatus.SUCCESS)), String
        ),
    }
    return [column.label(name) for name, column in columns.items()]


def _totals(row: Row[Any]) -> UsageTotals:
    values = row._mapping
    average = values["average_latency_ms"]
    return UsageTotals(
        **{name: values[name] for name in UsageTotals.model_fields if name != "average_latency_ms"},
        average_latency_ms=int(average) if average is not None else None,
    )


async def _grouped(
    session: AsyncSession, where: UsageFilter, key: Any, name: Any, joined: Any, on: ColumnElement[bool]
) -> list[UsageGroup]:
    query = (
        select(key.label("group_id"), name.label("group_name"), *_total_columns())
        .select_from(UsageRecord)
        .outerjoin(joined, on)
        .where(*where.conditions())
        .group_by(key, name)
        .order_by(func.sum(UsageRecord.budget_charge).desc(), func.count().desc())
        .limit(50)
    )
    return [
        UsageGroup(id=row.group_id, name=row.group_name or "None was chosen", totals=_totals(row))
        for row in (await session.execute(query)).all()
    ]


async def summarize(
    session: AsyncSession, where: UsageFilter, timezone: str, currency: Currency
) -> UsageSummary:
    totals = (await session.execute(select(*_total_columns()).where(*where.conditions()))).one()
    day = cast(func.timezone(literal(timezone, literal_execute=True), UsageRecord.created_at), Date)
    days = select(day.label("day"), *_total_columns()).where(*where.conditions()).group_by(day).order_by(day)
    task = (UsageRecord.task_type, UsageRecord.category)
    tasks = (
        select(*task, *_total_columns())
        .where(*where.conditions())
        .group_by(*task)
        .order_by(func.count().desc())
    )
    return UsageSummary(
        since=where.since,
        until=where.until,
        timezone=timezone,
        currency=currency,
        totals=_totals(totals),
        by_provider=await _grouped(
            session,
            where,
            UsageRecord.provider_id,
            Provider.name,
            Provider,
            Provider.id == UsageRecord.provider_id,
        ),
        by_model=await _grouped(
            session,
            where,
            UsageRecord.model_id,
            AiModel.display_name,
            AiModel,
            AiModel.id == UsageRecord.model_id,
        ),
        by_user=await _grouped(
            session, where, UsageRecord.user_id, User.email, User, User.id == UsageRecord.user_id
        ),
        by_task=[
            UsageTask(task_type=row.task_type, category=row.category, totals=_totals(row))
            for row in (await session.execute(tasks)).all()
        ],
        by_day=[UsageDay(day=row.day, totals=_totals(row)) for row in (await session.execute(days)).all()],
    )
