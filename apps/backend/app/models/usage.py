import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    false,
    text,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedMixin, TimestampMixin, UuidMixin
from app.models.enums import (
    BudgetPeriod,
    BudgetScope,
    CodeCheckStatus,
    CostStatus,
    Currency,
    Product,
    ReservationStatus,
    TaskType,
    TokenSource,
    UsageStatus,
)
from app.models.types import enum_column

MONEY = Numeric(18, 6)


class UsageRecord(UuidMixin, CreatedMixin, Base):
    """One row per AI request, including failed, cancelled and rejected ones."""

    __tablename__ = "usage_records"
    __table_args__ = (
        Index("ix_usage_records_created_at", "created_at"),
        Index("ix_usage_records_user_id_created_at", "user_id", "created_at"),
        Index("ix_usage_records_provider_id_created_at", "provider_id", "created_at"),
        Index("ix_usage_records_model_id_created_at", "model_id", "created_at"),
        Index("ix_usage_records_conversation_id", "conversation_id"),
        CheckConstraint("budget_charge >= 0 AND estimated_cost >= 0", name="amounts_not_negative"),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(unique=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    provider_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("providers.id", ondelete="RESTRICT"))
    model_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("ai_models.id", ondelete="RESTRICT"))
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("conversations.id", ondelete="SET NULL")
    )
    product: Mapped[Product | None] = enum_column(Product, nullable=True)
    """Where the person asked. Null for requests that the program made for itself."""
    task_type: Mapped[TaskType] = enum_column(TaskType)
    category: Mapped[str | None] = mapped_column(String(40))
    """What was asked for within the task type, such as SUMMARIZE. Null in records from before version 0.6."""
    prompt_template: Mapped[str | None] = mapped_column(String(60))
    """Name and version of the prompt template."""
    language: Mapped[str | None] = mapped_column(String(40))
    """Programming language of a CODING request."""
    code_check: Mapped[CodeCheckStatus | None] = enum_column(CodeCheckStatus, nullable=True)
    """Least good result of the syntax check. Answers are never compiled or run."""
    status: Mapped[UsageStatus] = enum_column(UsageStatus)
    error_category: Mapped[str | None] = mapped_column(String(40))
    """A provider ErrorCategory, or the application's own rejection code."""

    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    total_tokens: Mapped[int | None] = mapped_column(Integer)
    token_source: Mapped[TokenSource] = enum_column(TokenSource, default=TokenSource.UNAVAILABLE)
    latency_ms: Mapped[int] = mapped_column(Integer)

    estimated_cost: Mapped[Decimal | None] = mapped_column(MONEY)
    """Null when the cost cannot be worked out. Never replaced by zero."""
    cost_status: Mapped[CostStatus] = enum_column(CostStatus)
    budget_charge: Mapped[Decimal] = mapped_column(MONEY, server_default="0")
    """What counts against the budget: the cost plus the safety margin, or a cautious allowance."""
    currency: Mapped[Currency] = enum_column(Currency, default=Currency.INR)

    is_streamed: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    used_fallback: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    attempts: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    """Every provider call made for this request, in order."""


class BudgetLimit(UuidMixin, TimestampMixin, Base):
    __tablename__ = "budget_limits"
    __table_args__ = (
        Index(
            "uq_budget_limits_scope_user_id_period",
            "scope",
            "user_id",
            "period",
            unique=True,
            postgresql_nulls_not_distinct=True,
        ),
        CheckConstraint("(scope = 'USER') = (user_id IS NOT NULL)", name="user_scope_has_user"),
        CheckConstraint("amount >= 0", name="amount_not_negative"),
        CheckConstraint("warning_threshold_percent BETWEEN 1 AND 100", name="warning_range"),
    )

    scope: Mapped[BudgetScope] = enum_column(BudgetScope)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    period: Mapped[BudgetPeriod] = enum_column(BudgetPeriod)
    amount: Mapped[Decimal] = mapped_column(MONEY)
    currency: Mapped[Currency] = enum_column(Currency, default=Currency.INR)
    warning_threshold_percent: Mapped[int] = mapped_column(SmallInteger, server_default="80")
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class BudgetReservation(UuidMixin, TimestampMixin, Base):
    __tablename__ = "budget_reservations"
    __table_args__ = (
        Index(
            "ix_budget_reservations_active",
            "user_id",
            "expires_at",
            postgresql_where=text("status = 'ACTIVE'"),
        ),
        CheckConstraint("amount >= 0 AND committed_amount >= 0", name="amounts_not_negative"),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(unique=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    amount: Mapped[Decimal] = mapped_column(MONEY)
    committed_amount: Mapped[Decimal | None] = mapped_column(MONEY)
    currency: Mapped[Currency] = enum_column(Currency, default=Currency.INR)
    status: Mapped[ReservationStatus] = enum_column(ReservationStatus, default=ReservationStatus.ACTIVE)
    expires_at: Mapped[datetime]
    settled_at: Mapped[datetime | None]
