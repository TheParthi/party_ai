import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Self

from pydantic import Field, model_validator

from app.models.enums import (
    BudgetPeriod,
    BudgetScope,
    CodeCheckStatus,
    CostStatus,
    Currency,
    TaskType,
    TokenSource,
    UsageStatus,
)
from app.schemas.admin import BudgetStatus
from app.schemas.common import ApiInput, ApiModel


class UsageOut(ApiModel):
    id: uuid.UUID
    request_id: uuid.UUID
    created_at: datetime
    user_id: uuid.UUID
    user_email: str
    provider_id: uuid.UUID | None
    provider_name: str | None
    model_id: uuid.UUID | None
    model_name: str | None
    task_type: TaskType
    category: str | None
    """The action within the task type, such as SUMMARIZE."""
    prompt_template: str | None
    language: str | None
    """Programming language, for CODING."""
    code_check: CodeCheckStatus | None
    """Result of the syntax check. Code in answers is never compiled or run."""
    status: UsageStatus
    error_category: str | None
    input_tokens: int | None
    output_tokens: int | None
    total_tokens: int | None
    token_source: TokenSource
    latency_ms: int
    estimated_cost: Decimal | None
    cost_status: CostStatus
    budget_charge: Decimal
    currency: Currency
    is_streamed: bool
    used_fallback: bool
    attempts: list[dict[str, Any]]


class UsageTotals(ApiModel):
    requests: int
    succeeded: int
    failed: int
    cancelled: int
    rejected: int
    input_tokens: int
    output_tokens: int
    total_tokens: int
    estimated_cost: Decimal
    """Sum of the costs that could be worked out."""
    requests_without_cost: int
    """Requests that reached a provider but whose cost is unknown. They are not in ``estimated_cost``."""
    budget_charge: Decimal
    fallback_requests: int
    average_latency_ms: int | None


class UsageGroup(ApiModel):
    id: uuid.UUID | None
    name: str
    totals: UsageTotals


class UsageTask(ApiModel):
    task_type: TaskType
    category: str | None
    totals: UsageTotals


class UsageDay(ApiModel):
    day: date
    totals: UsageTotals


class UsageSummary(ApiModel):
    since: datetime
    until: datetime
    timezone: str
    currency: Currency
    totals: UsageTotals
    by_provider: list[UsageGroup]
    by_model: list[UsageGroup]
    by_user: list[UsageGroup]
    by_task: list[UsageTask]
    by_day: list[UsageDay]
    """Only days with requests."""


class BudgetLimitInput(ApiInput):
    scope: BudgetScope
    user_id: uuid.UUID | None = None
    period: BudgetPeriod
    amount: Annotated[Decimal, Field(ge=0, le=100_000_000, decimal_places=2)]
    warning_threshold_percent: Annotated[int, Field(ge=1, le=100)] = 80
    is_enabled: bool = True

    @model_validator(mode="after")
    def check_user(self) -> Self:
        if (self.scope is BudgetScope.USER) != (self.user_id is not None):
            raise ValueError("Choose a user for a personal budget, and only for that")
        return self


class BudgetLimitOut(ApiModel):
    id: uuid.UUID
    scope: BudgetScope
    user_id: uuid.UUID | None
    user_email: str | None
    period: BudgetPeriod
    amount: Decimal
    currency: Currency
    warning_threshold_percent: int
    is_enabled: bool
    updated_at: datetime
    status: BudgetStatus | None
    """How much is used. Null for the default user budget, which has no single figure."""


class BudgetsInput(ApiInput):
    """The complete set of budgets. A budget that is left out is removed."""

    limits: Annotated[list[BudgetLimitInput], Field(max_length=500)]

    @model_validator(mode="after")
    def check_no_repeats(self) -> Self:
        keys = [(limit.scope, limit.user_id, limit.period) for limit in self.limits]
        if len(set(keys)) != len(keys):
            raise ValueError("There can be one budget for each scope, user and period")
        return self


class BudgetsOut(ApiModel):
    limits: list[BudgetLimitOut]
    safety_margin_percent: int
    unpriced_enabled_models: int
    """Enabled models whose cost cannot be worked out, so a fixed allowance is counted instead."""
