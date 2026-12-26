"""Audit trail. Callers pass only safe facts: identifiers, names and changed field names."""

import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Any

from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import redact, request_id_var
from app.models import AuditLog, User
from app.models.enums import AuditOutcome

logger = logging.getLogger("app.audit")

KEEP_STRANGERS = timedelta(days=30)


class AuditAction(StrEnum):
    LOGIN = "auth.login"
    LOGOUT = "auth.logout"
    REFRESH_REUSE = "auth.refresh_token_reuse"
    PASSWORD_CHANGED = "auth.password_changed"
    GOOGLE_CONNECTED = "auth.google_connected"
    PASSWORD_LINK = "auth.password_link"
    PASSWORD_RESET = "auth.password_reset"
    USER_CREATED = "user.created"
    USER_ACTIVATED = "user.activated"
    USER_DEACTIVATED = "user.deactivated"
    USER_ROLE_CHANGED = "user.role_changed"
    USER_SESSIONS_REVOKED = "user.sessions_revoked"
    USER_PASSWORD_SET = "user.password_set"
    SETTINGS_UPDATED = "settings.updated"
    PROVIDER_CREATED = "provider.created"
    PROVIDER_UPDATED = "provider.updated"
    PROVIDER_ENABLED = "provider.enabled"
    PROVIDER_DISABLED = "provider.disabled"
    CREDENTIAL_ADDED = "credential.added"
    CREDENTIAL_REPLACED = "credential.replaced"
    CREDENTIAL_ROTATED = "credential.rotated"
    CREDENTIAL_REVOKED = "credential.revoked"
    CREDENTIAL_TESTED = "credential.tested"
    MODEL_CREATED = "model.created"
    MODEL_UPDATED = "model.updated"
    MODEL_VALIDATED = "model.validated"
    ROUTE_UPDATED = "route.updated"
    BUDGET_UPDATED = "budget.updated"
    AI_ENABLED = "ai.enabled"
    AI_DISABLED = "ai.disabled"
    USER_REGISTERED = "user.registered"
    USER_DELETED = "user.deleted"
    PLAN_CREATED = "plan.created"
    PLAN_UPDATED = "plan.updated"
    PLAN_DELETED = "plan.deleted"
    ORDER_PLACED = "order.placed"
    ORDER_SETTLED = "order.settled"
    ACCESS_GIVEN = "access.given"
    ACCESS_ENDED = "access.ended"


@dataclass(frozen=True)
class Actor:
    """Who did it and from where."""

    user: User | None = None
    ip_address: str | None = None
    user_agent: str | None = None


def record(
    session: AsyncSession,
    actor: Actor,
    action: AuditAction,
    *,
    resource: tuple[str, object] | None = None,
    outcome: AuditOutcome = AuditOutcome.SUCCESS,
    actor_email: str | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    """Add an entry to the caller's transaction, so a change and its record succeed or fail together."""
    session.add(
        AuditLog(
            actor_id=actor.user.id if actor.user else None,
            actor_email=actor.user.email if actor.user else actor_email,
            action=action.value,
            outcome=outcome,
            resource_type=resource[0] if resource else None,
            resource_id=str(resource[1]) if resource else None,
            ip_address=actor.ip_address,
            request_id=request_id_var.get(),
            details=redact(details) if details else None,
        )
    )
    logger.info("audit", extra={"action": action.value, "outcome": outcome.value})


async def forget(session: AsyncSession, user: User) -> None:
    """Take the email and the network addresses of somebody who leaves out of the log.

    What happened and when stays. The database allows no other change of an entry.
    """
    theirs = or_(AuditLog.actor_id == user.id, AuditLog.actor_email == user.email)
    about = (
        AuditLog.resource_type == "user",
        AuditLog.resource_id == str(user.id),
        AuditLog.details.has_key("user"),
    )
    for statement in (
        update(AuditLog).where(theirs).values(actor_email=None, ip_address=None),
        update(AuditLog).where(*about).values(details=AuditLog.details.op("-")("user")),
    ):
        await session.execute(statement.execution_options(synchronize_session=False))


async def forget_strangers(session: AsyncSession) -> None:
    """Failed sign-ins with an address that belongs to nobody here. No account can be deleted for them."""
    strangers = (
        AuditLog.actor_id.is_(None),
        AuditLog.created_at < datetime.now(UTC) - KEEP_STRANGERS,
        AuditLog.actor_email.is_not(None),
        AuditLog.actor_email.not_in(select(User.email)),
    )
    statement = update(AuditLog).where(*strangers).values(actor_email=None, ip_address=None)
    await session.execute(statement.execution_options(synchronize_session=False))
    await session.commit()
