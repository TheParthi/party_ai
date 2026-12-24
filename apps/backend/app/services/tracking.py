"""How each API key is used, and when its limits or its credit will be reached.

Usage records name the provider and the time. A provider has one active key at a time, so everything since
that key was added belongs to it. Calls are counted from the attempts in the records, because one request
can call several providers.
"""

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import Date, cast, func, literal, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.registry import ProviderRegistry
from app.core.errors import ConflictError, NotFoundError
from app.core.periods import forecast
from app.models import AiModel, Provider, ProviderCredential, ProviderQuota, UsageRecord, User
from app.models.enums import CostStatus, CredentialStatus, Currency
from app.schemas.tracking import (
    CreditInput,
    KeyCredit,
    KeyDay,
    KeyModel,
    KeyOverview,
    KeyTracking,
    KeyUser,
    QuotaOut,
)
from app.services.audit import Actor, AuditAction, record
from app.services.settings import RuntimeSettings

DAYS = 30
PACE_DAYS = 7
TOP_USERS = 5

_CALLS = text("""
    SELECT c.provider_id, call.value ->> 'model' AS model,
           (r.created_at AT TIME ZONE :timezone)::date AS day,
           count(*) AS calls,
           count(*) FILTER (WHERE call.value ->> 'error' <> 'INTERRUPTED') AS failed,
           count(*) FILTER (WHERE call.value ->> 'error' = 'RATE_LIMITED') AS rate_limited,
           count(*) FILTER (WHERE r.created_at > :hour_ago) AS last_hour,
           max(r.created_at) AS last_used
    FROM provider_credentials c
    JOIN usage_records r ON r.created_at >= c.created_at
    CROSS JOIN LATERAL jsonb_array_elements(r.attempts) AS call
    WHERE c.status = 'ACTIVE' AND call.value ->> 'provider_id' = c.provider_id::text
    GROUP BY 1, 2, 3
""")


async def overview(session: AsyncSession, registry: ProviderRegistry) -> KeyOverview:
    settings = await RuntimeSettings.load(session)
    now = datetime.now(UTC)
    today = now.astimezone(ZoneInfo(settings.timezone)).date()
    keys = (
        select(Provider, ProviderCredential)
        .join(ProviderCredential, ProviderCredential.provider_id == Provider.id)
        .where(ProviderCredential.status == CredentialStatus.ACTIVE)
        .order_by(Provider.name)
    )
    calls: dict[uuid.UUID, list[Any]] = defaultdict(list)
    values = {"timezone": settings.timezone, "hour_ago": now - timedelta(hours=1)}
    for row in (await session.execute(_CALLS, values)).all():
        calls[row.provider_id].append(row)
    return KeyOverview(
        timezone=settings.timezone,
        keys=[
            await _describe(session, registry, settings, provider, key, calls[provider.id], now, today)
            for provider, key in (await session.execute(keys)).all()
        ],
    )


async def _describe(
    session: AsyncSession,
    registry: ProviderRegistry,
    settings: RuntimeSettings,
    provider: Provider,
    key: ProviderCredential,
    calls: list[Any],
    now: datetime,
    today: date,
) -> KeyTracking:
    here = (UsageRecord.provider_id == provider.id, UsageRecord.created_at >= key.created_at)
    day = cast(func.timezone(literal(settings.timezone, literal_execute=True), UsageRecord.created_at), Date)
    cost = func.coalesce(func.sum(UsageRecord.estimated_cost), 0)
    spending = select(
        day.label("day"),
        func.coalesce(func.sum(UsageRecord.input_tokens), 0).label("input"),
        func.coalesce(func.sum(UsageRecord.output_tokens), 0).label("output"),
        cost.label("cost"),
        func.count().filter(UsageRecord.cost_status == CostStatus.UNAVAILABLE).label("unknown"),
    )
    spent = {row.day: row for row in (await session.execute(spending.where(*here).group_by(day))).all()}
    recent = now - timedelta(days=PACE_DAYS)
    paced = await session.scalar(select(cost).where(*here, UsageRecord.created_at >= recent)) or Decimal(0)
    during = max(now - max(recent, key.created_at), timedelta(days=1))
    asked = func.count()
    people = (
        select(User.id, User.email, asked, func.coalesce(func.sum(UsageRecord.total_tokens), 0), cost)
        .join(User, User.id == UsageRecord.user_id)
        .where(*here, UsageRecord.created_at >= now - timedelta(days=DAYS))
        .group_by(User.id, User.email)
        .order_by(cost.desc(), asked.desc())
        .limit(TOP_USERS)
    )
    first = today - timedelta(days=DAYS - 1)
    adapter = registry.get(provider.provider_type)
    return KeyTracking(
        provider_id=provider.id,
        provider_name=provider.name,
        type_name=adapter.info.display_name if adapter else provider.provider_type,
        masked_hint=key.masked_hint,
        added_at=key.created_at,
        is_enabled=provider.is_enabled,
        connection_status=provider.connection_status,
        last_failure_at=provider.last_failure_at,
        last_failure_category=provider.last_failure_category,
        last_used_at=max((row.last_used for row in calls), default=None),
        calls_today=sum(row.calls for row in calls if row.day == today),
        calls_last_hour=sum(row.last_hour for row in calls),
        calls=sum(row.calls for row in calls),
        failed=sum(row.failed for row in calls),
        rate_limited=sum(row.rate_limited for row in calls),
        input_tokens=sum(row.input for row in spent.values()),
        output_tokens=sum(row.output for row in spent.values()),
        cost=sum((row.cost for row in spent.values()), Decimal(0)),
        requests_without_cost=sum(row.unknown for row in spent.values()),
        cost_per_day=paced / Decimal(during / timedelta(days=1)),
        credit=await _credit(session, settings, provider, paced, during, now),
        models=await _models(session, provider, key, calls, first, today, now),
        users=[
            KeyUser(user_id=user_id, email=email, requests=count, tokens=tokens, cost=amount)
            for user_id, email, count, tokens, amount in (await session.execute(people)).all()
        ],
        days=[
            KeyDay(
                day=one,
                calls=sum(row.calls for row in calls if row.day == one),
                failed=sum(row.failed for row in calls if row.day == one),
                tokens=spent[one].input + spent[one].output if one in spent else 0,
                cost=spent[one].cost if one in spent else Decimal(0),
            )
            for one in (first + timedelta(days=number) for number in range(DAYS))
        ],
    )


