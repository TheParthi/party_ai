"""User accounts and roles."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import AppError, ConflictError, ForbiddenError, NotFoundError, UnauthenticatedError
from app.core.security import (
    RESET_MINUTES,
    create_reset_token,
    hash_password,
    reset_token_is_good,
    reset_token_owner,
    verify_password,
)
from app.db.session import SessionFactory
from app.models import (
    AllowanceGrant,
    AllowanceUsage,
    BudgetLimit,
    Conversation,
    Role,
    Subscription,
    User,
    UserRole,
    UserSession,
)
from app.models.enums import Client, RoleName, UserStatus
from app.schemas.identity import RegisterInput
from app.services import plans
from app.services.audit import Actor, AuditAction, forget, record
from app.services.auth import IssuedTokens, limit_sign_ins, open_session, revoke_sessions
from app.services.google import GooglePerson
from app.services.settings import RuntimeSettings

REGISTRATIONS = rate_limit.Limit("register-ip", 10, 3_600)
JUST_SIGNED_IN = timedelta(minutes=15)
"""Stands in for the password where an account has none."""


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
    password: str | None,
    role: RoleName,
    assigned_by: uuid.UUID | None = None,
    google_id: str | None = None,
) -> User:
    user_id = await session.scalar(
        insert(User)
        .values(
            id=uuid.uuid4(),
            email=email,
            full_name=full_name,
            password_hash=await hash_password(password) if password else None,
            google_id=google_id,
        )
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User.id)
    )
    if user_id is None:
        raise ConflictError("An account with this email already exists.", code="email_in_use")
    user = await session.get_one(User, user_id)
    await set_role(session, user, role, assigned_by)
    return user


async def register(
    session: AsyncSession,
    sessions: SessionFactory,
    settings: Settings,
    actor: Actor,
    values: RegisterInput,
    client: Client,
) -> IssuedTokens:
    """Somebody makes their own account on the website, and is signed in at once."""
    await _check_may_register(session, sessions, actor)
    user = await create_user(
        session, email=values.email, full_name=values.full_name, password=values.password, role=RoleName.USER
    )
    issued = await open_session(session, settings, actor, user, client)
    record(session, Actor(user, actor.ip_address), AuditAction.USER_REGISTERED, resource=("user", user.id))
    await session.commit()
    return issued


async def _check_may_register(session: AsyncSession, sessions: SessionFactory, actor: Actor) -> None:
    if not (await RuntimeSettings.load(session)).signup_enabled:
        raise ForbiddenError("New accounts cannot be made at the moment.", code="signup_closed")
    message = "Too many accounts were made from your network. Try again in an hour."
    await rate_limit.hit(sessions, REGISTRATIONS, actor.ip_address or "unknown", message)


async def enter_with_google(
    session: AsyncSession,
    sessions: SessionFactory,
    settings: Settings,
    actor: Actor,
    person: GooglePerson,
    client: Client,
) -> IssuedTokens:
    """Sign in, and make the account or connect the one with this address when it is the first time."""
    await limit_sign_ins(sessions, actor)
    user = await session.scalar(select(User).where(User.google_id == person.id))
    if user is None:
        user = await session.scalar(select(User).where(User.email == person.email).with_for_update())
        if user is None:
            await _check_may_register(session, sessions, actor)
            user = await create_user(
                session,
                email=person.email,
                full_name=person.name,
                password=None,
                role=RoleName.USER,
                google_id=person.id,
            )
            record(
                session,
                Actor(user, actor.ip_address),
                AuditAction.USER_REGISTERED,
                resource=("user", user.id),
                details={"with": "google"},
            )
        elif user.status is UserStatus.ACTIVE:
            await _connect_google(session, actor, user, person)
    if user.status is not UserStatus.ACTIVE:
        raise UnauthenticatedError("This account is switched off.", code="account_disabled")
    issued = await open_session(session, settings, actor, user, client)
    record(
        session,
        Actor(user, actor.ip_address),
        AuditAction.LOGIN,
        resource=("session", issued.session.id),
        details={"with": "google"},
    )
    await session.commit()
    return issued


async def _connect_google(session: AsyncSession, actor: Actor, user: User, person: GooglePerson) -> None:
    """The first time with Google for an account that exists already.

    Nobody checked the address when the account was made, so somebody else may have made it and be waiting
    with its password. Google knows whose address it is: the old password and its sessions end. An
    administrator's account was made by hand and keeps its password, which the admin panel needs.
    """
    if user.google_id is not None or not person.owns_address:
        raise ConflictError("Sign in to this account with its password.", code="use_password")
    user.google_id = person.id
    if user.last_login_at is None:  # made for them, and never used
        user.full_name = person.name
    if not user.is_admin and user.has_password:
        user.password_hash = None
        await _revoke_all(session, user.id, "google_connected")
    record(session, Actor(user, actor.ip_address), AuditAction.GOOGLE_CONNECTED, resource=("user", user.id))


async def list_users(
    session: AsyncSession,
    *,
    search: str | None,
    role: RoleName | None,
    status: UserStatus | None,
    limit: int,
    offset: int,
) -> tuple[list[User], int]:
    conditions: list[ColumnElement[bool]] = [User.status != UserStatus.DELETED]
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
    if user is None or user.status is UserStatus.DELETED:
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
    if user_id not in found or found[user_id].status is UserStatus.DELETED:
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


async def set_password(
    session: AsyncSession, actor: Actor, manager: User, user_id: uuid.UUID, password: str
) -> None:
    """For somebody who forgot theirs. Signs the account out everywhere, whoever used it."""
    user = await _lock_for_change(session, manager.id, user_id)
    user.password_hash = await hash_password(password)
    await _revoke_all(session, user.id, "password_set_by_admin")
    record(session, actor, AuditAction.USER_PASSWORD_SET, resource=("user", user.id))
    await session.commit()


async def _check_is_owner(user: User, current: UserSession, password: str | None, wrong: str) -> None:
    """Before something that cannot be undone: a program left open is not enough."""
    if user.has_password:
        if not await verify_password(user.password_hash, password or ""):
            raise AppError(wrong, code="wrong_password")
    elif current.created_at < datetime.now(UTC) - JUST_SIGNED_IN:
        raise ForbiddenError("Sign in with Google again first.", code="sign_in_again")


async def change_password(
    session: AsyncSession, actor: Actor, user: User, current: UserSession, password: str | None, new: str
) -> None:
    """Also signs out every other session of the account."""
    await _check_is_owner(user, current, password, "The current password is not correct.")
    user.password_hash = await hash_password(new)
    await _revoke_all(session, user.id, "password_changed", keep=current.id)
    record(session, actor, AuditAction.PASSWORD_CHANGED, resource=("user", user.id))
    await session.commit()


LETTER = """Hello,

