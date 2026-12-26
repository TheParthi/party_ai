import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, LargeBinary, String, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedMixin, TimestampMixin, UuidMixin
from app.models.enums import Client, RoleName, Theme, UserStatus
from app.models.types import enum_column


class User(UuidMixin, TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        Index("ix_users_status", "status"),
        Index("ix_users_created_at", "created_at"),
    )

    email: Mapped[str] = mapped_column(String(254), unique=True)
    full_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str | None] = mapped_column(String(255))
    """Null for people who sign in with Google and never chose a password."""
    google_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    """Their account at Google, which stays the same when they change their address there."""
    status: Mapped[UserStatus] = enum_column(UserStatus, default=UserStatus.ACTIVE)
    theme: Mapped[Theme] = enum_column(Theme, default=Theme.DARK)
    preferences: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    """``Preferences``. Only what the user has changed."""
    last_login_at: Mapped[datetime | None]

    roles: Mapped[list["Role"]] = relationship(
        secondary="user_roles",
        primaryjoin="User.id == UserRole.user_id",
        secondaryjoin="Role.id == UserRole.role_id",
        lazy="selectin",
        viewonly=True,
    )

    @property
    def has_password(self) -> bool:
        return self.password_hash is not None

    @property
    def role_names(self) -> set[RoleName]:
        return {role.name for role in self.roles}

    @property
    def role(self) -> RoleName:
        """The user's highest role."""
        return next((role for role in RoleName if role in self.role_names), RoleName.USER)

    @property
    def is_admin(self) -> bool:
        return self.role in {RoleName.SUPER_ADMIN, RoleName.ADMIN}


class Role(UuidMixin, CreatedMixin, Base):
    __tablename__ = "roles"

    name: Mapped[RoleName] = enum_column(RoleName, unique=True)
    description: Mapped[str] = mapped_column(String(255))


class UserRole(CreatedMixin, Base):
    __tablename__ = "user_roles"
    __table_args__ = (Index("ix_user_roles_role_id", "role_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("roles.id", ondelete="RESTRICT"), primary_key=True)
    assigned_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class UserSession(UuidMixin, TimestampMixin, Base):
    __tablename__ = "user_sessions"
    __table_args__ = (Index("ix_user_sessions_user_id_revoked_at", "user_id", "revoked_at"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    ip_address: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(255))
    client: Mapped[Client | None] = enum_column(Client, nullable=True)
    """Null in sessions from before version 0.16, until they are renewed."""
    last_seen_at: Mapped[datetime] = mapped_column(server_default=func.now())
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
    revoked_reason: Mapped[str | None] = mapped_column(String(40))


class RefreshToken(UuidMixin, CreatedMixin, Base):
    """Only the SHA-256 digest is stored. The token itself is 256 random bits."""

    __tablename__ = "refresh_tokens"
    __table_args__ = (Index("ix_refresh_tokens_session_id", "session_id"),)

    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_sessions.id", ondelete="CASCADE"))
    token_hash: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True)
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    replaced_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("refresh_tokens.id", ondelete="SET NULL")
    )


class BrowserSignIn(UuidMixin, CreatedMixin, Base):
    """A program waits for somebody to agree on the website. See ``app.services.browser_sign_in``."""

    __tablename__ = "browser_sign_ins"

    client: Mapped[Client] = enum_column(Client)
    code: Mapped[str] = mapped_column(String(8))
    """Shown by the program and by the page, so that people see which sign-in they agree to."""
    secret_hash: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    """Who agreed."""
    expires_at: Mapped[datetime]
