"""Budget limits and how much of them is used."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInputError
from app.core.periods import forecast, period_end, period_start
from app.models import AiModel, BudgetLimit, BudgetReservation, UsageRecord, User
from app.models.enums import BudgetPeriod, BudgetScope, Currency, ReservationStatus
from app.schemas.admin import BudgetState, BudgetStatus
from app.schemas.assistant import OwnBudget
from app.schemas.usage import BudgetLimitInput, BudgetLimitOut, BudgetsOut
from app.services.audit import Actor, AuditAction, record
from app.services.settings import RuntimeSettings


async def spent_and_reserved(
    session: AsyncSession,
    since: datetime,
    user_id: uuid.UUID | None = None,
    *,
    except_request: uuid.UUID | None = None,
) -> tuple[Decimal, Decimal]:
    """Read in one statement, so a request settling meanwhile is counted exactly once."""
    spent = select(func.coalesce(func.sum(UsageRecord.budget_charge), 0)).where(
        UsageRecord.created_at >= since
    )
    reserved = select(func.coalesce(func.sum(BudgetReservation.amount), 0)).where(
        BudgetReservation.status.in_([ReservationStatus.ACTIVE, ReservationStatus.EXPIRED]),
        # An unsettled reservation from an earlier period belongs to that period, unless it still runs.
        or_(BudgetReservation.created_at >= since, BudgetReservation.expires_at > func.now()),
    )
    if user_id is not None:
        spent = spent.where(UsageRecord.user_id == user_id)
        reserved = reserved.where(BudgetReservation.user_id == user_id)
    if except_request is not None:
        reserved = reserved.where(BudgetReservation.request_id != except_request)
    row = (await session.execute(select(spent.scalar_subquery(), reserved.scalar_subquery()))).one()
    return Decimal(row[0]), Decimal(row[1])


async def limit_status(
    session: AsyncSession, limit: BudgetLimit, timezone: str, user_id: uuid.UUID | None = None
) -> BudgetStatus:
    now = datetime.now(UTC)
    start, end = period_start(limit.period, timezone, now), period_end(limit.period, timezone, now)
    used, reserved = await spent_and_reserved(session, start, user_id)
    committed = used + reserved
    if committed >= limit.amount:
        state = BudgetState.EXHAUSTED
    elif committed * 100 >= limit.amount * limit.warning_threshold_percent:
        state = BudgetState.WARNING
    else:
        state = BudgetState.OK
    remaining = max(limit.amount - committed, Decimal(0))
    # The first hours of a period say little about the rest of it.
    during = max(now - start, (end - start) / 20)
    gone = now if not remaining else forecast(float(remaining), float(used), during, now)
    return BudgetStatus(
        period=limit.period,
        amount=limit.amount,
        used=used,
        reserved=reserved,
        remaining=remaining,
        currency=limit.currency,
        warning_threshold_percent=limit.warning_threshold_percent,
        state=state,
        resets_at=end,
        runs_out_at=gone if gone and gone < end else None,
    )


async def limits_for(session: AsyncSession, user_id: uuid.UUID) -> Sequence[BudgetLimit]:
    query = select(BudgetLimit).where(or_(BudgetLimit.user_id.is_(None), BudgetLimit.user_id == user_id))
    return (await session.scalars(query)).all()


def applicable_limits(limits: Sequence[BudgetLimit]) -> list[BudgetLimit]:
    """Global limits, plus one per period for the user: their own, or else the default for users."""
    own = {limit.period for limit in limits if limit.scope is BudgetScope.USER}
    return [
        limit
        for limit in limits
        if limit.is_enabled and not (limit.scope is BudgetScope.USER_DEFAULT and limit.period in own)
    ]


async def own_budgets(session: AsyncSession, user: User, timezone: str) -> list[OwnBudget]:
    """The budgets that limit this user. What everyone together has spent is for administrators."""
    found = []
    for limit in applicable_limits(await limits_for(session, user.id)):
        personal = limit.scope is not BudgetScope.GLOBAL
        if personal or user.is_admin:
            status = await limit_status(session, limit, timezone, user.id if personal else None)
            found.append(OwnBudget(**status.model_dump(), scope=limit.scope))
    return found


async def global_limits(session: AsyncSession) -> Sequence[BudgetLimit]:
    query = select(BudgetLimit).where(BudgetLimit.scope == BudgetScope.GLOBAL, BudgetLimit.is_enabled)
    return (await session.scalars(query)).all()


async def monthly_budget_status(session: AsyncSession, timezone: str) -> BudgetStatus | None:
    for limit in await global_limits(session):
        if limit.period is BudgetPeriod.MONTHLY:
            return await limit_status(session, limit, timezone)
    return None


async def describe(session: AsyncSession) -> BudgetsOut:
    settings = await RuntimeSettings.load(session)
    query = (
        select(BudgetLimit, User.email)
        .outerjoin(User, User.id == BudgetLimit.user_id)
        .order_by(BudgetLimit.scope, User.email, BudgetLimit.period.desc())
    )
    limits = []
    for limit, email in (await session.execute(query)).all():
        status = None
        if limit.scope is not BudgetScope.USER_DEFAULT:
            status = await limit_status(session, limit, settings.timezone, limit.user_id)
        computed = {"user_email", "status"}
        values = {name: getattr(limit, name) for name in BudgetLimitOut.model_fields.keys() - computed}
        limits.append(BudgetLimitOut(**values, user_email=email, status=status))
    unpriced: ColumnElement[bool] = AiModel.price_currency.is_(None)
    if settings.usd_to_inr_rate is None:
        unpriced = or_(unpriced, AiModel.price_currency == Currency.USD)
    count = await session.scalar(
        select(func.count()).select_from(AiModel).where(AiModel.is_enabled, unpriced)
    )
    return BudgetsOut(
        limits=limits,
        safety_margin_percent=settings.safety_margin_percent,
        unpriced_enabled_models=count or 0,
    )


def _key(limit: BudgetLimit | BudgetLimitInput) -> tuple[BudgetScope, uuid.UUID | None, BudgetPeriod]:
    return limit.scope, limit.user_id, limit.period


def _summary(limit: BudgetLimit) -> dict[str, object]:
    return {
        "scope": limit.scope.value,
        "user_id": str(limit.user_id) if limit.user_id else None,
        "period": limit.period.value,
        "amount": format(limit.amount, ".2f"),
        "warning_threshold_percent": limit.warning_threshold_percent,
        "enabled": limit.is_enabled,
    }


async def replace_limits(
    session: AsyncSession, actor: Actor, updated_by: uuid.UUID, wanted: list[BudgetLimitInput]
) -> None:
    user_ids = {limit.user_id for limit in wanted if limit.user_id}
    known = set((await session.scalars(select(User.id).where(User.id.in_(user_ids)))).all())
    if user_ids - known:
        raise InvalidInputError("One of the chosen users does not exist.")
    stored = (await session.scalars(select(BudgetLimit).with_for_update())).all()
    current = {_key(limit): limit for limit in stored}
    before = [_summary(limit) for limit in stored]
    after = []
    for values in wanted:
        limit = current.pop(_key(values), None)
        if limit is None:
            limit = BudgetLimit(scope=values.scope, user_id=values.user_id, period=values.period)
            session.add(limit)
        limit.amount = values.amount
        limit.warning_threshold_percent = values.warning_threshold_percent
        limit.is_enabled = values.is_enabled
        limit.updated_by = updated_by
        after.append(_summary(limit))
    for removed in current.values():
        await session.delete(removed)
    replaced = [entry for entry in before if entry not in after]
    changed = [entry for entry in after if entry not in before]
    if replaced or changed:
        details = {"from": replaced, "to": changed}
        record(session, actor, AuditAction.BUDGET_UPDATED, resource=("budgets", "all"), details=details)
    await session.commit()
