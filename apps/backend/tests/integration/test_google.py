"""Signing in with Google, with a stand-in for Google that is asked over HTTP as the real one is."""

import base64
import hashlib
import time
from collections.abc import AsyncIterator, Iterator
from datetime import timedelta
from typing import Any
from urllib.parse import parse_qs, parse_qsl, urlsplit

import httpx
import jwt
import pytest
import respx
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import select, update

from app.db.session import SessionFactory
from app.models import AuditLog, SystemSetting, User, UserSession
from app.models.enums import RoleName, UserStatus
from app.services.google import Google
from tests.conftest import PASSWORD, MakeUser, http_client, make_settings, sign_in

_HOUR = timedelta(hours=1)

BEGIN = "/api/v1/auth/google"
CALLBACK = "/api/v1/auth/google/callback"
CLIENT_ID = "1234-abc.apps.googleusercontent.com"
SECRET = "GOCSPX-stand-in"
SITE = "http://localhost:5200"
WEBSITE = {"X-QA-Client": "website"}


class StandIn:
    """Google. ``claims`` change what it says about the person, ``failure`` makes it refuse."""

    def __init__(self, router: respx.Router) -> None:
        self.claims: dict[str, Any] = {}
        self.failure: httpx.Response | Exception | None = None
        self.forms: list[dict[str, str]] = []
        self.asked: dict[str, str] = {}
        router.post("https://oauth2.googleapis.com/token").mock(side_effect=self._exchange)

    def _exchange(self, request: httpx.Request) -> httpx.Response:
        self.forms.append(dict(parse_qsl(request.content.decode())))
        if isinstance(self.failure, Exception):
            raise self.failure
        if self.failure:
            return self.failure
        claims = {
            "iss": "https://accounts.google.com",
            "aud": CLIENT_ID,
            "sub": "108",
            "email": "Asha@gmail.com",
            "email_verified": True,
            "name": "Asha Rao",
            "nonce": self.asked["nonce"],
            "exp": int(time.time()) + 3600,
        } | self.claims
        return httpx.Response(
            200, json={"id_token": jwt.encode(claims, "not checked" * 4, algorithm="HS256")}
        )


@pytest.fixture
def google(app: FastAPI) -> Iterator[StandIn]:
    settings = make_settings(google_client_id=CLIENT_ID, google_client_secret=SecretStr(SECRET))
    without_keys = app.state.google  # the application is shared by all tests
    app.state.google = Google(settings, app.state.http)
    with respx.mock(assert_all_called=False) as router:
        yield StandIn(router)
    app.state.google = without_keys


async def go_to_google(http: httpx.AsyncClient, google: StandIn, next_page: str = "/account") -> None:
    response = await http.get(BEGIN, params={"next": next_page})
    assert response.status_code == 302
    google.asked = dict(parse_qsl(urlsplit(response.headers["location"]).query))


async def come_back(http: httpx.AsyncClient, google: StandIn, **changes: str) -> httpx.Response:
    return await http.get(CALLBACK, params={"state": google.asked["state"], "code": "one-time"} | changes)


async def enter(http: httpx.AsyncClient, google: StandIn, next_page: str = "/account") -> httpx.Response:
    await go_to_google(http, google, next_page)
    return await come_back(http, google)


def problem_of(response: httpx.Response) -> str:
    assert response.status_code == 302
    address = urlsplit(response.headers["location"])
    assert f"{address.scheme}://{address.netloc}{address.path}" == f"{SITE}/signin"
    assert "qa_site_refresh" not in response.cookies
    return parse_qs(address.query)["problem"][0]


async def renew(http: httpx.AsyncClient) -> dict[str, Any]:
    """What the website does when it opens: it has only the cookies."""
    headers = WEBSITE | {"X-CSRF-Token": http.cookies["qa_site_csrf"]}
    response = await http.post("/api/v1/auth/refresh", headers=headers)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    http.headers["Authorization"] = f"Bearer {body['access_token']}"
    return body