async def _credit(
    session: AsyncSession,
    settings: RuntimeSettings,
    provider: Provider,
    paced: Decimal,
    during: timedelta,
    now: datetime,
) -> KeyCredit | None:
    amount, currency, since = provider.credit_amount, provider.credit_currency, provider.credit_since
    if amount is None or currency is None or since is None:
        return None
    query = select(func.coalesce(func.sum(UsageRecord.estimated_cost), 0)).where(
        UsageRecord.provider_id == provider.id, UsageRecord.created_at >= since
    )
    rate = settings.usd_to_inr_rate if currency is Currency.USD else Decimal(1)
    spent = left = gone = None
    if rate:
        spent = Decimal(await session.scalar(query) or 0) / rate
        left = max(amount - spent, Decimal(0))
        gone = forecast(float(left), float(paced / rate), during, now) if left else now
    return KeyCredit(amount=amount, currency=currency, since=since, spent=spent, left=left, runs_out_at=gone)


async def _models(
    session: AsyncSession,
    provider: Provider,
    key: ProviderCredential,
    calls: list[Any],
    first: date,
    today: date,
    now: datetime,
) -> list[KeyModel]:
    query = (
        select(AiModel, ProviderQuota)
        .outerjoin(ProviderQuota, ProviderQuota.model_id == AiModel.id)
        .where(AiModel.provider_id == provider.id)
    )
    found = []
    for model, quota in (await session.execute(query)).all():
        own = [row for row in calls if row.model == model.model_identifier]
        recent = [row for row in own if row.day >= first]
        # Limits that were read with an earlier key say nothing about this one.
        fresh = quota if quota and quota.seen_at >= key.created_at else None
        found.append(
            KeyModel(
                identifier=model.model_identifier,
                name=model.display_name,
                calls_today=sum(row.calls for row in own if row.day == today),
                calls=sum(row.calls for row in recent),
                failed=sum(row.failed for row in recent),
                rate_limited=sum(row.rate_limited for row in recent),
                quota=fresh and _quota(fresh, sum(row.last_hour for row in own), now),
            )
        )
    return sorted(found, key=lambda one: (-one.calls, one.name))


def _quota(quota: ProviderQuota, last_hour: int, now: datetime) -> QuotaOut:
    """A limit that has started anew since it was read is full again."""
    values = {name: getattr(quota, name) for name in QuotaOut.model_fields if name != "runs_out_at"}
    for kind in ("requests", "tokens"):
        reset = values[f"{kind}_reset_at"]
        if reset is not None and reset <= now:
            values[f"{kind}_left"], values[f"{kind}_reset_at"] = values[f"{kind}_limit"], None
    left, reset = values["requests_left"], values["requests_reset_at"]
    gone = None
    if left == 0 and reset:
        gone = now
    elif left and reset:
        gone = forecast(left, last_hour, timedelta(hours=1), now)
    return QuotaOut(**values, runs_out_at=gone if gone and reset and gone < reset else None)


async def set_credit(
    session: AsyncSession, actor: Actor, provider_id: uuid.UUID, values: CreditInput
) -> None:
    """What is spent from now on is taken from this amount."""
    provider = await session.get(Provider, provider_id, with_for_update=True)
    if provider is None:
        raise NotFoundError("This provider does not exist.")
    has_key = select(ProviderCredential.id).where(
        ProviderCredential.provider_id == provider_id, ProviderCredential.status == CredentialStatus.ACTIVE
    )
    if values.amount is not None and await session.scalar(has_key) is None:
        raise ConflictError("Add an API key first.", code="not_configured")
    provider.credit_amount, provider.credit_currency = values.amount, values.currency
    provider.credit_since = None if values.amount is None else await session.scalar(select(func.now()))
    amount = None if values.amount is None else f"{values.amount:.2f} {values.currency}"
    record(
        session,
        actor,
        AuditAction.PROVIDER_UPDATED,
        resource=("provider", provider_id),
        details={"credit": amount},
    )
    await session.commit()
