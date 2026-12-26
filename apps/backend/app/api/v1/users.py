import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import AdminPrincipal, DbDep
from app.models.enums import RoleName, UserStatus
from app.schemas.common import Page
from app.schemas.identity import (
    PasswordSetInput,
    PersonOut,
    RevokedSessions,
    RoleInput,
    SessionOut,
    UserCreate,
    UserDetail,
)
from app.services import users

router = APIRouter(prefix="/users", tags=["users"])


@router.get("")
async def list_users(
    _: AdminPrincipal,
    db: DbDep,
    search: Annotated[str | None, Query(max_length=120, description="Part of a name or email")] = None,
    role: RoleName | None = None,
    status: UserStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[PersonOut]:
    items, total = await users.list_users(
        db, search=(search or "").strip() or None, role=role, status=status, limit=limit, offset=offset
    )
    return Page(items=[PersonOut.model_validate(u) for u in items], total=total, limit=limit, offset=offset)


@router.post("", status_code=201)
async def create_user(body: UserCreate, principal: AdminPrincipal, db: DbDep) -> PersonOut:
    """Administrators can add users. Only a super administrator can add administrators."""
    user = await users.add_user(db, principal.actor, principal.user, **body.model_dump())
    return PersonOut.model_validate(user)


@router.get("/{user_id}")
async def get_user(user_id: uuid.UUID, _: AdminPrincipal, db: DbDep) -> UserDetail:
    user = await users.get_user(db, user_id)
    active = [SessionOut.model_validate(s) for s in await users.list_active_sessions(db, user_id)]
    return UserDetail(**PersonOut.model_validate(user).model_dump(), active_sessions=active)


@router.post("/{user_id}/activate")
async def activate(user_id: uuid.UUID, principal: AdminPrincipal, db: DbDep) -> PersonOut:
    user = await users.set_status(db, principal.actor, principal.user, user_id, UserStatus.ACTIVE)
    return PersonOut.model_validate(user)


@router.post("/{user_id}/deactivate")
async def deactivate(user_id: uuid.UUID, principal: AdminPrincipal, db: DbDep) -> PersonOut:
    """Also signs the user out everywhere."""
    user = await users.set_status(db, principal.actor, principal.user, user_id, UserStatus.DISABLED)
    return PersonOut.model_validate(user)


@router.put("/{user_id}/role")
async def change_role(user_id: uuid.UUID, body: RoleInput, principal: AdminPrincipal, db: DbDep) -> PersonOut:
    """Super administrators only."""
    user = await users.change_role(db, principal.actor, principal.user, user_id, body.role)
    return PersonOut.model_validate(user)


@router.put("/{user_id}/password", status_code=204)
async def set_password(
    user_id: uuid.UUID, body: PasswordSetInput, principal: AdminPrincipal, db: DbDep
) -> None:
    """For somebody who forgot theirs. Also signs them out everywhere."""
    await users.set_password(db, principal.actor, principal.user, user_id, body.password)


@router.post("/{user_id}/revoke-sessions")
async def revoke_sessions(user_id: uuid.UUID, principal: AdminPrincipal, db: DbDep) -> RevokedSessions:
    count = await users.revoke_user_sessions(db, principal.actor, principal.user, user_id)
    return RevokedSessions(revoked=count)
