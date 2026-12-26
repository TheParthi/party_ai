"""Login, refresh token rotation, logout and session validation."""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import AppError, UnauthenticatedError
from app.core.rate_limit import Limit
from app.core.security import (
    AccessClaims,
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    password_needs_rehash,
    verify_password,
)
from app.db.session import SessionFactory
from app.models import RefreshToken, User, UserSession
from app.models.enums import AuditOutcome, Client, UserStatus
from app.services.audit import Actor, AuditAction, record

LOGIN_PER_ADDRESS = Limit("login-ip", 30, 300)
FAILED_LOGIN_PAIR = Limit("login-pair", 5, 900)
"""One address guessing one account."""
FAILED_LOGIN_ACCOUNT = Limit("login-account", 50, 900)
"""Many addresses guessing one account. Kept high, so a stranger cannot easily lock out the owner."""

REFRESH_RACE_WINDOW = timedelta(seconds=10)
KEEP_ENDED_SESSIONS = timedelta(days=30)
_TOO_MANY = "Too many sign-in attempts. Wait a few minutes and try again."


@dataclass(frozen=True)
class IssuedTokens:
    access_token: str
    refresh_token: str
    session: UserSession
    user: User


class RefreshInProgressError(AppError):
    status_code = 409
    code = "refresh_in_progress"


async def login(
    session: AsyncSession,
    sessions: SessionFactory,
    settings: Settings,
    actor: Actor,
    email: str,
    password: str,
    client: Client = Client.WEB,
) -> IssuedTokens:
    await limit_sign_ins(sessions, actor)
    await rate_limit.hit(sessions, FAILED_LOGIN_PAIR, _pair(actor, email), _TOO_MANY)
    await rate_limit.hit(sessions, FAILED_LOGIN_ACCOUNT, email, _TOO_MANY)

    user = await session.scalar(select(User).where(User.email == email))
    password_ok = await verify_password(user.password_hash if user else None, password)
    if user is None or not password_ok or user.status is not UserStatus.ACTIVE:
        reason = "disabled_account" if user and password_ok else "invalid_credentials"
        record(
            session,
            actor,
            AuditAction.LOGIN,
            outcome=AuditOutcome.FAILURE,
            actor_email=email,
            details={"reason": reason},
        )
        await session.commit()
        message = "The email or password is not correct."
        if settings.google_client_id:
            # Said to everybody, so it does not tell which accounts have no password.
            message += " If you made your account with Google, continue with Google."
        raise UnauthenticatedError(message, code="invalid_credentials")

    if user.password_hash and password_needs_rehash(user.password_hash):
        user.password_hash = await hash_password(password)
    issued = await open_session(session, settings, actor, user, client)
    record(session, Actor(user, actor.ip_address), AuditAction.LOGIN, resource=("session", issued.session.id))
    await session.commit()
    await forgive(sessions, actor, email)
    return issued


async def limit_sign_ins(sessions: SessionFactory, actor: Actor) -> None:
    await rate_limit.hit(sessions, LOGIN_PER_ADDRESS, actor.ip_address or "unknown", _TOO_MANY)


async def forgive(sessions: SessionFactory, actor: Actor, email: str) -> None:
    """Earlier wrong passwords no longer count."""
    await rate_limit.clear(sessions, FAILED_LOGIN_PAIR, _pair(actor, email))
    await rate_limit.clear(sessions, FAILED_LOGIN_ACCOUNT, email)


def _pair(actor: Actor, email: str) -> str:
    return f"{actor.ip_address or 'unknown'}:{email}"


async def open_session(
    session: AsyncSession, settings: Settings, actor: Actor, user: User, client: Client
) -> IssuedTokens:
    now = datetime.now(UTC)
    user.last_login_at = now
    user_session = UserSession(
        user_id=user.id,
        client=client,
        ip_address=actor.ip_address,
        user_agent=actor.user_agent,
        last_seen_at=now,
        expires_at=now + timedelta(days=settings.refresh_token_days),
    )
    session.add(user_session)
    await session.flush()
    return await _issue(session, settings, user, user_session)


