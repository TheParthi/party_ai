import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from app.models.enums import (
    AuditOutcome,
    BudgetPeriod,
    ConnectionStatus,
    Currency,
    ErrorCategory,
)
from app.schemas.common import ApiModel


class AuditEntry(ApiModel):
    id: uuid.UUID
    created_at: datetime
    actor_id: uuid.UUID | None
    actor_email: str | None
    action: str
    outcome: AuditOutcome
    resource_type: str | None
    resource_id: str | None
    ip_address: str | None
    request_id: str | None
    details: dict[str, Any] | None


class BudgetState(StrEnum):
    OK = "OK"
    WARNING = "WARNING"
    EXHAUSTED = "EXHAUSTED"


class BudgetStatus(ApiModel):
    """How much of one limit is gone. ``used`` includes the safety margin."""

    period: BudgetPeriod
    amount: Decimal
    used: Decimal
    reserved: Decimal
    remaining: Decimal
    currency: Currency
    warning_threshold_percent: int
    state: BudgetState
    resets_at: datetime
    runs_out_at: datetime | None
    """At the pace of this period, if that is before it resets."""


class UserCounts(ApiModel):
    total: int
    active: int


class ProviderCounts(ApiModel):
    total: int
    configured: int
    enabled: int


class MonthUsage(ApiModel):
    """AI requests since the start of the current month, in the configured timezone."""

    since: datetime
    requests: int
    succeeded: int
    failed: int
    cancelled: int
    rejected: int
    total_tokens: int
    requests_without_tokens: int
    estimated_cost: Decimal
    requests_without_cost: int
    currency: Currency


class ProviderHealth(ApiModel):
    id: uuid.UUID
    name: str
    is_enabled: bool
    connection_status: ConnectionStatus
    last_test_at: datetime | None
    last_test_latency_ms: int | None
    last_success_at: datetime | None
    last_failure_category: ErrorCategory | None


class Overview(ApiModel):
    ai_enabled: bool
    users: UserCounts
    providers: ProviderCounts
    active_models: int
    month: MonthUsage
    monthly_budget: BudgetStatus | None
    provider_health: list[ProviderHealth]
    recent_activity: list[AuditEntry]


class MailProblem(StrEnum):
    REFUSED = "REFUSED"
    """The server does not take the user name, the password or the sender."""
    NOT_REACHED = "NOT_REACHED"
    """Or it offers no encryption."""


class MailStatus(ApiModel):
    is_set_up: bool
    sender: str
    problem: MailProblem | None
