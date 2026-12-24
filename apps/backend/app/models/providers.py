import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    SmallInteger,
    String,
    UniqueConstraint,
    false,
    text,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UuidMixin
from app.models.enums import (
    Capability,
    ConfigSource,
    ConnectionStatus,
    CredentialStatus,
    Currency,
    ErrorCategory,
    ModelAvailability,
    TaskType,
)
from app.models.types import enum_column


class Provider(UuidMixin, TimestampMixin, Base):
    __tablename__ = "providers"

    name: Mapped[str] = mapped_column(String(80), unique=True)
    provider_type: Mapped[str] = mapped_column(String(40))
    """Key of the adapter in the registry. Not constrained here, so a new adapter needs no migration."""
    base_url: Mapped[str | None] = mapped_column(String(300))
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    connection_status: Mapped[ConnectionStatus] = enum_column(
        ConnectionStatus, default=ConnectionStatus.UNTESTED
    )
    last_test_at: Mapped[datetime | None]
    last_test_latency_ms: Mapped[int | None] = mapped_column(Integer)
    last_success_at: Mapped[datetime | None]
    last_failure_at: Mapped[datetime | None]
    last_failure_category: Mapped[ErrorCategory | None] = enum_column(ErrorCategory)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    credit_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    """Money that was paid in at the provider, as an administrator entered it. No provider tells."""
    credit_currency: Mapped[Currency | None] = enum_column(Currency)
    credit_since: Mapped[datetime | None]
    """What is spent from here on is taken from the credit."""

    credentials: Mapped[list["ProviderCredential"]] = relationship(
        back_populates="provider", order_by="ProviderCredential.created_at.desc()"
    )
    models: Mapped[list["AiModel"]] = relationship(back_populates="provider")


class ProviderCredential(UuidMixin, TimestampMixin, Base):
    """An API key sealed with envelope encryption. The sealed columns are erased on revoke or replace."""

    __tablename__ = "provider_credentials"
    __table_args__ = (
        Index(
            "uq_provider_credentials_active",
            "provider_id",
            unique=True,
            postgresql_where=text("status = 'ACTIVE'"),
        ),
        Index("ix_provider_credentials_provider_id_created_at", "provider_id", "created_at"),
        CheckConstraint(
            "(status = 'ACTIVE') = (ciphertext IS NOT NULL AND nonce IS NOT NULL"
            " AND wrapped_key IS NOT NULL AND wrap_nonce IS NOT NULL AND key_id IS NOT NULL)",
            name="sealed_while_active",
        ),
    )

    provider_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("providers.id", ondelete="RESTRICT"))
    status: Mapped[CredentialStatus] = enum_column(CredentialStatus, default=CredentialStatus.ACTIVE)
    masked_hint: Mapped[str] = mapped_column(String(24))
    encryption_version: Mapped[int] = mapped_column(SmallInteger)
    key_id: Mapped[str | None] = mapped_column(String(64))
    ciphertext: Mapped[bytes | None] = mapped_column(LargeBinary)
    nonce: Mapped[bytes | None] = mapped_column(LargeBinary(12))
    wrapped_key: Mapped[bytes | None] = mapped_column(LargeBinary)
    wrap_nonce: Mapped[bytes | None] = mapped_column(LargeBinary(12))
    last_success_at: Mapped[datetime | None]
    last_failure_at: Mapped[datetime | None]
    last_failure_category: Mapped[ErrorCategory | None] = enum_column(ErrorCategory)
    retired_at: Mapped[datetime | None]
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    provider: Mapped[Provider] = relationship(back_populates="credentials")

    def erase(self, status: CredentialStatus, when: datetime) -> None:
        self.status = status
        self.retired_at = when
        self.ciphertext = self.nonce = self.wrapped_key = self.wrap_nonce = None
        self.key_id = None


