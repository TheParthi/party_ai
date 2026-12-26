"""The extension and the Windows app sign in through the website."""

import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update

from app.db.session import SessionFactory
from app.models import BrowserSignIn, User
from app.models.enums import RoleName, UserStatus
from app.services import browser_sign_in
from tests.conftest import PASSWORD, MakeUser, http_client, sign_in

BEGIN = "/api/v1/auth/browser"
FINISH = "/api/v1/auth/browser/finish"
ME = "/api/v1/auth/me"


@pytest.fixture
async def site(app: FastAPI, make_user: MakeUser) -> AsyncIterator[httpx.AsyncClient]:
    """Somebody who is signed in to the website."""
    await make_user("user@example.com", RoleName.USER)
    async with http_client(app, headers={"X-QA-Client": "website"}) as http:
        body = {"email": "user@example.com", "password": PASSWORD}
        response = await http.post("/api/v1/auth/login", json=body)
        http.headers["Authorization"] = f"Bearer {response.json()['access_token']}"
        yield http


@pytest.fixture
async def program(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with http_client(app, headers={"X-QA-Client": "desktop"}) as http:
        yield http


async def begin(program: httpx.AsyncClient) -> tuple[dict[str, Any], str]:
    response = await program.post(BEGIN)
    assert response.status_code == 201, response.text
    begun: dict[str, Any] = response.json()
    return begun, f"{BEGIN}/{begun['url'].rpartition('/')[2]}"


async def finish(program: httpx.AsyncClient, begun: dict[str, Any]) -> httpx.Response:
    return await program.post(FINISH, json={"secret": begun["secret"]})


def code_of(response: httpx.Response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


async def test_the_program_gets_a_session_of_its_own(
    program: httpx.AsyncClient, site: httpx.AsyncClient
) -> None:
    begun, address = await begin(program)
    assert begun["url"].startswith("http://localhost:5200/connect/")
    assert begun["secret"] not in begun["url"]
    assert code_of(await finish(program, begun)) == (409, "not_confirmed")

    assert (await site.get(address)).json() == {"client": "desktop", "code": begun["code"]}
    assert (await site.post(f"{address}/agree")).status_code == 204
    entered = await finish(program, begun)
    assert entered.status_code == 200, entered.text
    assert entered.json()["user"]["email"] == "user@example.com"
    assert "qa_desktop_refresh" in program.cookies

    headers = {"X-CSRF-Token": entered.json()["csrf_token"]}
    assert (await program.post("/api/v1/auth/refresh", headers=headers)).status_code == 200
    program.headers["Authorization"] = f"Bearer {entered.json()['access_token']}"
    assert (await program.get("/api/v1/account/allowance")).json()["product"] == "DESKTOP"
    # Leaving the program does not sign out the website.
    await program.post("/api/v1/auth/logout")
    assert (await site.get(ME)).status_code == 200


async def test_it_works_once(program: httpx.AsyncClient, site: httpx.AsyncClient) -> None:
    begun, address = await begin(program)
    await site.post(f"{address}/agree")
    answers = await asyncio.gather(*(finish(program, begun) for _ in range(4)))
    assert sorted(answer.status_code for answer in answers) == [200, 410, 410, 410]
    assert (await site.get(address)).status_code == 404
    assert (await site.post(f"{address}/agree")).status_code == 404


async def test_nobody_else_can_pick_it_up(
    app: FastAPI, program: httpx.AsyncClient, site: httpx.AsyncClient
) -> None:
    begun, address = await begin(program)
    await site.post(f"{address}/agree")
    guess = await program.post(FINISH, json={"secret": address.rpartition("/")[2]})
    assert code_of(guess) == (410, "sign_in_over")
    async with http_client(app, headers={"X-QA-Client": "extension"}) as other:
        assert code_of(await finish(other, begun)) == (410, "sign_in_over")
    assert (await finish(program, begun)).status_code == 200


async def test_agreeing_needs_the_website(
    app: FastAPI, program: httpx.AsyncClient, site: httpx.AsyncClient
) -> None:
    begun, address = await begin(program)
    async with http_client(app) as stranger:
        assert (await stranger.post(f"{address}/agree")).status_code == 401
        assert (await stranger.delete(address)).status_code == 401
        await sign_in(stranger, "user@example.com")  # the admin panel
        assert (await stranger.post(f"{address}/agree")).status_code == 403
    assert code_of(await finish(program, begun)) == (409, "not_confirmed")


async def test_refusing_and_waiting_too_long(
    program: httpx.AsyncClient, site: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    begun, address = await begin(program)
    assert (await site.delete(address)).status_code == 204
    assert code_of(await finish(program, begun)) == (410, "sign_in_over")

    begun, address = await begin(program)
    await site.post(f"{address}/agree")
    async with sessions.begin() as session:
        await session.execute(
            update(BrowserSignIn).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
    assert code_of(await finish(program, begun)) == (410, "sign_in_over")
    async with sessions() as session:
        await browser_sign_in.remove_old(session)
        assert (await session.scalars(select(BrowserSignIn))).all() == []


async def test_an_account_that_was_switched_off_meanwhile(
    program: httpx.AsyncClient, site: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    begun, address = await begin(program)
    await site.post(f"{address}/agree")
    async with sessions.begin() as session:
        await session.execute(update(User).values(status=UserStatus.DISABLED))
    assert code_of(await finish(program, begun)) == (410, "sign_in_over")


async def test_only_programs_begin_and_not_without_end(app: FastAPI, program: httpx.AsyncClient) -> None:
    async with http_client(app, headers={"X-QA-Client": "website"}) as http:
        assert code_of(await http.post(BEGIN)) == (400, "wrong_client")
    for _ in range(30):
        await begin(program)
    assert (await program.post(BEGIN)).status_code == 429


async def test_the_secret_is_not_stored(program: httpx.AsyncClient, sessions: SessionFactory) -> None:
    begun, _ = await begin(program)
    async with sessions() as session:
        [stored] = (await session.scalars(select(BrowserSignIn))).all()
    assert begun["secret"].encode() not in stored.secret_hash
    assert len(stored.secret_hash) == 32