somebody asked for a new password for the Party account of this email address.
Open this link within {minutes} minutes to choose one:

{link}

It works once. If it was not you, do nothing: your password stays as it is.

Party
{website}
"""


async def password_letter(session: AsyncSession, settings: Settings, actor: Actor, email: str) -> str | None:
    """What the email says to somebody who forgot their password. None if nobody here has this address.

    It holds nothing that people enter themselves, such as their name: anybody can make an account with the
    address of somebody else, and would write to them through our server.
    """
    user = await session.scalar(select(User).where(User.email == email, User.status == UserStatus.ACTIVE))
    if user is None:
        return None
    resource = ("user", user.id)
    record(session, Actor(ip_address=actor.ip_address), AuditAction.PASSWORD_LINK, resource=resource)
    await session.commit()
    # Behind the #, so that it is in no log of a server.
    token = create_reset_token(settings, user.id, user.password_hash or "")
    link = f"{settings.website_url}/new-password#{token}"
    return LETTER.format(link=link, minutes=RESET_MINUTES, website=settings.website_url)


async def reset_password(
    session: AsyncSession, settings: Settings, actor: Actor, token: str, password: str
) -> User:
    """With the link of the email. Signs the account out everywhere, whoever used it."""
    owner = reset_token_owner(token)
    user = await session.get(User, owner, with_for_update=True) if owner else None
    if (
        user is None
        or user.status is not UserStatus.ACTIVE
        or not reset_token_is_good(settings, token, user.password_hash or "")
    ):
        raise AppError("This link no longer works. Ask for a new one.", code="link_not_valid")
    user.password_hash = await hash_password(password)
    await _revoke_all(session, user.id, "password_reset")
    record(session, Actor(user, actor.ip_address), AuditAction.PASSWORD_RESET, resource=("user", user.id))
    await session.commit()
    return user


_GOES_WITH_THE_ACCOUNT = (
    Conversation,  # with its messages and pictures
    UserSession,
    Subscription,
    AllowanceGrant,
    AllowanceUsage,
    BudgetLimit,
)


async def delete_account(
    session: AsyncSession, actor: Actor, user: User, current: UserSession, password: str | None
) -> None:
    """Somebody leaves for good. What they wrote and who they were cannot be brought back.

    Orders and usage figures stay, because the books and the budgets need them, without telling whose they
    were.
    """
    await _check_is_owner(user, current, password, "The password is not correct.")
    await session.refresh(user, with_for_update=True)
    if user.status is UserStatus.DELETED:
        return  # a second click
    await session.refresh(user, ["roles"])
    if user.is_admin:
        raise ForbiddenError("An administrator account cannot be deleted here.", code="administrator_account")
    await plans.cancel_waiting_orders(session, actor, user)
    for owned in _GOES_WITH_THE_ACCOUNT:
        await session.execute(delete(owned).where(owned.user_id == user.id))
    record(session, actor, AuditAction.USER_DELETED, resource=("user", user.id))
    await session.flush()
    await forget(session, user)
    user.email = f"deleted-{user.id.hex}@deleted.invalid"
    user.full_name = "Deleted account"
    user.password_hash = user.google_id = None
    user.status = UserStatus.DELETED
    user.preferences = {}
    user.last_login_at = None
    await session.commit()
