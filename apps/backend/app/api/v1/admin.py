"""Overview, audit trail and system settings."""

import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Body, Query
from pydantic import ValidationError
from sqlalchemy import ColumnElement, func, select

from app.api.deps import AdminPrincipal, DbDep, MailDep
from app.core.errors import InvalidInputError
from app.models import AuditLog
from app.models.enums import AuditOutcome
from app.schemas.admin import AuditEntry, MailStatus, Overview
from app.schemas.common import Page
from app.services.audit import AuditAction
from app.services.overview import build_overview
from app.services.settings import RuntimeSettings, update_settings

router = APIRouter(tags=["administration"])


@router.get("/overview")
async def overview(_: AdminPrincipal, db: DbDep) -> Overview:
    return await build_overview(db)


@router.get("/audit-logs")
async def audit_logs(
    _: AdminPrincipal,
    db: DbDep,
    action: AuditAction | None = None,
    outcome: AuditOutcome | None = None,
    actor_id: uuid.UUID | None = None,
    actor: Annotated[str | None, Query(max_length=120, description="Part of the actor's email")] = None,
    since: datetime | None = None,
    until: datetime | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[AuditEntry]:
    conditions: list[ColumnElement[bool]] = []
    if action:
        conditions.append(AuditLog.action == action.value)
    if outcome:
        conditions.append(AuditLog.outcome == outcome)
    if actor_id:
        conditions.append(AuditLog.actor_id == actor_id)
    if actor:
        conditions.append(AuditLog.actor_email.icontains(actor.strip(), autoescape=True))
    if since:
        conditions.append(AuditLog.created_at >= since)
    if until:
        conditions.append(AuditLog.created_at < until)
    total = await db.scalar(select(func.count()).select_from(AuditLog).where(*conditions)) or 0
    query = select(AuditLog).where(*conditions).order_by(AuditLog.created_at.desc(), AuditLog.id)
    entries = (await db.scalars(query.limit(limit).offset(offset))).all()
    return Page(
        items=[AuditEntry.model_validate(e) for e in entries], total=total, limit=limit, offset=offset
    )


@router.get("/settings")
async def get_settings(_: AdminPrincipal, db: DbDep) -> RuntimeSettings:
    return await RuntimeSettings.load(db)


@router.patch("/settings")
async def patch_settings(
    principal: AdminPrincipal,
    db: DbDep,
    changes: Annotated[dict[str, Any], Body(description="Any subset of the fields GET /settings returns")],
) -> RuntimeSettings:
    try:
        return await update_settings(db, principal.actor, changes, principal.user.id)
    except ValidationError as exc:
        details = [
            {"field": ".".join(str(part) for part in e["loc"]), "message": e["msg"]} for e in exc.errors()
        ]
        raise InvalidInputError("Some settings are not valid.", details=details) from None


@router.get("/mail/status")
async def mail_status(_: AdminPrincipal, db: DbDep, mail: MailDep) -> MailStatus:
    """Whether Party can send emails, and whether the mail server takes the user name and the password."""
    await db.commit()  # give the connection back before waiting for the mail server
    return await mail.status()