class AiModel(UuidMixin, TimestampMixin, Base):
    __tablename__ = "ai_models"
    __table_args__ = (
        UniqueConstraint("provider_id", "model_identifier"),
        CheckConstraint(
            "input_price_per_million >= 0 AND output_price_per_million >= 0", name="price_not_negative"
        ),
        CheckConstraint(
            "(input_price_per_million IS NULL) = (output_price_per_million IS NULL)"
            " AND (input_price_per_million IS NULL) = (price_currency IS NULL)",
            name="price_complete",
        ),
        CheckConstraint("context_window > 0 AND max_output_tokens > 0", name="limits_positive"),
    )

    provider_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("providers.id", ondelete="RESTRICT"))
    model_identifier: Mapped[str] = mapped_column(String(200))
    display_name: Mapped[str] = mapped_column(String(120))
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())

    supports_text_input: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    supports_text_output: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    supports_image_input: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    supports_streaming: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())

    context_window: Mapped[int | None] = mapped_column(Integer)
    max_output_tokens: Mapped[int | None] = mapped_column(Integer)
    limits_verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    """True only when the provider's own API reported the limits."""

    input_price_per_million: Mapped[Decimal | None] = mapped_column(Numeric(14, 6))
    output_price_per_million: Mapped[Decimal | None] = mapped_column(Numeric(14, 6))
    price_currency: Mapped[Currency | None] = enum_column(Currency)
    price_verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    price_source: Mapped[str | None] = mapped_column(String(300))

    config_source: Mapped[ConfigSource] = enum_column(ConfigSource, default=ConfigSource.MANUAL)
    availability: Mapped[ModelAvailability] = enum_column(
        ModelAvailability, default=ModelAvailability.UNVALIDATED
    )
    last_validated_at: Mapped[datetime | None]
    last_validation_error: Mapped[ErrorCategory | None] = enum_column(ErrorCategory)

    provider: Mapped[Provider] = relationship(back_populates="models", lazy="joined", innerjoin=True)

    @property
    def capabilities(self) -> set[Capability]:
        flags = {
            Capability.TEXT_INPUT: self.supports_text_input,
            Capability.TEXT_OUTPUT: self.supports_text_output,
            Capability.IMAGE_INPUT: self.supports_image_input,
            Capability.STREAMING: self.supports_streaming,
        }
        return {capability for capability, supported in flags.items() if supported}


class ProviderQuota(Base):
    """What a provider last said about its own limits for one model."""

    __tablename__ = "provider_quotas"

    model_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ai_models.id", ondelete="CASCADE"), primary_key=True
    )
    requests_limit: Mapped[int | None] = mapped_column(Integer)
    requests_left: Mapped[int | None] = mapped_column(Integer)
    requests_reset_at: Mapped[datetime | None]
    """When all of them are free again."""
    tokens_limit: Mapped[int | None] = mapped_column(Integer)
    tokens_left: Mapped[int | None] = mapped_column(Integer)
    tokens_reset_at: Mapped[datetime | None]
    seen_at: Mapped[datetime]


class ModelRoute(UuidMixin, TimestampMixin, Base):
    """How one task type is served. Its targets are tried in priority order."""

    __tablename__ = "model_routes"
    __table_args__ = (
        CheckConstraint("timeout_seconds BETWEEN 1 AND 300", name="timeout_range"),
        CheckConstraint("max_retries BETWEEN 0 AND 5", name="retries_range"),
    )

    task_type: Mapped[TaskType] = enum_column(TaskType, unique=True)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    timeout_seconds: Mapped[int | None] = mapped_column(Integer)
    """Null means the system default."""
    max_retries: Mapped[int | None] = mapped_column(Integer)
    """Null means the system default."""
    required_capabilities: Mapped[list[str]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    targets: Mapped[list["ModelRouteTarget"]] = relationship(
        back_populates="route",
        order_by="ModelRouteTarget.priority",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class ModelRouteTarget(UuidMixin, TimestampMixin, Base):
    """Priority 1 is the primary model; higher numbers are fallbacks."""

    __tablename__ = "model_route_targets"
    __table_args__ = (
        UniqueConstraint("route_id", "priority"),
        UniqueConstraint("route_id", "model_id"),
        CheckConstraint("priority BETWEEN 1 AND 5", name="priority_range"),
        Index("ix_model_route_targets_model_id", "model_id"),
    )

    route_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("model_routes.id", ondelete="CASCADE"))
    model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ai_models.id", ondelete="RESTRICT"))
    priority: Mapped[int] = mapped_column(SmallInteger)

    route: Mapped[ModelRoute] = relationship(back_populates="targets")
    model: Mapped[AiModel] = relationship(lazy="joined", innerjoin=True)
