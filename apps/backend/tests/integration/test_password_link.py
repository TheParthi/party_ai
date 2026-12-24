"""Somebody forgot their password and gets a link to a new one by email."""

import base64
import re
import socket
import uuid
from collections.abc import AsyncIterator, Iterator

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import select, update

from app.core import security
from app.core.config import Settings
from app.db.session import SessionFactory
from app.models import AuditLog, User
from app.models.enums import UserStatus
from app.services.mail import Mail
from tests.conftest import PASSWORD, MakeUser, http_client, make_settings, sign_in
from tests.integration import mail_support
from tests.integration.mail_support import MailServer, mail_server

FORGOT = "/api/v1/auth/forgot-password"
RESET = "/api/v1/auth/reset-password"
LOGIN = "/api/v1/auth/login"
STATUS = "/api/v1/mail/status"
ANA = "ana@example.com"
NEW = "another long password"


def with_mail(port: int, **changes: object) -> Mail:
    values: dict[str, object] = {
        "mail_host": "127.0.0.1",
        "mail_port": port,
        "mail_user": mail_support.USER,
        "mail_password": SecretStr(mail_support.PASSWORD),
        "mail_from": mail_support.USER,
    }
    return Mail(make_settings(**{**values, **changes}))  # type: ignore[arg-type]


@pytest.fixture
async def post(app: FastAPI) -> AsyncIterator[MailServer]:
    without = app.state.mail
    with mail_server() as server:
        app.state.mail = with_mail(server.port)
        yield server
    app.state.mail = without


def link(server: MailServer) -> str:
    """The token in the newest email."""
    found = re.search(
        r"^http://localhost:5200/new-password#(\S+)$", server.received[-1][1].get_content(), re.M
    )
    assert found, server.received[-1][1].get_content()
    return found[1]


async def ask(http: httpx.AsyncClient, email: str = ANA) -> httpx.Response:
    return await http.post(FORGOT, json={"email": email})


async def choose(http: httpx.AsyncClient, token: str, password: str = NEW) -> httpx.Response:
    return await http.post(RESET, json={"token": token, "new_password": password})


async def test_a_link_leads_to_a_new_password(
    app: FastAPI, client: httpx.AsyncClient, make_user: MakeUser, post: MailServer, sessions: SessionFactory
) -> None:
    await make_user(ANA)
    assert (await client.get("/api/v1/public/site")).json()["password_links"] is True
    async with http_client(app) as elsewhere:
        await sign_in(elsewhere, ANA)
        for _ in range(5):
            await client.post(LOGIN, json={"email": ANA, "password": "guessed wrong"})
        assert (await client.post(LOGIN, json={"email": ANA, "password": PASSWORD})).status_code == 429

        assert (await ask(client, "Ana@Example.com")).status_code == 204
        [(to, letter)] = post.received
        assert (to, letter["To"], letter["From"]) == (ANA, ANA, f"Party <{mail_support.USER}>")
        assert letter["Subject"] == "Choose a new password for Party"
        assert "within 30 minutes" in letter.get_content()
        assert "Ana" not in letter.get_content(), "a name is entered by anybody, for any address"

        assert (await choose(client, link(post), "short")).status_code == 422
        done = await choose(client, link(post))
        assert done.status_code == 204, done.text
        assert (await elsewhere.get("/api/v1/auth/me")).status_code == 401
    assert (await client.post(LOGIN, json={"email": ANA, "password": PASSWORD})).status_code == 401
    await sign_in(client, ANA, NEW)  # at once, although the wrong passwords had locked the account
    again = await choose(client, link(post))
    assert (again.status_code, again.json()["error"]["code"]) == (400, "link_not_valid")
    async with sessions() as session:
        actions = (await session.scalars(select(AuditLog.action).order_by(AuditLog.created_at))).all()
        assert [one for one in actions if "password" in one] == ["auth.password_link", "auth.password_reset"]
        stored = str((await session.scalars(select(AuditLog.details))).all())
        assert link(post) not in stored


async def test_the_answer_does_not_tell_who_has_an_account(
    client: httpx.AsyncClient, make_user: MakeUser, post: MailServer, sessions: SessionFactory
) -> None:
    closed = await make_user("closed@example.com")
    async with sessions.begin() as session:
        await session.execute(update(User).where(User.id == closed.id).values(status=UserStatus.DISABLED))
    await make_user(ANA)
    answers = [await ask(client, email) for email in ("nobody@example.com", "closed@example.com", ANA)]
    assert {(one.status_code, one.content) for one in answers} == {(204, b"")}
    assert [to for to, _ in post.received] == [ANA]


