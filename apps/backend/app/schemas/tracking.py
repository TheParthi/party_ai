"""What happens with each API key."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Self

from pydantic import Field, model_validator

from app.models.enums import ConnectionStatus, Currency, ErrorCategory
from app.schemas.common import ApiInput, ApiModel


class QuotaOut(ApiModel):
    """What the provider last said about its own limits. Null means it did not say."""

    requests_limit: int | None
    requests_left: int | None
    requests_reset_at: datetime | None
    """When all of them are free again."""
    tokens_limit: int | None
    tokens_left: int | None
    tokens_reset_at: datetime | None
    seen_at: datetime
    runs_out_at: datetime | None
    """When the requests end at the pace of the last hour, if that is before they are free again."""


class KeyModel(ApiModel):
    identifier: str
    name: str
    calls_today: int
    calls: int
    """In the last 30 days, as the numbers of people."""
    failed: int
    rate_limited: int
    quota: QuotaOut | None
    """Null until the provider has said something. Some never do."""


class KeyUser(ApiModel):
    user_id: uuid.UUID
    email: str
    requests: int
    tokens: int
    cost: Decimal


class KeyDay(ApiModel):
    day: date
    calls: int
    failed: int
    tokens: int
    cost: Decimal


class KeyCredit(ApiModel):
    """The money at the provider. An administrator enters it, because providers do not tell."""

    amount: Decimal
    currency: Currency
    since: datetime
    spent: Decimal | None
    """In the same currency. Null when the exchange rate is not set."""
    left: Decimal | None
    runs_out_at: datetime | None
    """At the pace of the last seven days. Null when nothing was spent."""


class KeyTracking(ApiModel):
    provider_id: uuid.UUID
    provider_name: str
    type_name: str
    masked_hint: str
    added_at: datetime
    is_enabled: bool
    connection_status: ConnectionStatus
    last_failure_at: datetime | None
    last_failure_category: ErrorCategory | None
    last_used_at: datetime | None
    calls_today: int
    calls_last_hour: int
    calls: int
    """Every call since the key was added, also those that failed and were tried again."""
    failed: int
    rate_limited: int
    input_tokens: int
    output_tokens: int
    cost: Decimal
    """INR since the key was added."""
    requests_without_cost: int
    """Their price is unknown, so they are missing in ``cost`` and in the credit."""
    cost_per_day: Decimal
    """INR, on average in the last seven days."""
    credit: KeyCredit | None
    models: list[KeyModel]
    users: list[KeyUser]
    """Those who cost most in the last 30 days."""
    days: list[KeyDay]
    """The last 30 days, those without calls too."""


class KeyOverview(ApiModel):
    timezone: str
    keys: list[KeyTracking]


class CreditInput(ApiInput):
    """Both null stops keeping track of the credit."""

    amount: Annotated[Decimal, Field(ge=0, le=100_000_000, decimal_places=2)] | None
    currency: Currency | None

    @model_validator(mode="after")
    def check_both(self) -> Self:
        if (self.amount is None) != (self.currency is None):
            raise ValueError("Give an amount and its currency")
        return self
