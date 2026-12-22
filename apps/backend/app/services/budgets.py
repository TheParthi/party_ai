"""Budget limits and how much of them is used."""

import uuid
from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.periods import period_end, period_start
from app.models import BudgetLimit, BudgetReservation, UsageRecord
from app.models.enums import BudgetPeriod, BudgetScope, ReservationStatus
from app.schemas.admin import BudgetState, BudgetStatus


async def spent_and_reserved(
    session: AsyncSession, since: datetime, user_id: uuid.UUID | None = None
) -> tuple[Decimal, Decimal]:
    """Read in one statement, so a request settling meanwhile is counted exactly once."""
    spent = select(func.coalesce(func.sum(UsageRecord.budget_charge), 0)).where(
        UsageRecord.created_at >= since
    )
    reserved = select(func.coalesce(func.sum(BudgetReservation.amount), 0)).where(
        BudgetReservation.status == ReservationStatus.ACTIVE, BudgetReservation.expires_at > func.now()
    )
    if user_id is not None:
        spent = spent.where(UsageRecord.user_id == user_id)
        reserved = reserved.where(BudgetReservation.user_id == user_id)
    row = (await session.execute(select(spent.scalar_subquery(), reserved.scalar_subquery()))).one()
    return Decimal(row[0]), Decimal(row[1])


async def limit_status(
    session: AsyncSession, limit: BudgetLimit, timezone: str, user_id: uuid.UUID | None = None
) -> BudgetStatus:
    used, reserved = await spent_and_reserved(session, period_start(limit.period, timezone), user_id)
    committed = used + reserved
    if committed >= limit.amount:
        state = BudgetState.EXHAUSTED
    elif committed * 100 >= limit.amount * limit.warning_threshold_percent:
        state = BudgetState.WARNING
    else:
        state = BudgetState.OK
    return BudgetStatus(
        period=limit.period,
        amount=limit.amount,
        used=used,
        reserved=reserved,
        remaining=max(limit.amount - committed, Decimal(0)),
        currency=limit.currency,
        warning_threshold_percent=limit.warning_threshold_percent,
        state=state,
        resets_at=period_end(limit.period, timezone),
    )


async def global_limits(session: AsyncSession) -> Sequence[BudgetLimit]:
    query = select(BudgetLimit).where(BudgetLimit.scope == BudgetScope.GLOBAL, BudgetLimit.is_enabled)
    return (await session.scalars(query)).all()


async def monthly_budget_status(session: AsyncSession, timezone: str) -> BudgetStatus | None:
    for limit in await global_limits(session):
        if limit.period is BudgetPeriod.MONTHLY:
            return await limit_status(session, limit, timezone)
    return None
