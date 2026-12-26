"""Signing in to the extension and the Windows application through the website.

The program asks for a sign-in and opens a page of the website. Whoever is signed in there agrees, and the
program, which alone knows the secret, picks up a session of its own. So every way to sign in to the website
works for the programs, and none of them ever sees a password or a token of Google.
"""

import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import AppError, ConflictError, NotFoundError
from app.core.security import hash_refresh_token
from app.db.session import SessionFactory
from app.models import BrowserSignIn, User
from app.models.enums import Client, UserStatus
from app.services.audit import Actor, AuditAction, record
from app.services.auth import IssuedTokens, open_session

TIME_TO_AGREE = timedelta(minutes=10)
BEGUN = rate_limit.Limit("browser-sign-in", 30, 900)
_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
"""Without those that look alike."""


class SignInOverError(AppError):
    status_code = 410
    code = "sign_in_over"

    def __init__(self) -> None:
        super().__init__("This sign-in is over. Start again.")


async def begin(
    session: AsyncSession, sessions: SessionFactory, actor: Actor, client: Client
) -> tuple[BrowserSignIn, str]:
    """The sign-in, and the secret that only the program gets."""
    if client not in {Client.EXTENSION, Client.DESKTOP}:
        raise AppError("Only the extension and the Windows app sign in this way.", code="wrong_client")
    message = "Too many sign-ins were started from your network. Wait a few minutes and try again."
    await rate_limit.hit(sessions, BEGUN, actor.ip_address or "unknown", message)
    letters = "".join(secrets.choice(_LETTERS) for _ in range(6))
    secret = secrets.token_urlsafe(32)
    begun = BrowserSignIn(
        client=client,
        code=f"{letters[:3]}-{letters[3:]}",
        secret_hash=hash_refresh_token(secret),
        expires_at=datetime.now(UTC) + TIME_TO_AGREE,
    )
    session.add(begun)
    await session.commit()
    return begun, secret


async def find(session: AsyncSession, sign_in_id: uuid.UUID, *, lock: bool = False) -> BrowserSignIn:
    """One that still waits for somebody to agree."""
    found = await session.get(BrowserSignIn, sign_in_id, with_for_update=lock)
    if found is None or found.user_id is not None or found.expires_at <= datetime.now(UTC):
        raise NotFoundError("This sign-in is over. Start again in the program.")
    return found


async def agree(session: AsyncSession, user: User, sign_in_id: uuid.UUID) -> None:
    (await find(session, sign_in_id, lock=True)).user_id = user.id
    await session.commit()


async def refuse(session: AsyncSession, sign_in_id: uuid.UUID) -> None:
    await session.delete(await find(session, sign_in_id, lock=True))
    await session.commit()


async def finish(
    session: AsyncSession, settings: Settings, actor: Actor, secret: str, client: Client
) -> IssuedTokens:
    """What the program asks until somebody has agreed. It works once."""
    found = await session.scalar(
        select(BrowserSignIn)
        .where(BrowserSignIn.secret_hash == hash_refresh_token(secret), BrowserSignIn.client == client)
        .with_for_update()
    )
    if found is None or found.expires_at <= datetime.now(UTC):
        raise SignInOverError
    if found.user_id is None:
        raise ConflictError("Nobody has agreed on the website yet.", code="not_confirmed")
    user = await session.get(User, found.user_id)
    await session.delete(found)
    if user is None or user.status is not UserStatus.ACTIVE:
        await session.commit()
        raise SignInOverError
    issued = await open_session(session, settings, actor, user, client)
    session_of = ("session", issued.session.id)
    record(
        session,
        Actor(user, actor.ip_address),
        AuditAction.LOGIN,
        resource=session_of,
        details={"through": "website"},
    )
    await session.commit()
    return issued


async def remove_old(session: AsyncSession) -> None:
    await session.execute(delete(BrowserSignIn).where(BrowserSignIn.expires_at < datetime.now(UTC)))
    await session.commit()
