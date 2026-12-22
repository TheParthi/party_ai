"""Audit trail. Callers pass only safe facts: identifiers, names and changed field names."""

import logging
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import redact, request_id_var
from app.models import AuditLog, User
from app.models.enums import AuditOutcome

logger = logging.getLogger("app.audit")


class AuditAction(StrEnum):
    LOGIN = "auth.login"
    LOGOUT = "auth.logout"
    REFRESH_REUSE = "auth.refresh_token_reuse"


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
