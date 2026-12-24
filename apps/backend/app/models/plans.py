"""What people may use, and what they pay for it. Each product has plans of its own."""

import uuid
from datetime import datetime
from decimal import Decimal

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
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedMixin, TimestampMixin, UuidMixin
from app.models.enums import AllowanceKind, OrderStatus, Product
from app.models.types import enum_column

PRICE = Numeric(10, 2)


class Plan(UuidMixin, TimestampMixin, Base):
    __tablename__ = "plans"
    __table_args__ = (
        Index("uq_plans_free", "product", unique=True, postgresql_where=text("is_free")),
        CheckConstraint("text_limit >= 0 AND image_limit >= 0 AND audio_minutes >= 0", name="limits_valid"),
        CheckConstraint("price >= 0 AND (NOT is_free OR price = 0)", name="price_valid"),
        CheckConstraint("period_days > 0", name="period_positive"),
        CheckConstraint("is_free OR period_days IS NOT NULL", name="paid_has_period"),
    )

    product: Mapped[Product] = enum_column(Product)
    name: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(String(200), server_default="")
    is_free: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    """Everybody without a paid plan has the free plan of the product."""
    is_public: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    """Shown on the website and open for orders. The free plan counts only while it is public."""
    is_recommended: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    price: Mapped[Decimal] = mapped_column(PRICE, server_default="0")
    """INR for one period."""
    period_days: Mapped[int | None] = mapped_column(Integer)
    """Paid: how long it lasts. Free: after how many days it starts anew; null means it is given once."""
    text_limit: Mapped[int | None] = mapped_column(Integer)
    """Answers to text in one period. Null means without limit, here and below."""
    image_limit: Mapped[int | None] = mapped_column(Integer)
    audio_minutes: Mapped[int | None] = mapped_column(Integer)
    position: Mapped[int] = mapped_column(SmallInteger, default=0, server_default="0")


class PlanOrder(UuidMixin, TimestampMixin, Base):
    """A wish to buy. It keeps the plan as it was offered, so a later price change does not touch it."""

    __tablename__ = "plan_orders"
    __table_args__ = (
        Index("ix_plan_orders_status_created_at", "status", "created_at"),
        Index(
            "uq_plan_orders_open",
            "user_id",
            "plan_id",
            unique=True,
            postgresql_where=text("status = 'PENDING'"),
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("plans.id", ondelete="RESTRICT"))
    status: Mapped[OrderStatus] = enum_column(OrderStatus, default=OrderStatus.PENDING)
    product: Mapped[Product] = enum_column(Product)
    plan_name: Mapped[str] = mapped_column(String(60))
    price: Mapped[Decimal] = mapped_column(PRICE)
    period_days: Mapped[int] = mapped_column(Integer)
    text_limit: Mapped[int | None] = mapped_column(Integer)
    image_limit: Mapped[int | None] = mapped_column(Integer)
    audio_minutes: Mapped[int | None] = mapped_column(Integer)
    reference: Mapped[str] = mapped_column(String(120), server_default="")
    """What the administrator wrote about the payment."""
    settled_at: Mapped[datetime | None]
    settled_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    payment_started_at: Mapped[datetime | None]
    """When the payment window was last opened for it."""
    razorpay_order_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    """Stays the same for every try, because Razorpay lets an order be paid only once."""
    razorpay_payment_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    """Set when the money has arrived there."""


class Subscription(UuidMixin, TimestampMixin, Base):
    """A paid or given plan of one person, with the limits it was sold with."""

    __tablename__ = "subscriptions"
    __table_args__ = (
        Index("ix_subscriptions_user_id_product_ends_at", "user_id", "product", "ends_at"),
        CheckConstraint("ends_at > starts_at", name="time_forward"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    product: Mapped[Product] = enum_column(Product)
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("plans.id", ondelete="RESTRICT"))
    order_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("plan_orders.id", ondelete="SET NULL"), unique=True
    )
    plan_name: Mapped[str] = mapped_column(String(60))
    text_limit: Mapped[int | None] = mapped_column(Integer)
    image_limit: Mapped[int | None] = mapped_column(Integer)
    audio_minutes: Mapped[int | None] = mapped_column(Integer)
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    ended_early_at: Mapped[datetime | None]


class AllowanceGrant(UuidMixin, CreatedMixin, Base):
    """Something extra that an administrator gave to one person."""

    __tablename__ = "allowance_grants"
    __table_args__ = (
        Index("ix_allowance_grants_user_id_product", "user_id", "product"),
        CheckConstraint("text_extra >= 0 AND image_extra >= 0 AND audio_minutes_extra >= 0", name="positive"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    product: Mapped[Product] = enum_column(Product)
    is_unlimited: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    text_extra: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    image_extra: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    audio_minutes_extra: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    expires_at: Mapped[datetime | None]
    """Null keeps it until an administrator takes it back."""
    note: Mapped[str] = mapped_column(String(200), server_default="")
    given_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class AllowanceUsage(Base):
    """How much of an allowance is used. One row for each person, product, kind and period."""

    __tablename__ = "allowance_usage"
    __table_args__ = (CheckConstraint("used >= 0", name="not_negative"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    product: Mapped[Product] = enum_column(Product, primary_key=True)
    kind: Mapped[AllowanceKind] = enum_column(AllowanceKind, primary_key=True)
    period_start: Mapped[datetime] = mapped_column(primary_key=True)
    used: Mapped[int] = mapped_column(Integer, server_default="0")
    """Answers, or seconds of sound."""
