"""Calendar periods in the administrator's timezone."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from app.models.enums import BudgetPeriod


def period_start(period: BudgetPeriod, timezone: str, now: datetime | None = None) -> datetime:
    local = (now or datetime.now(UTC)).astimezone(ZoneInfo(timezone))
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    if period is BudgetPeriod.MONTHLY:
        start = start.replace(day=1)
    return start.astimezone(UTC)


def period_end(period: BudgetPeriod, timezone: str, now: datetime | None = None) -> datetime:
    """The moment the period resets."""
    start = period_start(period, timezone, now).astimezone(ZoneInfo(timezone))
    if period is BudgetPeriod.DAILY:
        end = start + timedelta(days=1)
    else:
        end = (start + timedelta(days=32)).replace(day=1)
    return end.astimezone(UTC)
