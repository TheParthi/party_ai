"""Signing in with Google, for the website. The programs use it through the website.

The browser is sent to Google and comes back with a code. The server exchanges the code itself, with its
secret, so what it learns about a person comes from Google and not from the browser.
"""

import base64
import hashlib
import logging
import secrets
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from app.core.config import Settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)

CALLBACK = "/api/v1/auth/google/callback"
FLOW_MINUTES = 10
_AUDIENCE = "quickassist-google"
_ISSUERS = {"https://accounts.google.com", "accounts.google.com"}
_CLOCK = 60
"""Seconds that our clock may be behind or ahead."""


class GoogleError(AppError):
    """The reason is in the log. The person can only try again."""

    code = "google_failed"

    def __init__(self) -> None:
        super().__init__("Signing in with Google did not work. Try again.")


@dataclass(frozen=True)
class GooglePerson:
    id: str
    """Google never gives it to anybody else, unlike an address."""
    email: str
    name: str
    owns_address: bool
    """Google itself runs the mailbox. Of other addresses it only knows that they were checked once."""


@dataclass(frozen=True)
class Flow:
    """What has to be the same when the browser comes back. It travels in a signed cookie."""

    state: str
    nonce: str
    verifier: str
    next: str


class Google:
    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        self._settings = settings
        self._http = http
        self._callback = settings.website_url.rstrip("/") + CALLBACK

    @property
    def is_set_up(self) -> bool:
        return bool(self._settings.google_client_id)

    def begin(self, next_path: str) -> tuple[str, str]:
        """The address at Google, and the cookie."""
        flow = Flow(
            state=secrets.token_urlsafe(32),
            nonce=secrets.token_urlsafe(32),
            verifier=secrets.token_urlsafe(32),
            next=next_path,
        )
        challenge = base64.urlsafe_b64encode(hashlib.sha256(flow.verifier.encode()).digest())
        query = {
            "client_id": self._settings.google_client_id,
            "redirect_uri": self._callback,
            "response_type": "code",
            "scope": "openid email profile",
            "state": flow.state,
            "nonce": flow.nonce,
            "code_challenge": challenge.decode().rstrip("="),
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
        cookie = {**flow.__dict__, "aud": _AUDIENCE, "exp": int(time.time()) + FLOW_MINUTES * 60}
        return f"{self._settings.google_sign_in_url}?{urlencode(query)}", self._sign(cookie)

    def _sign(self, values: dict[str, Any]) -> str:
        return jwt.encode(values, self._settings.jwt_secret.get_secret_value(), algorithm="HS256")

    def open_cookie(self, cookie: str | None) -> Flow | None:
        """Nothing when it was not made here, or too long ago."""
        try:
            key = self._settings.jwt_secret.get_secret_value()
            values = jwt.decode(cookie or "", key, algorithms=["HS256"], audience=_AUDIENCE)
            return Flow(**{name: str(values[name]) for name in ("state", "nonce", "verifier", "next")})
        except (jwt.PyJWTError, KeyError):
            return None

    async def person(self, flow: Flow, state: str, code: str) -> GooglePerson:
        """Who came back from Google with this code."""
        if not secrets.compare_digest(flow.state.encode(), state.encode()):
            logger.warning("google_state_differs")
            raise GoogleError
        return self._read(await self._exchange(flow, code), flow)

    async def _exchange(self, flow: Flow, code: str) -> str:
        form = {
            "client_id": self._settings.google_client_id,
            "client_secret": self._settings.google_client_secret.get_secret_value(),
            "code": code,
            "code_verifier": flow.verifier,
            "grant_type": "authorization_code",
            "redirect_uri": self._callback,
        }
        try:
            response = await self._http.post(self._settings.google_token_url, data=form, timeout=15)
            body = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("google_not_reached", extra={"reason": type(exc).__name__})
            raise GoogleError from exc
        if response.status_code != 200 or not isinstance(body, dict) or "id_token" not in body:
            # The name of the error, such as invalid_client, tells an administrator what to correct.
            reason = body.get("error") if isinstance(body, dict) else None
            logger.warning(
                "google_refused", extra={"status": response.status_code, "reason": str(reason)[:80]}
            )
            raise GoogleError
        return str(body["id_token"])

    def _read(self, id_token: str, flow: Flow) -> GooglePerson:
        """The token came from Google itself over TLS, which vouches for it. What it says is still checked."""
        try:
            claims = jwt.decode(id_token, options={"verify_signature": False})
        except jwt.PyJWTError as exc:
            logger.warning("google_token_unreadable")
            raise GoogleError from exc
        expires = claims.get("exp")
        wrong = [
            name
            for name, right in {
                "iss": claims.get("iss") in _ISSUERS,
                "aud": claims.get("aud") == self._settings.google_client_id,
                "exp": isinstance(expires, int | float) and expires > time.time() - _CLOCK,
                "nonce": secrets.compare_digest(str(claims.get("nonce")).encode(), flow.nonce.encode()),
                "sub": isinstance(claims.get("sub"), str) and 0 < len(claims["sub"]) <= 255,
                "email": isinstance(claims.get("email"), str) and 3 <= len(claims["email"]) <= 254,
            }.items()
            if not right
        ]
        if wrong:
            logger.warning("google_token_wrong", extra={"claims": wrong})
            raise GoogleError
        email = claims["email"].lower()
        if claims.get("email_verified") not in {True, "true"}:
            raise AppError("Google has not checked your email address yet.", code="google_unverified")
        return GooglePerson(
            id=claims["sub"],
            email=email,
            name=(str(claims.get("name") or "").strip() or email.partition("@")[0])[:120],
            owns_address=email.endswith("@gmail.com") or bool(claims.get("hd")),
        )
