"""Sign-in endpoints.

The access token is returned in the body and is meant to stay in memory. The refresh token is only ever
sent as an HttpOnly cookie, and the endpoints that read it also require a matching CSRF header.

The browser extension names itself with ``X-QA-Client: extension``. Cookies ignore ports, so it gets a
cookie of its own; otherwise signing in to the extension would replace the admin panel's session on the
same host. It cannot read cookies, so its CSRF token travels in the response body.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Request, Response

from app.api.deps import ActorDep, BearerDep, CurrentPrincipal, DbDep, SessionsDep, SettingsDep
from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import ForbiddenError, UnauthenticatedError
from app.core.security import csrf_token_for, csrf_token_matches, read_access_token
from app.schemas.identity import LoginInput, PasswordChange, ProfileUpdate, TokenResponse, UserOut
from app.services import auth, users
from app.services.auth import IssuedTokens

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE = "qa_refresh"
EXTENSION_REFRESH_COOKIE = "qa_ext_refresh"
CSRF_COOKIE = "qa_csrf"
REFRESH_PATH = "/api/v1/auth"
PASSWORD_CHANGES = rate_limit.Limit("password-change", 5, 900)

ClientHeader = Annotated[
    Literal["web", "extension"],
    Header(alias="X-QA-Client", description="`extension` for the browser extension"),
]


def _refresh_cookie(request: Request, client: ClientHeader = "web") -> str | None:
    return request.cookies.get(EXTENSION_REFRESH_COOKIE if client == "extension" else REFRESH_COOKIE)


RefreshCookie = Annotated[str | None, Depends(_refresh_cookie)]
CsrfHeader = Annotated[
    str | None, Header(alias="X-CSRF-Token", description="The value of the qa_csrf cookie")
]


def _set_cookies(response: Response, settings: Settings, refresh_token: str, client: str) -> None:
    max_age = settings.refresh_token_days * 86_400
    response.set_cookie(
        EXTENSION_REFRESH_COOKIE if client == "extension" else REFRESH_COOKIE,
        refresh_token,
        max_age=max_age,
        path=REFRESH_PATH,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
    )
    if client == "extension":
        return
    response.set_cookie(
        CSRF_COOKIE,
        csrf_token_for(settings, refresh_token),
        max_age=max_age,
        path="/",
        httponly=False,  # the page reads this one and sends it back as a header
        secure=settings.cookie_secure,
        samesite="strict",
    )


def _clear_cookies(response: Response, settings: Settings, client: str) -> None:
    secure = settings.cookie_secure
    if client == "extension":
        response.delete_cookie(
            EXTENSION_REFRESH_COOKIE, path=REFRESH_PATH, httponly=True, secure=secure, samesite="strict"
        )
        return
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_PATH, httponly=True, secure=secure, samesite="strict")
    response.delete_cookie(CSRF_COOKIE, path="/", secure=secure, samesite="strict")


def _respond(response: Response, settings: Settings, issued: IssuedTokens, client: str) -> TokenResponse:
    _set_cookies(response, settings, issued.refresh_token, client)
    return TokenResponse(
        access_token=issued.access_token,
        expires_in=settings.access_token_minutes * 60,
        user=UserOut.model_validate(issued.user),
        csrf_token=csrf_token_for(settings, issued.refresh_token) if client == "extension" else None,
    )


def _check_csrf(settings: Settings, refresh_token: str, supplied: str | None) -> None:
    if not csrf_token_matches(settings, refresh_token, supplied):
        raise ForbiddenError("The CSRF token is missing or not valid.", code="csrf_failed")


@router.post("/login")
async def login(
    body: LoginInput,
    response: Response,
    db: DbDep,
    sessions: SessionsDep,
    settings: SettingsDep,
    actor: ActorDep,
    client: ClientHeader = "web",
) -> TokenResponse:
    issued = await auth.login(db, sessions, settings, actor, body.email, body.password)
    return _respond(response, settings, issued, client)


@router.post("/refresh")
async def refresh(
    response: Response,
    db: DbDep,
    settings: SettingsDep,
    actor: ActorDep,
    refresh_token: RefreshCookie,
    csrf: CsrfHeader = None,
    client: ClientHeader = "web",
) -> TokenResponse:
    """Rotate the refresh token. Returns 409 `refresh_in_progress` when another tab has just done so."""
    if refresh_token is None:
        raise UnauthenticatedError("Sign in to continue.")
    _check_csrf(settings, refresh_token, csrf)
    return _respond(response, settings, await auth.refresh(db, settings, actor, refresh_token), client)


@router.post("/logout", status_code=204)
async def logout(
    response: Response,
    db: DbDep,
    settings: SettingsDep,
    actor: ActorDep,
    bearer: BearerDep,
    refresh_token: RefreshCookie,
    csrf: CsrfHeader = None,
    client: ClientHeader = "web",
) -> None:
    """End the session. Works with either token, so it succeeds after the access token has expired."""
    session_id = None
    if refresh_token is not None:
        _check_csrf(settings, refresh_token, csrf)
        session_id = await auth.find_session_id(db, refresh_token)
    elif bearer is not None:
        session_id = read_access_token(settings, bearer.credentials).session_id
    if session_id is not None:
        await auth.logout(db, actor, session_id)
    _clear_cookies(response, settings, client)


@router.get("/me")
async def me(principal: CurrentPrincipal) -> UserOut:
    return UserOut.model_validate(principal.user)


@router.patch("/me")
async def update_me(body: ProfileUpdate, principal: CurrentPrincipal, db: DbDep) -> UserOut:
    """Change your own name, theme or preferences."""
    changes = body.model_dump(mode="json", exclude_none=True, exclude={"preferences"})
    if body.preferences:
        # Null is a choice here: it puts a preference back to its default.
        sent = body.preferences.model_dump(mode="json", exclude_unset=True)
        merged = principal.user.preferences | sent
        changes["preferences"] = {key: value for key, value in merged.items() if value is not None}
    for field, value in changes.items():
        setattr(principal.user, field, value)
    await db.commit()
    await db.refresh(principal.user)
    return UserOut.model_validate(principal.user)


@router.post("/change-password", status_code=204)
async def change_password(
    body: PasswordChange, principal: CurrentPrincipal, db: DbDep, sessions: SessionsDep
) -> None:
    """Signs out every other session of this account."""
    await rate_limit.hit(
        sessions, PASSWORD_CHANGES, str(principal.user.id), "Too many attempts. Try again later."
    )
    await users.change_password(
        db,
        principal.actor,
        principal.user,
        principal.session.id,
        body.current_password,
        body.new_password,
    )