async def _issue(
    session: AsyncSession, settings: Settings, user: User, user_session: UserSession
) -> IssuedTokens:
    refresh_token = new_refresh_token()
    session.add(
        RefreshToken(
            session_id=user_session.id,
            token_hash=hash_refresh_token(refresh_token),
            expires_at=user_session.expires_at,
        )
    )
    await session.flush()
    access_token = create_access_token(settings, AccessClaims(user.id, user_session.id))
    return IssuedTokens(access_token, refresh_token, user_session, user)


async def refresh(
    session: AsyncSession, settings: Settings, actor: Actor, refresh_token: str, client: Client = Client.WEB
) -> IssuedTokens:
    """Exchange a refresh token for a new one. Each token works once.

    A token seen a second time within a few seconds is two tabs refreshing together: refuse it without
    ending the session. Later than that it is a stolen copy: revoke the whole session.
    """
    expired = UnauthenticatedError("Your session has ended. Sign in again.", code="session_ended")
    now = datetime.now(UTC)
    token = await session.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == hash_refresh_token(refresh_token))
        .with_for_update()
    )
    if token is None:
        raise expired
    user_session = await session.get(UserSession, token.session_id, with_for_update=True)
    user = await session.get(User, user_session.user_id) if user_session else None
    if user_session is None or user is None or not session_is_usable(user_session, user, now):
        raise expired
    if token.used_at is not None:
        if now - token.used_at < REFRESH_RACE_WINDOW:
            raise RefreshInProgressError("Another tab is refreshing this session.")
        await revoke_sessions(session, [user_session.id], "refresh_token_reuse")
        record(
            session,
            Actor(user, actor.ip_address),
            AuditAction.REFRESH_REUSE,
            resource=("session", user_session.id),
            outcome=AuditOutcome.FAILURE,
        )
        await session.commit()
        raise expired

    token.used_at = now
    user_session.last_seen_at = now
    if user_session.client is None:  # signed in before version 0.16
        user_session.client = client
    issued = await _issue(session, settings, user, user_session)
    token.replaced_by_id = await session.scalar(
        select(RefreshToken.id).where(RefreshToken.token_hash == hash_refresh_token(issued.refresh_token))
    )
    await session.commit()
    return issued


def session_is_usable(user_session: UserSession, user: User, now: datetime) -> bool:
    return (
        user_session.revoked_at is None and user_session.expires_at > now and user.status is UserStatus.ACTIVE
    )


async def authenticate(session: AsyncSession, claims: AccessClaims) -> tuple[User, UserSession]:
    user_session = await session.get(UserSession, claims.session_id)
    user = await session.get(User, claims.user_id)
    if (
        user_session is None
        or user is None
        or user_session.user_id != user.id
        or not session_is_usable(user_session, user, datetime.now(UTC))
    ):
        raise UnauthenticatedError("Your session has ended. Sign in again.", code="session_ended")
    return user, user_session


async def find_session_id(session: AsyncSession, refresh_token: str) -> uuid.UUID | None:
    return await session.scalar(
        select(RefreshToken.session_id).where(RefreshToken.token_hash == hash_refresh_token(refresh_token))
    )


async def logout(session: AsyncSession, actor: Actor, session_id: uuid.UUID) -> None:
    user_session = await session.get(UserSession, session_id)
    if user_session is None or user_session.revoked_at is not None:
        return
    user = await session.get(User, user_session.user_id)
    await revoke_sessions(session, [session_id], "logout")
    record(session, Actor(user, actor.ip_address), AuditAction.LOGOUT, resource=("session", session_id))
    await session.commit()


async def revoke_sessions(session: AsyncSession, session_ids: list[uuid.UUID], reason: str) -> int:
    result = await session.execute(
        update(UserSession)
        .where(UserSession.id.in_(session_ids), UserSession.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC), revoked_reason=reason)
        .returning(UserSession.id)
    )
    return len(result.all())


async def remove_ended_sessions(session: AsyncSession) -> None:
    """The browser and the network address of a session are of no use long after it has ended."""
    oldest = datetime.now(UTC) - KEEP_ENDED_SESSIONS
    ended = or_(UserSession.expires_at < oldest, UserSession.revoked_at < oldest)
    await session.execute(delete(UserSession).where(ended))
    await session.commit()
