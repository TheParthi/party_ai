"""Works out what a request used and writes it down."""

import uuid
from dataclasses import asdict, dataclass, field
from decimal import Decimal
from typing import Any

from sqlalchemy import func, update
from sqlalchemy.dialects.postgresql import insert

from app.ai.adapters.base import Quota, TokenUsage
from app.ai.budget import BudgetManager, lock_budget
from app.ai.pricing import CostEstimator
from app.ai.types import Target
from app.db.session import SessionFactory
from app.models import Provider, ProviderQuota, UsageRecord
from app.models.enums import (
    CodeCheckStatus,
    ConnectionStatus,
    CostStatus,
    ErrorCategory,
    Product,
    TaskType,
    TokenSource,
    UsageStatus,
)


@dataclass
class CostLedger:
    """Collects what the attempts of one request cost."""

    known: Decimal = Decimal(0)
    """Worked out from prices and tokens."""
    charge: Decimal = Decimal(0)
    """Counts against the budget."""
    has_known: bool = False
    has_unknown: bool = False
    is_estimate: bool = False

    def add_usage(self, costs: CostEstimator, target: Target, usage: TokenUsage, source: TokenSource) -> None:
        cost = costs.cost(target.prices, usage)
        self.charge += costs.budget_charge(target.prices, usage)
        if cost is None:
            self.has_unknown = True
            return
        self.known += cost
        self.has_known = True
        verified = target.prices is not None and target.prices.verified
        self.is_estimate |= source is not TokenSource.PROVIDER or not verified

    def add_unknown(self, reserved: Decimal) -> None:
        """The provider may have done the work, so count everything that was reserved."""
        self.charge += reserved
        self.has_unknown = True

    @property
    def status(self) -> CostStatus:
        if self.has_known:
            return CostStatus.ESTIMATED if self.is_estimate or self.has_unknown else CostStatus.CALCULATED
        return CostStatus.UNAVAILABLE if self.has_unknown else CostStatus.NOT_CHARGED

    @property
    def cost(self) -> Decimal | None:
        return None if self.status is CostStatus.UNAVAILABLE else self.known


@dataclass
class UsageDraft:
    """Everything the usage record will say."""

    request_id: uuid.UUID
    user_id: uuid.UUID
    task_type: TaskType
    streamed: bool
    product: Product | None = None
    category: str | None = None
    template: str | None = None
    language: str | None = None
    code_check: CodeCheckStatus | None = None
    status: UsageStatus = UsageStatus.FAILED
    target: Target | None = None
    tokens: TokenUsage | None = None
    token_source: TokenSource = TokenSource.UNAVAILABLE
    error: str | None = None
    ledger: CostLedger = field(default_factory=CostLedger)
    attempts: list[dict[str, Any]] = field(default_factory=list)
    quotas: dict[uuid.UUID, Quota] = field(default_factory=dict)
    """What providers said about their limits, by model."""


class UsageTracker:
    def __init__(self, sessions: SessionFactory) -> None:
        self._sessions = sessions

    async def record(self, draft: UsageDraft, latency_ms: int) -> None:
        """Write the record and settle the reservation in one transaction, so neither exists alone."""
        target, tokens = draft.target, draft.tokens
        async with self._sessions.begin() as session:
            await lock_budget(session)
            session.add(
                UsageRecord(
                    request_id=draft.request_id,
                    user_id=draft.user_id,
                    provider_id=target.provider_id if target else None,
                    model_id=target.model_id if target else None,
                    product=draft.product,
                    task_type=draft.task_type,
                    category=draft.category,
                    prompt_template=draft.template,
                    language=draft.language,
                    code_check=draft.code_check,
                    status=draft.status,
                    error_category=draft.error,
                    input_tokens=tokens.input_tokens if tokens else None,
                    output_tokens=tokens.output_tokens if tokens else None,
                    total_tokens=tokens.total_tokens if tokens else None,
                    token_source=draft.token_source,
                    latency_ms=latency_ms,
                    estimated_cost=draft.ledger.cost,
                    cost_status=draft.ledger.status,
                    budget_charge=draft.ledger.charge,
                    is_streamed=draft.streamed,
                    used_fallback=bool(target and target.is_fallback),
                    attempts=draft.attempts,
                )
            )
            await BudgetManager.settle(session, draft.request_id, draft.ledger.charge)
            for model_id, quota in draft.quotas.items():
                values = {**asdict(quota), "seen_at": func.now()}
                await session.execute(
                    insert(ProviderQuota)
                    .values(model_id=model_id, **values)
                    .on_conflict_do_update(index_elements=[ProviderQuota.model_id], set_=values)
                )
            for provider_id in {
                uuid.UUID(attempt["provider_id"])
                for attempt in draft.attempts
                if attempt["error"] == ErrorCategory.INVALID_CREDENTIAL
            }:
                # Show administrators that the key stopped working without waiting for their next test.
                await session.execute(
                    update(Provider)
                    .where(Provider.id == provider_id)
                    .values(
                        connection_status=ConnectionStatus.FAILING,
                        last_failure_at=func.now(),
                        last_failure_category=ErrorCategory.INVALID_CREDENTIAL,
                    )
                )
