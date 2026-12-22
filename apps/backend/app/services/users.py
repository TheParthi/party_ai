"""User accounts and roles."""

import uuid

from sqlalchemy import ColumnElement, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ConflictError, ForbiddenError, NotFoundError
from app.core.security import hash_password, verify_password
from app.models import Role, User, UserRole, UserSession
from app.models.enums import RoleName, UserStatus
from app.services.audit import Actor, AuditAction, record
from app.services.auth import revoke_sessions


async def set_role(
    session: AsyncSession, user: User, role: RoleName, assigned_by: uuid.UUID | None = None
) -> None:
    role_id = (await session.scalars(select(Role.id).where(Role.name == role))).one()
    await session.execute(delete(UserRole).where(UserRole.user_id == user.id))
    session.add(UserRole(user_id=user.id, role_id=role_id, assigned_by=assigned_by))
    await session.flush()
    await session.refresh(user, ["roles"])


async def create_user(
    session: AsyncSession,
    *,
    email: str,
    full_name: str,
    password: str,
    role: RoleName,
    assigned_by: uuid.UUID | None = None,
) -> User:
    user_id = await session.scalar(
        insert(User)
        .values(
            id=uuid.uuid4(), email=email, full_name=full_name, password_hash=await hash_password(password)
        )
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User.id)
    )
    if user_id is None:
        raise ConflictError("An account with this email already exists.", code="email_in_use")
    user = await session.get_one(User, user_id)
    await set_role(session, user, role, assigned_by)
    return user


async def list_users(
    session: AsyncSession,
    *,
    search: str | None,
    role: RoleName | None,
    status: UserStatus | None,
    limit: int,
    offset: int,
) -> tuple[list[User], int]:
    conditions: list[ColumnElement[bool]] = []
    if search:
        conditions.append(
            or_(
                User.email.icontains(search, autoescape=True),
                User.full_name.icontains(search, autoescape=True),
            )
        )
    if status:
        conditions.append(User.status == status)
    if role:
        conditions.append(User.id.in_(select(UserRole.user_id).join(Role).where(Role.name == role)))
    total = await session.scalar(select(func.count()).select_from(User).where(*conditions)) or 0
    query = select(User).where(*conditions).order_by(User.created_at.desc(), User.id)
    return list((await session.scalars(query.limit(limit).offset(offset))).all()), total


async def get_user(session: AsyncSession, user_id: uuid.UUID) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise NotFoundError("This user does not exist.")
    return user


async def list_active_sessions(session: AsyncSession, user_id: uuid.UUID) -> list[UserSession]:
    query = select(UserSession).where(
        UserSession.user_id == user_id,
        UserSession.revoked_at.is_(None),
        UserSession.expires_at > func.now(),
    )
    return list((await session.scalars(query.order_by(UserSession.last_seen_at.desc()))).all())


def _check_may_manage(manager: User, role: RoleName) -> None:
    if manager.role is RoleName.SUPER_ADMIN:
        return
    if manager.role is not RoleName.ADMIN or role is not RoleName.USER:
        raise ForbiddenError("Only a super administrator can manage administrators.")


async def _lock_for_change(session: AsyncSession, manager_id: uuid.UUID, user_id: uuid.UUID) -> User:
    """Lock both accounts in a fixed order, then check permission on the locked rows.

    Without this, two super administrators demoting each other at the same moment would leave none.
    """
    if manager_id == user_id:
        raise AppError("You cannot do this to your own account.", code="own_account", status_code=409)
    query = (
        select(User)
        .where(User.id.in_([manager_id, user_id]))
        .order_by(User.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    found = {user.id: user for user in (await session.scalars(query)).all()}
    if user_id not in found:
        raise NotFoundError("This user does not exist.")
    manager = found[manager_id]
    if manager.status is not UserStatus.ACTIVE:
        raise ForbiddenError("Your account is no longer active.")
    _check_may_manage(manager, found[user_id].role)
    return found[user_id]


async def add_user(
    session: AsyncSession,
    actor: Actor,
    manager: User,
    *,
    email: str,
    full_name: str,
    password: str,
    role: RoleName,
) -> User:
    _check_may_manage(manager, role)
    user = await create_user(
        session, email=email, full_name=full_name, password=password, role=role, assigned_by=manager.id
    )
    record(session, actor, AuditAction.USER_CREATED, resource=("user", user.id), details={"role": role.value})
    await session.commit()
    return user


async def set_status(
    session: AsyncSession, actor: Actor, manager: User, user_id: uuid.UUID, status: UserStatus
) -> User:
    user = await _lock_for_change(session, manager.id, user_id)
    if user.status is not status:
        user.status = status
        action = AuditAction.USER_ACTIVATED
        if status is UserStatus.DISABLED:
            action = AuditAction.USER_DEACTIVATED
            await _revoke_all(session, user.id, "account_disabled")
        record(session, actor, action, resource=("user", user.id))
        await session.commit()
        await session.refresh(user)
    return user


async def change_role(
    session: AsyncSession, actor: Actor, manager: User, user_id: uuid.UUID, role: RoleName
) -> User:
    user = await _lock_for_change(session, manager.id, user_id)
    if manager.role is not RoleName.SUPER_ADMIN:
        raise ForbiddenError("Only a super administrator can change roles.")
    if user.role is not role:
        previous = user.role
        await set_role(session, user, role, manager.id)
        record(
            session,
            actor,
            AuditAction.USER_ROLE_CHANGED,
            resource=("user", user.id),
            details={"from": previous.value, "to": role.value},
        )
        await session.commit()
        await session.refresh(user)
    return user


async def _revoke_all(
    session: AsyncSession, user_id: uuid.UUID, reason: str, keep: uuid.UUID | None = None
) -> int:
    active = [s.id for s in await list_active_sessions(session, user_id) if s.id != keep]
    return await revoke_sessions(session, active, reason) if active else 0


async def revoke_user_sessions(session: AsyncSession, actor: Actor, manager: User, user_id: uuid.UUID) -> int:
    await _lock_for_change(session, manager.id, user_id)
    count = await _revoke_all(session, user_id, "revoked_by_admin")
    record(
        session,
        actor,
        AuditAction.USER_SESSIONS_REVOKED,
        resource=("user", user_id),
        details={"count": count},
    )
    await session.commit()
    return count


async def change_password(
    session: AsyncSession, actor: Actor, user: User, current_session: uuid.UUID, current: str, new: str
) -> None:
    """Also signs out every other session of the account."""
    if not await verify_password(user.password_hash, current):
        raise AppError("The current password is not correct.", code="wrong_password")
    user.password_hash = await hash_password(new)
    await _revoke_all(session, user.id, "password_changed", keep=current_session)
    record(session, actor, AuditAction.PASSWORD_CHANGED, resource=("user", user.id))
    await session.commit()
