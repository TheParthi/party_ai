"""Fixed-window rate limits in PostgreSQL, shared by every backend process."""

import math
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import case, delete, func, select
from sqlalchemy.dialects.postgresql import insert

from app.core.errors import TooManyRequestsError
from app.db.session import SessionFactory
from app.models import RateLimitCounter


@dataclass(frozen=True)
class Limit:
    name: str
    count: int
    seconds: int


async def hit(sessions: SessionFactory, limit: Limit, subject: str, message: str) -> None:
    """Count one attempt, and refuse it when the window is full.

    Runs in its own transaction, so the attempt still counts if the request fails later.
    """
    key = f"{limit.name}:{subject}"[:160]
    now = func.now()
    expired = RateLimitCounter.expires_at <= now
    window_end = now + timedelta(seconds=limit.seconds)
    statement = (
        insert(RateLimitCounter)
        .values(key=key, count=1, expires_at=window_end)
        .on_conflict_do_update(
            index_elements=[RateLimitCounter.key],
            set_={
                "count": case((expired, 1), else_=RateLimitCounter.count + 1),
                "expires_at": case((expired, window_end), else_=RateLimitCounter.expires_at),
            },
        )
        .returning(RateLimitCounter.count, RateLimitCounter.expires_at)
    )
    async with sessions.begin() as session:
        count, expires_at = (await session.execute(statement)).one()
    if count == 1:
        await _delete_expired(sessions)
    if count > limit.count:
        wait = math.ceil((expires_at - datetime.now(UTC)).total_seconds())
        raise TooManyRequestsError(message, retry_after=wait)


async def clear(sessions: SessionFactory, limit: Limit, subject: str) -> None:
    async with sessions.begin() as session:
        await session.execute(
            delete(RateLimitCounter).where(RateLimitCounter.key == f"{limit.name}:{subject}"[:160])
        )


async def _delete_expired(sessions: SessionFactory) -> None:
    stale = (
        select(RateLimitCounter.key)
        .where(RateLimitCounter.expires_at < func.now() - timedelta(minutes=5))
        .limit(200)
        .with_for_update(skip_locked=True)
    )
    async with sessions.begin() as session:
        await session.execute(delete(RateLimitCounter).where(RateLimitCounter.key.in_(stale)))