async def test_only_the_newest_state_of_the_account_counts(
    client: httpx.AsyncClient, make_user: MakeUser, post: MailServer, sessions: SessionFactory
) -> None:
    person = await make_user(ANA)
    await ask(client)
    await ask(client)
    first, second = (re.search(r"#(\S+)", letter.get_content()) for _, letter in post.received)
    assert first and second
    assert (await choose(client, first[1])).status_code == 204
    assert (await choose(client, second[1])).status_code == 400, "the password it was made for is gone"
    await ask(client)
    async with sessions.begin() as session:
        await session.execute(update(User).where(User.id == person.id).values(status=UserStatus.DISABLED))
    assert (await choose(client, link(post))).status_code == 400


def changed(token: str) -> Iterator[str]:
    """The same link with one of its bytes turned over: the account, the time, or the proof."""
    raw = base64.urlsafe_b64decode(token + "=" * (-len(token) % 4))
    for place in range(len(raw)):
        yield base64.urlsafe_b64encode(raw[:place] + bytes([raw[place] ^ 1]) + raw[place + 1 :]).decode()


async def test_other_and_old_tokens_are_no_links(
    app: FastAPI, client: httpx.AsyncClient, make_user: MakeUser, post: MailServer
) -> None:
    person = await make_user(ANA)
    settings: Settings = app.state.settings
    signed_in = (await sign_in(client, ANA))["access_token"]
    await ask(client)
    good = link(post)
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(security, "RESET_MINUTES", -1)
        late = security.create_reset_token(settings, person.id, person.password_hash)
    foreign = security.create_reset_token(
        make_settings(jwt_secret=SecretStr("somebody-else" * 4)), person.id, person.password_hash
    )
    other = security.create_reset_token(settings, uuid.uuid4(), person.password_hash)
    for bad in (signed_in, late, foreign, other, "x", "", f"{good}A", good[:-4], *changed(good)):
        refused = await choose(client, bad)
        expected = (400, "link_not_valid") if bad else (422, "invalid_input")
        assert (refused.status_code, refused.json()["error"]["code"]) == expected, bad
    # And the other way round: a link signs nobody in.
    headers = {"Authorization": f"Bearer {good}"}
    assert (await client.get("/api/v1/auth/me", headers=headers)).status_code == 401
    assert (await choose(client, good)).status_code == 204


async def test_nobody_is_flooded_with_emails(
    app: FastAPI, client: httpx.AsyncClient, make_user: MakeUser, post: MailServer
) -> None:
    await make_user(ANA)
    assert [(await ask(client)).status_code for _ in range(4)] == [204, 204, 204, 429]
    async with http_client(app, ip="10.0.0.9") as elsewhere:
        assert (await ask(elsewhere)).status_code == 429, "whoever asks"
        codes = [(await ask(elsewhere, f"n{one}@example.com")).status_code for one in range(10)]
        assert codes == [204] * 9 + [429]
    assert len(post.received) == 3


async def test_without_a_mail_server_nothing_is_promised(
    client: httpx.AsyncClient, admin: httpx.AsyncClient, make_user: MakeUser
) -> None:
    await make_user(ANA)
    assert (await client.get("/api/v1/public/site")).json()["password_links"] is False
    refused = await ask(client)
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "no_mail")
    assert (await admin.get(STATUS)).json() == {"is_set_up": False, "sender": "", "problem": None}


async def test_administrators_see_whether_the_mail_server_takes_the_password(
    app: FastAPI, admin: httpx.AsyncClient, user: httpx.AsyncClient, post: MailServer
) -> None:
    assert (await user.get(STATUS)).status_code == 403
    works = {"is_set_up": True, "sender": mail_support.USER, "problem": None}
    assert (await admin.get(STATUS)).json() == works
    app.state.mail = with_mail(post.port, mail_password=SecretStr("wrong"))
    assert (await admin.get(STATUS)).json()["problem"] == "REFUSED"
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        app.state.mail = with_mail(free.getsockname()[1])
        assert (await admin.get(STATUS)).json()["problem"] == "NOT_REACHED"
        assert (await ask(user, "user@example.com")).status_code == 204, "the reason is not for everybody"
    assert post.received == []


async def test_a_password_never_travels_without_encryption(post: MailServer) -> None:
    """Only a server on this computer is spoken to in the clear. This one has another name, and no TLS."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr("app.services.mail.THIS_COMPUTER", set())
        mail = with_mail(post.port)
        assert (await mail.status()).problem == "NOT_REACHED"
        assert await mail.send(ANA, "x", "x") is False
    assert post.received == []
