"""Sign-in endpoints.

The access token is returned in the body and is meant to stay in memory. The refresh token is only ever
sent as an HttpOnly cookie, and the endpoints that read it also require a matching CSRF header.

Every program but the admin panel names itself with ``X-QA-Client``. Cookies ignore ports, so each gets a
cookie of its own; otherwise signing in to the website would replace the admin panel's session on the same
host. The extension and the application cannot read a CSRF cookie, so for them that token travels in the
body.
"""

import re
import uuid
from typing import Annotated
from urllib.parse import urlencode

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Header, Request, Response
from fastapi.responses import RedirectResponse

from app.api.deps import (
    ActorDep,
    BearerDep,
    CurrentPrincipal,
    DbDep,
    GoogleDep,
    MailDep,
    SessionsDep,
    SettingsDep,
)
from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import AppError, ConflictError, ForbiddenError, UnauthenticatedError
from app.core.security import csrf_token_for, csrf_token_matches, read_access_token
from app.models.enums import Client
from app.schemas.identity import (
    AccountDeletion,
    BrowserSignInAsked,
    BrowserSignInOut,
    BrowserSignInSecret,
    ForgottenPassword,
    LoginInput,
    NewPasswordInput,
    PasswordChange,
    ProfileUpdate,
    RegisterInput,
    TokenResponse,
    UserOut,
)
from app.services import auth, browser_sign_in, users
from app.services.auth import IssuedTokens
from app.services.google import FLOW_MINUTES

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIES = {
    Client.WEB: "qa_refresh",
    Client.WEBSITE: "qa_site_refresh",
    Client.EXTENSION: "qa_ext_refresh",
    Client.DESKTOP: "qa_desktop_refresh",
}
CSRF_COOKIES = {Client.WEB: "qa_csrf", Client.WEBSITE: "qa_site_csrf"}
"""Only for pages, which can read them."""
REFRESH_PATH = "/api/v1/auth"
PASSWORD_CHANGES = rate_limit.Limit("password-change", 5, 900)
"""Also for deleting an account: both ask for the password of somebody who is signed in."""
TOO_MANY = "Too many attempts. Try again later."
LINKS_PER_NETWORK = rate_limit.Limit("password-link-ip", 10, 3_600)
LINKS_PER_ADDRESS = rate_limit.Limit("password-link-email", 3, 3_600)

ClientHeader = Annotated[
    Client, Header(alias="X-QA-Client", description="The program that signs in. `web` is the admin panel.")
]


def _refresh_cookie(request: Request, client: ClientHeader = Client.WEB) -> str | None:
    return request.cookies.get(REFRESH_COOKIES[client])


RefreshCookie = Annotated[str | None, Depends(_refresh_cookie)]
CsrfHeader = Annotated[
    str | None, Header(alias="X-CSRF-Token", description="The value of the qa_csrf or qa_site_csrf cookie")
]


def _set_cookies(response: Response, settings: Settings, refresh_token: str, client: Client) -> None:
    max_age = settings.refresh_token_days * 86_400
    response.set_cookie(
        REFRESH_COOKIES[client],
        refresh_token,
        max_age=max_age,
        path=REFRESH_PATH,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
    )
    if client not in CSRF_COOKIES:
        return
    response.set_cookie(
        CSRF_COOKIES[client],
        csrf_token_for(settings, refresh_token),
        max_age=max_age,
        path="/",
        httponly=False,  # the page reads this one and sends it back as a header
        secure=settings.cookie_secure,
        samesite="strict",
    )


def _clear_cookies(response: Response, settings: Settings, client: Client) -> None:
    secure = settings.cookie_secure
    name = REFRESH_COOKIES[client]
    response.delete_cookie(name, path=REFRESH_PATH, httponly=True, secure=secure, samesite="strict")
    if client in CSRF_COOKIES:
        response.delete_cookie(CSRF_COOKIES[client], path="/", secure=secure, samesite="strict")


def _respond(response: Response, settings: Settings, issued: IssuedTokens, client: Client) -> TokenResponse:
    _set_cookies(response, settings, issued.refresh_token, client)
    return TokenResponse(
        access_token=issued.access_token,
        expires_in=settings.access_token_minutes * 60,
        user=UserOut.model_validate(issued.user),
        csrf_token=csrf_token_for(settings, issued.refresh_token) if client not in CSRF_COOKIES else None,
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
    client: ClientHeader = Client.WEB,
) -> TokenResponse:
    issued = await auth.login(db, sessions, settings, actor, body.email, body.password, client)
    return _respond(response, settings, issued, client)


