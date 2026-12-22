"""Settings an administrator can change while the system runs."""

import uuid
from typing import Any, Self
from zoneinfo import available_timezones

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SystemSetting
from app.models.enums import Currency
from app.services.audit import Actor, AuditAction, record


class RuntimeSettings(BaseModel):
    """Every setting with its default and limits. Only changed values are stored."""

    model_config = ConfigDict(extra="forbid", validate_default=True)

    timezone: str = "Asia/Kolkata"
    """Decides when a budget day or month begins."""
    currency: Currency = Currency.INR
    usage_period_days: int = Field(default=30, ge=1, le=366)
    """How many days the usage page shows when it opens."""

    @field_validator("timezone")
    @classmethod
    def check_timezone(cls, value: str) -> str:
        if value not in available_timezones():
            raise ValueError("Choose a timezone from the IANA list, such as Asia/Kolkata")
        return value

    @field_validator("currency")
    @classmethod
    def check_currency(cls, value: Currency) -> Currency:
        if value is not Currency.INR:
            raise ValueError("Budgets are kept in INR")
        return value

    @classmethod
    async def load(cls, session: AsyncSession) -> Self:
        rows = (await session.execute(select(SystemSetting.key, SystemSetting.value))).all()
        # A setting that a newer or older version stored is skipped rather than breaking every request.
        return cls(**{key: value for key, value in rows if key in cls.model_fields})


async def update_settings(
    session: AsyncSession, actor: Actor, changes: dict[str, Any], updated_by: uuid.UUID
) -> RuntimeSettings:
    current = await RuntimeSettings.load(session)
    updated = RuntimeSettings.model_validate(current.model_dump() | changes)
    before, after = current.model_dump(mode="json"), updated.model_dump(mode="json")
    changed = {key: after[key] for key in changes if after[key] != before[key]}
    if not changed:
        return updated
    statement = insert(SystemSetting).values(
        [{"key": key, "value": value, "updated_by": updated_by} for key, value in changed.items()]
    )
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=[SystemSetting.key],
            set_={"value": statement.excluded.value, "updated_by": updated_by, "updated_at": func.now()},
        )
    )
    record(
        session,
        actor,
        AuditAction.SETTINGS_UPDATED,
        resource=("settings", "system"),
        details={"changes": {key: {"from": before[key], "to": after[key]} for key in changed}},
    )
    await session.commit()
    return updated