@pytest.fixture
async def site(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with http_client(app) as http:
        yield http


async def test_google_is_asked_for_nothing_but_who_it_is(site: httpx.AsyncClient, google: StandIn) -> None:
    response = await site.get(BEGIN)
    assert response.headers["location"].startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    await go_to_google(site, google)
    asked = google.asked
    assert (asked["client_id"], asked["response_type"]) == (CLIENT_ID, "code")
    assert asked["scope"] == "openid email profile"
    assert asked["redirect_uri"] == f"{SITE}{CALLBACK}"
    assert SECRET not in response.headers["location"] + response.headers["set-cookie"]
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and f"path={BEGIN}" in cookie

    await come_back(site, google)
    [form] = google.forms
    digest = hashlib.sha256(form["code_verifier"].encode()).digest()
    assert base64.urlsafe_b64encode(digest).decode().rstrip("=") == asked["code_challenge"]
    assert (form["code"], form["client_secret"]) == ("one-time", SECRET)


async def test_the_first_time_makes_an_account(
    site: httpx.AsyncClient, google: StandIn, sessions: SessionFactory
) -> None:
    response = await enter(site, google, "/pricing?plan=7")
    assert response.headers["location"] == f"{SITE}/pricing?plan=7"
    person = (await renew(site))["user"]
    assert (person["email"], person["full_name"]) == ("asha@gmail.com", "Asha Rao")
    assert (person["role"], person["has_password"]) == ("USER", False)

    # The second time it is the same account, also after the address at Google has changed.
    google.claims = {"email": "asha.rao@gmail.com"}
    await enter(site, google)
    assert (await renew(site))["user"]["id"] == person["id"]
    async with sessions() as session:
        actions = (await session.scalars(select(AuditLog.action).order_by(AuditLog.created_at))).all()
    assert actions == ["user.registered", "auth.login", "auth.login"]


async def test_an_account_without_a_password_cannot_be_entered_with_one(
    site: httpx.AsyncClient, google: StandIn
) -> None:
    await enter(site, google)
    for password in ("", " ", "None", PASSWORD):
        response = await site.post(
            "/api/v1/auth/login", json={"email": "asha@gmail.com", "password": password}
        )
        assert response.status_code in {401, 422}


async def test_somebody_who_made_the_account_with_this_address_before_is_shut_out(
    app: FastAPI, site: httpx.AsyncClient, google: StandIn, make_user: MakeUser
) -> None:
    await make_user("asha@gmail.com", RoleName.USER)
    async with http_client(app) as stranger:
        account = (await sign_in(stranger, "asha@gmail.com"))["user"]["id"]
        await enter(site, google)
        assert (await renew(site))["user"]["id"] == account
        assert (await stranger.get("/api/v1/auth/me")).status_code == 401
        again = {"email": "asha@gmail.com", "password": PASSWORD}
        assert (await stranger.post("/api/v1/auth/login", json=again)).status_code == 401


async def test_an_administrator_keeps_the_password(
    app: FastAPI, site: httpx.AsyncClient, google: StandIn, make_user: MakeUser
) -> None:
    await make_user("asha@gmail.com", RoleName.SUPER_ADMIN)
    async with http_client(app) as panel:
        await sign_in(panel, "asha@gmail.com")
        await enter(site, google)
        assert (await renew(site))["user"]["has_password"] is True
        assert (await panel.get("/api/v1/auth/me")).status_code == 200


async def test_google_does_not_vouch_for_a_mailbox_of_others(
    site: httpx.AsyncClient, google: StandIn, make_user: MakeUser
) -> None:
    """Such an address was checked once, and may belong to somebody else by now."""
    await make_user("user@example.com", RoleName.USER)
    google.claims = {"email": "user@example.com"}
    assert problem_of(await enter(site, google)) == "use_password"
    google.claims = {"email": "user@example.com", "hd": "example.com"}
    assert (await enter(site, google)).headers["location"] == f"{SITE}/account"


async def test_another_google_account_with_the_same_address_is_refused(
    site: httpx.AsyncClient, google: StandIn
) -> None:
    await enter(site, google)
    google.claims = {"sub": "109"}
    assert problem_of(await enter(site, google)) == "use_password"


@pytest.mark.parametrize(
    "claims",
    [
        {"iss": "https://accounts.example.com"},
        {"aud": "somebody-else.apps.googleusercontent.com"},
        {"exp": 1_000_000_000},
        {"exp": None},
        {"nonce": "of another sign-in"},
        {"sub": ""},
        {"sub": None},
        {"email": None},
    ],
)
async def test_what_is_not_about_this_sign_in_is_refused(
    site: httpx.AsyncClient, google: StandIn, sessions: SessionFactory, claims: dict[str, Any]
) -> None:
    google.claims = claims
    assert problem_of(await enter(site, google)) == "google_failed"
    async with sessions() as session:
        assert (await session.scalars(select(User))).all() == []


async def test_an_address_that_google_has_not_checked_is_refused(
    site: httpx.AsyncClient, google: StandIn
) -> None:
    for unchecked in (False, "false", None):
        google.claims = {"email_verified": unchecked}
        assert problem_of(await enter(site, google)) == "google_unverified"


async def test_only_the_browser_that_left_can_come_back(
    app: FastAPI, site: httpx.AsyncClient, google: StandIn
) -> None:
    await go_to_google(site, google)
    async with http_client(app) as other:
        assert problem_of(await come_back(other, google)) == "google_failed"
        await other.get(BEGIN)  # has a cookie of its own now
        assert problem_of(await come_back(other, google)) == "google_failed"
    assert problem_of(await come_back(site, google, state="guessed")) == "google_failed"
    assert google.forms == []


async def test_a_sign_in_works_once(site: httpx.AsyncClient, google: StandIn) -> None:
    await enter(site, google)
    assert problem_of(await come_back(site, google)) == "google_failed"


@pytest.mark.parametrize(
    "failure",
    [
        httpx.Response(401, json={"error": "invalid_client"}),
        httpx.Response(200, json={}),
        httpx.Response(200, json=[]),
        httpx.Response(200, json={"id_token": "nonsense"}),
        httpx.Response(502, text="<html>"),
        httpx.ConnectError("down"),
    ],
)
async def test_google_can_fail(
    site: httpx.AsyncClient, google: StandIn, failure: httpx.Response | Exception
) -> None:
    google.failure = failure
    await go_to_google(site, google, "/download")
    response = await come_back(site, google)
    assert problem_of(response) == "google_failed"
    assert response.headers["location"].endswith("next=%2Fdownload")


async def test_the_person_can_change_their_mind(site: httpx.AsyncClient, google: StandIn) -> None:
    await go_to_google(site, google)
    response = await site.get(CALLBACK, params={"error": "access_denied", "state": google.asked["state"]})
    assert problem_of(response) == "google_cancelled"


@pytest.mark.parametrize(
    "bad",
    ["https://evil.example", "//evil.example", "/\\evil.example", "/a\nb", "account", "", "/" + "a" * 600],
)
async def test_it_leads_only_to_pages_of_the_website(
    site: httpx.AsyncClient, google: StandIn, bad: str
) -> None:
    assert (await enter(site, google, bad)).headers["location"] == f"{SITE}/account"


async def test_closed_and_switched_off(
    app: FastAPI, site: httpx.AsyncClient, google: StandIn, sessions: SessionFactory
) -> None:
    async with sessions.begin() as session:
        session.add(SystemSetting(key="signup_enabled", value=False))
    assert problem_of(await enter(site, google)) == "signup_closed"
    async with sessions.begin() as session:
        await session.execute(update(SystemSetting).values(value=True))
    await enter(site, google)
    async with sessions.begin() as session:
        await session.execute(update(User).values(status=UserStatus.DISABLED))
    assert problem_of(await enter(site, google)) == "account_disabled"


async def test_without_keys_it_is_not_offered(site: httpx.AsyncClient) -> None:
    assert (await site.get("/api/v1/public/site")).json()["google_sign_in"] is False
    assert problem_of(await site.get(BEGIN)) == "google_off"


async def test_choosing_a_password_later(
    site: httpx.AsyncClient, google: StandIn, sessions: SessionFactory
) -> None:
    assert (await site.get("/api/v1/public/site")).json()["google_sign_in"] is True
    await enter(site, google)
    await renew(site)
    async with sessions.begin() as session:
        await session.execute(update(UserSession).values(created_at=UserSession.created_at - _HOUR))
    new = {"new_password": "a password of my own"}
    late = await site.post("/api/v1/auth/change-password", json=new)
    assert (late.status_code, late.json()["error"]["code"]) == (403, "sign_in_again")
    assert (await site.post("/api/v1/auth/delete-account", json={})).status_code == 403

    await enter(site, google)
    await renew(site)
    assert (await site.post("/api/v1/auth/change-password", json=new)).status_code == 204
    assert (await site.get("/api/v1/auth/me")).json()["has_password"] is True
    # From now on the password is asked for, as from everybody else.
    refused = await site.post("/api/v1/auth/delete-account", json={})
    assert (refused.status_code, refused.json()["error"]["code"]) == (400, "wrong_password")


async def test_leaving_without_a_password(
    site: httpx.AsyncClient, google: StandIn, sessions: SessionFactory
) -> None:
    await enter(site, google)
    left = (await renew(site))["user"]["id"]
    assert (await site.post("/api/v1/auth/delete-account", json={})).status_code == 204
    async with sessions() as session:
        gone = (await session.scalars(select(User))).one()
    assert (gone.status, gone.google_id, gone.password_hash) == (UserStatus.DELETED, None, None)
    # The same person can begin anew.
    await enter(site, google)
    assert (await renew(site))["user"]["id"] != left