@router.post("/register", status_code=201)
async def register(
    body: RegisterInput,
    response: Response,
    db: DbDep,
    sessions: SessionsDep,
    settings: SettingsDep,
    actor: ActorDep,
    client: ClientHeader = Client.WEBSITE,
) -> TokenResponse:
    """Make your own account, as the website does. An administrator can close this."""
    issued = await users.register(db, sessions, settings, actor, body, client)
    return _respond(response, settings, issued, client)


@router.post("/refresh")
async def refresh(
    response: Response,
    db: DbDep,
    settings: SettingsDep,
    actor: ActorDep,
    refresh_token: RefreshCookie,
    csrf: CsrfHeader = None,
    client: ClientHeader = Client.WEB,
) -> TokenResponse:
    """Rotate the refresh token. Returns 409 `refresh_in_progress` when another tab has just done so."""
    if refresh_token is None:
        raise UnauthenticatedError("Sign in to continue.")
    _check_csrf(settings, refresh_token, csrf)
    issued = await auth.refresh(db, settings, actor, refresh_token, client)
    return _respond(response, settings, issued, client)


@router.post("/logout", status_code=204)
async def logout(
    response: Response,
    db: DbDep,
    settings: SettingsDep,
    actor: ActorDep,
    bearer: BearerDep,
    refresh_token: RefreshCookie,
    csrf: CsrfHeader = None,
    client: ClientHeader = Client.WEB,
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
    await rate_limit.hit(sessions, PASSWORD_CHANGES, str(principal.user.id), TOO_MANY)
    await users.change_password(
        db,
        principal.actor,
        principal.user,
        principal.session,
        body.current_password,
        body.new_password,
    )


@router.post("/forgot-password", status_code=204)
async def forgot_password(
    body: ForgottenPassword,
    background: BackgroundTasks,
    db: DbDep,
    sessions: SessionsDep,
    settings: SettingsDep,
    actor: ActorDep,
    mail: MailDep,
) -> None:
    """Send a link to a new password. The answer never tells whether there is such an account."""
    if not mail.is_set_up:
        raise ConflictError("Party cannot send emails at the moment.", code="no_mail")
    message = "A link was asked for many times. Wait an hour and try again."
    await rate_limit.hit(sessions, LINKS_PER_NETWORK, actor.ip_address or "unknown", message)
    await rate_limit.hit(sessions, LINKS_PER_ADDRESS, body.email, message)
    letter = await users.password_letter(db, settings, actor, body.email)
    if letter:
        # After the answer, or the time it takes would tell.
        background.add_task(mail.send, body.email, "Choose a new password for Party", letter)


@router.post("/reset-password", status_code=204)
async def reset_password(
    body: NewPasswordInput, db: DbDep, sessions: SessionsDep, settings: SettingsDep, actor: ActorDep
) -> None:
    """Choose a new password with the link from the email. Signs the account out everywhere."""
    user = await users.reset_password(db, settings, actor, body.token, body.new_password)
    await auth.forgive(sessions, actor, user.email)


@router.post("/delete-account", status_code=204)
async def delete_account(
    body: AccountDeletion,
    principal: CurrentPrincipal,
    response: Response,
    db: DbDep,
    sessions: SessionsDep,
    settings: SettingsDep,
    client: ClientHeader = Client.WEB,
) -> None:
    """Delete your own account with everything you wrote, for good. Running plans end with it.

    Administrators are refused: another one has to make the account an ordinary one first.
    """
    await rate_limit.hit(sessions, PASSWORD_CHANGES, str(principal.user.id), TOO_MANY)
    await users.delete_account(db, principal.actor, principal.user, principal.session, body.password)
    _clear_cookies(response, settings, client)


# --- Google, for the website -----------------------------------------------------------------------

GOOGLE_COOKIE = "qa_google"
GOOGLE_PATH = f"{REFRESH_PATH}/google"
AFTER_GOOGLE = "/account"
_OWN_PAGE = re.compile(r"/(?![/\\])[^\\\x00-\x20\x7f]*")


def _own_page(path: str) -> str:
    """The address can come from a link on another site, so only a page of the website counts."""
    return path if len(path) <= 500 and _OWN_PAGE.fullmatch(path) else AFTER_GOOGLE


@router.get("/google", status_code=302, response_class=RedirectResponse)
async def begin_with_google(
    settings: SettingsDep, google: GoogleDep, next: str = AFTER_GOOGLE
) -> RedirectResponse:
    """Opened by the website as a page, not called: it leads to Google and back to `next` on the website."""
    if not google.is_set_up:
        return RedirectResponse(f"{settings.website_url}/signin?problem=google_off", 302)
    address, cookie = google.begin(_own_page(next))
    response = RedirectResponse(address, 302, headers={"Cache-Control": "no-store"})
    response.set_cookie(
        GOOGLE_COOKIE,
        cookie,
        max_age=FLOW_MINUTES * 60,
        path=GOOGLE_PATH,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",  # Google leads back here, and a strict one would stay behind
    )
    return response


@router.get("/google/callback", status_code=302, response_class=RedirectResponse)
async def return_from_google(
    db: DbDep,
    sessions: SessionsDep,
    settings: SettingsDep,
    actor: ActorDep,
    google: GoogleDep,
    state: str = "",
    code: str = "",
    error: str = "",
    cookie: Annotated[str | None, Cookie(alias=GOOGLE_COOKIE)] = None,
) -> RedirectResponse:
    """Where Google leads back to. Signs in to the website, or says on its sign-in page what went wrong."""
    flow = google.open_cookie(cookie)
    problem = "google_failed"
    issued = None
    if error:
        problem = "google_cancelled" if error == "access_denied" else problem
    elif flow and code and google.is_set_up:
        try:
            person = await google.person(flow, state, code)
            issued = await users.enter_with_google(db, sessions, settings, actor, person, Client.WEBSITE)
        except AppError as exc:
            problem = exc.code
    next_page = flow.next if flow else AFTER_GOOGLE
    if issued:
        response = RedirectResponse(settings.website_url + next_page, 302)
        _set_cookies(response, settings, issued.refresh_token, Client.WEBSITE)
    else:
        query = urlencode({"problem": problem, "next": next_page})
        response = RedirectResponse(f"{settings.website_url}/signin?{query}", 302)
    response.headers["Cache-Control"] = "no-store"
    response.delete_cookie(
        GOOGLE_COOKIE, path=GOOGLE_PATH, httponly=True, secure=settings.cookie_secure, samesite="lax"
    )
    return response


# --- The programs, through the website --------------------------------------------------------------


@router.post("/browser", status_code=201)
async def begin_in_browser(
    db: DbDep,
    sessions: SessionsDep,
    settings: SettingsDep,
    actor: ActorDep,
    client: ClientHeader = Client.WEB,
) -> BrowserSignInOut:
    """For the extension and the Windows app: a page to open, where the person signs in and agrees."""
    begun, secret = await browser_sign_in.begin(db, sessions, actor, client)
    return BrowserSignInOut(
        secret=secret,
        url=f"{settings.website_url}/connect/{begun.id}",
        code=begun.code,
        expires_in=int(browser_sign_in.TIME_TO_AGREE.total_seconds()),
    )


@router.post("/browser/finish")
async def finish_in_browser(
    body: BrowserSignInSecret,
    response: Response,
    db: DbDep,
    settings: SettingsDep,
    actor: ActorDep,
    client: ClientHeader = Client.WEB,
) -> TokenResponse:
    """409 `not_confirmed` until the person has agreed, 410 `sign_in_over` when nobody will any more."""
    issued = await browser_sign_in.finish(db, settings, actor, body.secret, client)
    return _respond(response, settings, issued, client)


@router.get("/browser/{sign_in_id}")
async def read_browser_sign_in(sign_in_id: uuid.UUID, db: DbDep) -> BrowserSignInAsked:
    return BrowserSignInAsked.model_validate(await browser_sign_in.find(db, sign_in_id))


@router.post("/browser/{sign_in_id}/agree", status_code=204)
async def agree_to_browser_sign_in(sign_in_id: uuid.UUID, principal: CurrentPrincipal, db: DbDep) -> None:
    """The program that waits gets a session of this person."""
    if principal.session.client is not Client.WEBSITE:
        raise ForbiddenError("This can only be agreed to on the website.")
    await browser_sign_in.agree(db, principal.user, sign_in_id)


@router.delete("/browser/{sign_in_id}", status_code=204)
async def refuse_browser_sign_in(sign_in_id: uuid.UUID, _: CurrentPrincipal, db: DbDep) -> None:
    await browser_sign_in.refuse(db, sign_in_id)
