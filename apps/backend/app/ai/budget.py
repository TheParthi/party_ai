"""Reserves money before a provider is called and settles it afterwards.

Every check-and-reserve and every settlement holds one PostgreSQL advisory lock for the length of a short
transaction. Two requests can therefore never both see the same remaining budget, even when they run in
different processes. The lock is never held while a provider is answering.
"""

import uuid
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.errors import BudgetExceededError
from app.core.periods import period_start
from app.db.session import SessionFactory
from app.models import BudgetLimit, BudgetReservation
from app.models.enums import BudgetPeriod, BudgetScope, ReservationStatus
from app.services.budgets import applicable_limits, limits_for, spent_and_reserved
from app.services.settings import RuntimeSettings

_BUDGET_LOCK = 0x51414255  # "QABU"


async def lock_budget(session: AsyncSession) -> None:
    await session.execute(select(func.pg_advisory_xact_lock(_BUDGET_LOCK)))


class BudgetManager:
    def __init__(self, sessions: SessionFactory) -> None:
        self._sessions = sessions

    async def reserve(
        self,
        request_id: uuid.UUID,
        user_id: uuid.UUID,
        amount: Decimal,
        settings: RuntimeSettings,
        lifetime: timedelta,
    ) -> None:
        """Hold ``amount`` for this request, replacing what it already holds. Refuse if a limit is passed."""
        if settings.max_request_cost is not None and amount > settings.max_request_cost:
            raise BudgetExceededError(
                "This request could cost more than one request is allowed to.", code="request_cost_limit"
            )
        async with self._sessions.begin() as session:
            await lock_budget(session)
            await session.execute(
                update(BudgetReservation)
                .where(
                    BudgetReservation.status == ReservationStatus.ACTIVE,
                    BudgetReservation.expires_at < func.now(),
                )
                .values(status=ReservationStatus.EXPIRED, settled_at=func.now())
            )
            for limit in applicable_limits(await limits_for(session, user_id)):
                await self._check(session, limit, request_id, user_id, amount, settings.timezone)
            expires_at = func.now() + lifetime
            await session.execute(
                insert(BudgetReservation)
                .values(
                    id=uuid.uuid4(),
                    request_id=request_id,
                    user_id=user_id,
                    amount=amount,
                    expires_at=expires_at,
                )
                .on_conflict_do_update(
                    index_elements=[BudgetReservation.request_id],
                    set_={"amount": amount, "expires_at": expires_at, "updated_at": func.now()},
                )
            )

    @staticmethod
    async def _check(
        session: AsyncSession,
        limit: BudgetLimit,
        request_id: uuid.UUID,
        user_id: uuid.UUID,
        amount: Decimal,
        timezone: str,
    ) -> None:
        personal = limit.scope is not BudgetScope.GLOBAL
        spent, reserved = await spent_and_reserved(
            session,
            period_start(limit.period, timezone),
            user_id if personal else None,
            except_request=request_id,
        )
        if spent + reserved + amount > limit.amount:
            when = "today" if limit.period is BudgetPeriod.DAILY else "this month"
            whose = "Your AI budget" if personal else "The AI budget"
            raise BudgetExceededError(f"{whose} for {when} is used up.")

    @staticmethod
    async def settle(session: AsyncSession, request_id: uuid.UUID, charge: Decimal) -> None:
        """Turn the reservation into its real amount. The caller holds the budget lock."""
        await session.execute(
            update(BudgetReservation)
            .where(BudgetReservation.request_id == request_id)
            .values(
                status=ReservationStatus.COMMITTED if charge > 0 else ReservationStatus.RELEASED,
                committed_amount=charge,
                settled_at=func.now(),
            )
        )
