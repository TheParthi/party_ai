"""Settings an administrator can change while the system runs."""

import re
import uuid
from decimal import Decimal
from typing import Any, Self
from zoneinfo import available_timezones

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SystemSetting
from app.models.enums import Currency, Thinking, UnpricedPolicy
from app.schemas.asks import ProgrammingLanguage
from app.services.audit import Actor, AuditAction, record


class RuntimeSettings(BaseModel):
    """Every setting with its default and limits. Only changed values are stored."""

    model_config = ConfigDict(extra="forbid", validate_default=True)

    timezone: str = "Asia/Kolkata"
    """Decides when a budget day or month begins."""
    currency: Currency = Currency.INR
    usage_period_days: int = Field(default=30, ge=1, le=366)
    """How many days the usage page shows when it opens."""

    # Limits on one request
    requests_per_minute: int = Field(default=20, ge=1, le=600)
    """Per user."""
    max_message_chars: int = Field(default=16_000, ge=100, le=50_000)
    max_context_chars: int = Field(default=20_000, ge=1_000, le=60_000)
    """Characters of selected or page text sent with one message."""
    max_output_tokens: int = Field(default=1_024, ge=16, le=65_536)
    max_request_cost: Decimal | None = Field(default=Decimal(10), gt=0, le=100_000, decimal_places=2)
    """INR. Requests that could cost more are refused. Null means no limit per request."""

    # Images
    max_image_megabytes: int = Field(default=5, ge=1, le=7)
    """Per image."""
    max_images_per_message: int = Field(default=4, ge=1, le=4)
    max_image_megapixels: int = Field(default=40, ge=1, le=80)
    max_image_side: int = Field(default=2_560, ge=512, le=8_192)
    """Pixels. A larger image is scaled down, which costs detail but saves tokens."""
    image_thinking: Thinking = Thinking.LOW
    """Before a question in a picture is answered. Only sent to Groq; other providers do not get it."""
    image_retention_days: int = Field(default=7, ge=1, le=365)
    """How long an image stays when its owner has chosen to keep images."""

    # Programming
    coding_languages: list[ProgrammingLanguage] = Field(
        default=["Java", "Python", "C", "C++", "JavaScript", "TypeScript", "SQL", "Go"],
        min_length=1,
        max_length=40,
    )
    """What people can choose. The first is preselected."""
    coding_max_output_tokens: int = Field(default=4_096, ge=256, le=65_536)
    """Complete programs with an explanation need more room than other answers."""
    coding_instruction: str = Field(default="", max_length=4_000)
    """Added to every coding template, for example a style guide."""

    # Conversations
    conversation_retention_days: int | None = Field(default=None, ge=1, le=3_650)
    """Days after its last use until a conversation is deleted for good. None: when its owner deletes it."""

    # Speech
    speech_enabled: bool = True
    """Whether people may use the speech model, once one is installed."""
    speech_max_minutes: int = Field(default=180, ge=5, le=720)
    """How long one person can be listened to without starting again."""

    # Selling
    signup_enabled: bool = True
    """Whether people may make their own account on the website."""
    extension_free_for_all: bool = False
    """Everybody uses the extension without limits. Counting goes on."""
    desktop_free_for_all: bool = False
    online_payment_enabled: bool = True
    """Whether people pay on the website, once the keys of Razorpay are there. Off: they pay you directly."""
    payment_note: str = Field(default="", max_length=600)
    """Shown after an order while nobody can pay on the website: how to pay."""
    extension_store_url: str = Field(default="", max_length=300)
    """Where the extension is in the Chrome Web Store. Empty offers the package instead."""

    # Who runs Party. The website names them on its pages about contact, terms and privacy.
    business_name: str = Field(default="", max_length=120)
    """The person or company that customers have an agreement with."""
    business_address: str = Field(default="", max_length=400)
    support_email: str = Field(default="", max_length=254, pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")
    """For people who want to pay or need help."""
    support_phone: str = Field(default="", max_length=30, pattern=r"^$|^\+?\d[\d ()-]{5,}$")
    complaints_person: str = Field(default="", max_length=120)
    """Who answers complaints. Some countries want a name here."""
    refund_days: int = Field(default=7, ge=1, le=90)
    """How long people can ask for their money back when a plan does not work for them."""

    # Calling providers
    request_timeout_seconds: int = Field(default=60, ge=1, le=300)
    max_retries: int = Field(default=2, ge=0, le=5)
    """Extra tries of the same model after a temporary error."""

    # What is sent
    system_instruction: str = Field(
        default=(
            "You are Party, an AI assistant. Answer clearly and accurately. Say so when you are not sure."
        ),
        max_length=4_000,
    )
    max_history_messages: int = Field(default=20, ge=0, le=200)
    max_context_tokens: int = Field(default=8_000, ge=500, le=1_000_000)
    """Estimated tokens of instruction, history, message and attached text together."""
    summarize_history: bool = True
    """Turn the oldest messages of a long conversation into notes. This is an extra AI request."""

    classify_with_ai: bool = True
    """Ask a model what kind of question a text is when its form does not tell. An extra, small AI request."""

    # Cost estimation
    safety_margin_percent: int = Field(default=10, ge=0, le=100)
    """Added to every cost before it counts against a budget."""
    unpriced_policy: UnpricedPolicy = UnpricedPolicy.ALLOW
    unpriced_request_charge: Decimal = Field(default=Decimal(2), gt=0, le=10_000, decimal_places=2)
    """INR counted against the budget for a request whose cost is unknown. A caution, not a price."""
    usd_to_inr_rate: Decimal | None = Field(default=None, gt=0, le=1_000, decimal_places=4)
    """Needed to turn USD prices into INR. Until it is set, USD prices count as unknown."""

    @field_validator("business_name", "business_address", "support_phone", "complaints_person", mode="before")
    @classmethod
    def trim(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("extension_store_url")
    @classmethod
    def check_store(cls, value: str) -> str:
        if value and not re.fullmatch(r"https://[^\s/@]+(/\S*)?", value):
            raise ValueError("Enter a full address that begins with https://")
        return value

    @field_validator("coding_languages")
    @classmethod
    def check_languages_differ(cls, value: list[str]) -> list[str]:
        if len({name.casefold() for name in value}) != len(value):
            raise ValueError("List each language once")
        return value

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
