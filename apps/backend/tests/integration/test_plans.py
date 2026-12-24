"""Plans, orders, allowances, accounts that people make themselves, and downloads."""

import asyncio
import hashlib
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update

from app.db.session import SessionFactory
from app.models import AiModel, AllowanceUsage, AuditLog, Plan, Provider, Subscription, User, UserSession
from app.models.enums import AllowanceKind, Client, Product, RoleName, TaskType
from app.services import access
from app.speech.sessions import SpeechService
from tests.conftest import PASSWORD, MakeUser, http_client
from tests.integration.ai_support import ASK, BACKUP, PRIMARY, STREAM, Events, Platform, answer, failure
from tests.integration.test_images import IMAGE, picture
from tests.integration.test_meeting import Spoken, connected, token
from tests.unit.test_speech import sound

SITE = "/api/v1/public/site"
ACCOUNT = "/api/v1/account"
LEFT = "/api/v1/account/allowance"
REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
NEW = {"email": "New@example.com", "full_name": "New Person", "password": "a long enough password"}
PAID = {
    "product": "EXTENSION",
    "name": "Pro",
    "price": "199",
    "period_days": 30,
    "text_limit": 500,
    "image_limit": 100,
    "audio_minutes": 300,
    "is_public": True,
}


async def limit(sessions: SessionFactory, product: Product = Product.EXTENSION, **values: Any) -> None:
    """Change the free plan."""
    async with sessions.begin() as session:
        await session.execute(update(Plan).where(Plan.is_free, Plan.product == product).values(**values))


async def used(http: httpx.AsyncClient, kind: str = "TEXT") -> int:
    [found] = [one for one in (await http.get(LEFT)).json()["allowances"] if one["kind"] == kind]
    return int(found["used"])


async def user_id(http: httpx.AsyncClient) -> str:
    return str((await http.get("/api/v1/auth/me")).json()["id"])


# --- Making an account ---------------------------------------------------------------------------


async def test_somebody_makes_an_account(client: httpx.AsyncClient, sessions: SessionFactory) -> None:
    response = await client.post(REGISTER, json=NEW, headers={"X-QA-Client": "website"})
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["user"]["email"], body["user"]["role"]) == ("new@example.com", "USER")
    names = {cookie.split("=")[0] for cookie in response.headers.get_list("set-cookie")}
    assert names == {"qa_site_refresh", "qa_site_csrf"} and body["csrf_token"] is None
    bearer = {"Authorization": f"Bearer {body['access_token']}"}
    assert (await client.get("/api/v1/users", headers=bearer)).status_code == 403
    assert (await client.get(ACCOUNT, headers=bearer)).json()["access"][0]["source"] == "FREE"
    async with sessions() as session:
        [session_row] = (await session.scalars(select(UserSession))).all()
        assert session_row.client is Client.WEBSITE
        assert (await session.scalars(select(AuditLog.action))).all() == ["user.registered"]
    again = await client.post(REGISTER, json=NEW)
    assert (again.status_code, again.json()["error"]["code"]) == (409, "email_in_use")


async def test_the_role_cannot_be_chosen_and_the_password_must_be_long(client: httpx.AsyncClient) -> None:
    assert (await client.post(REGISTER, json=NEW | {"role": "ADMIN"})).status_code == 422
    assert (await client.post(REGISTER, json=NEW | {"password": "short"})).status_code == 422


async def test_an_administrator_can_close_registration(
    client: httpx.AsyncClient, admin: httpx.AsyncClient
) -> None:
    open_site = (await client.get(SITE)).json()
    assert (open_site["signup_enabled"], open_site["website_url"]) == (True, "http://localhost:5200")
    await admin.patch("/api/v1/settings", json={"signup_enabled": False})
    assert (await client.post(REGISTER, json=NEW)).json()["error"]["code"] == "signup_closed"
    assert (await client.get(SITE)).json()["signup_enabled"] is False


async def test_the_website_names_who_runs_it(client: httpx.AsyncClient, admin: httpx.AsyncClient) -> None:
    names = {
        "business_name": "Asha Rao Software",
        "business_address": "12 Lake Road\nChennai 600001",
        "support_email": "help@example.com",
        "support_phone": "+91 98765 43210",
        "complaints_person": "Asha Rao",
        "refund_days": 14,
    }
    empty = (await client.get(SITE)).json()
    assert {empty[name] for name in names.keys() - {"refund_days"}} == {""} and empty["refund_days"] == 7
    assert (empty["conversation_days"], empty["image_days"]) == (None, 7)
    changes = names | {"conversation_retention_days": 90, "business_name": "  Asha Rao Software "}
    changed = await admin.patch("/api/v1/settings", json=changes)
    assert changed.status_code == 200, changed.text
    site = (await client.get(SITE)).json()
    assert site.items() >= names.items() and site["conversation_days"] == 90
    for wrong in (
        {"support_phone": "call me"},
        {"support_phone": "+91<script>"},
        {"refund_days": 0},
        {"business_name": "x" * 121},
        {"business_address": "x" * 401},
    ):
        assert (await admin.patch("/api/v1/settings", json=wrong)).status_code == 422, wrong
    assert (await admin.patch("/api/v1/settings", json={"support_phone": ""})).status_code == 200


async def test_the_website_names_the_companies_that_receive_questions(
    client: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    async def named() -> list[str]:
        return list((await client.get(SITE)).json()["ai_providers"])

    assert await named() == ["Backup", "Primary"], "servers with an address of their own"
    async with sessions.begin() as session:
        for name in ("Key of Asha", "Second key of Asha"):
            provider = Provider(name=name, provider_type="gemini", is_enabled=True)
            session.add(provider)
            await session.flush()
            model = {"model_identifier": "gemini-x", "display_name": name, "is_enabled": True}
            session.add(AiModel(provider_id=provider.id, **model))
        await session.execute(update(Provider).where(Provider.name == "Primary").values(is_enabled=False))
    assert await named() == ["Backup", "Google Gemini"], "what an administrator calls a key is not told"
    async with sessions.begin() as session:
        await session.execute(update(AiModel).values(is_enabled=False))
    assert await named() == []


async def test_one_network_cannot_make_accounts_without_end(client: httpx.AsyncClient) -> None:
    for number in range(10):
        body = NEW | {"email": f"n{number}@example.com", "password": "short"}
        assert (await client.post(REGISTER, json=body)).status_code == 422  # does not count
    codes = []
    for _ in range(11):
        codes.append((await client.post(REGISTER, json=NEW)).status_code)
    assert codes == [201] + [409] * 9 + [429]


async def test_the_website_and_the_admin_panel_are_signed_in_side_by_side(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    await make_user("ana@example.com", RoleName.ADMIN)
    body = {"email": "ana@example.com", "password": PASSWORD}
    await client.post(LOGIN, json=body)
    await client.post(LOGIN, json=body, headers={"X-QA-Client": "website"})
    site = {"X-QA-Client": "website"}
    wrong = await client.post(
        "/api/v1/auth/refresh", headers=site | {"X-CSRF-Token": client.cookies["qa_csrf"]}
    )
    assert wrong.json()["error"]["code"] == "csrf_failed"
    right = {"X-CSRF-Token": client.cookies["qa_site_csrf"]}
    assert (await client.post("/api/v1/auth/refresh", headers=site | right)).status_code == 200
    right = {"X-CSRF-Token": client.cookies["qa_site_csrf"]}
    assert (await client.post("/api/v1/auth/logout", headers=site | right)).status_code == 204
    panel = {"X-CSRF-Token": client.cookies["qa_csrf"]}
    assert (await client.post("/api/v1/auth/refresh", headers=panel)).status_code == 200


# --- Using an allowance --------------------------------------------------------------------------


async def test_the_last_free_answer(
    user: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    await limit(sessions, text_limit=2)
    platform.on(PRIMARY, answer("Yes."))
    for _ in range(2):
        assert (await user.post(ASK, json={"message": "Hi"})).status_code == 200
    calls = platform.mock.calls.call_count
    refused = await user.post(ASK, json={"message": "Hi"})
    assert (refused.status_code, refused.json()["error"]["code"]) == (402, "allowance_used")
    assert "all 2 answers to text" in refused.json()["error"]["message"]
    assert platform.mock.calls.call_count == calls  # nobody paid for the refusal
    state = (await user.get(LEFT)).json()
    text = state["allowances"][0]
    assert (text["kind"], text["used"], text["limit"]) == ("TEXT", 2, 2) and text["runs_out_at"]
    assert (state["source"], state["product"]) == ("FREE", "EXTENSION")
    assert (await platform.last_usage()).product is Product.EXTENSION


async def test_two_requests_cannot_share_the_last_answer(
    user: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    await limit(sessions, text_limit=3)
    platform.on(PRIMARY, answer("Yes."))
    replies = await asyncio.gather(*(user.post(ASK, json={"message": "Hi"}) for _ in range(8)))
    assert sorted(reply.status_code for reply in replies) == [200] * 3 + [402] * 5
    assert await used(user) == 3


async def test_a_failed_answer_is_not_counted(user: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, failure(500))
    platform.on(BACKUP, failure(500))
    assert (await user.post(ASK, json={"message": "Hi"})).status_code == 503
    assert await used(user) == 0
    # The first words arrived, and then the connection broke.
    platform.on(PRIMARY, Events("Hel", httpx.ReadError("gone")).response())
    broken = await user.post(STREAM, json={"message": "Hi"})
    assert "event: error" in broken.text and await used(user) == 0
    platform.on(PRIMARY, Events("Hello").response())
    assert "event: done" in (await user.post(STREAM, json={"message": "Hi"})).text
    assert await used(user) == 1


async def test_pictures_have_their_own_allowance(
    user: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    await limit(sessions, image_limit=1, text_limit=0)
    await platform.edit_model(PRIMARY, supports_image_input=True)
    await platform.route(TaskType.IMAGE, PRIMARY)
    platform.on(PRIMARY, answer("A box."))
    body = {"images": [{"data": picture()}]}
    found = await user.post(IMAGE, json=body)
    assert found.status_code == 200, found.text
    # Answering again is another answer about the picture.
    address = f"/api/v1/conversations/{found.json()['conversation_id']}/regenerate"
    again = await user.post(address, json=body)
    assert again.status_code == 402 and "answers to pictures" in again.json()["error"]["message"]
    text = await user.post(ASK, json={"message": "Hi"})
    assert "has no answers to text" in text.json()["error"]["message"]


async def test_each_product_counts_for_itself(
    client: httpx.AsyncClient, make_user: MakeUser, platform: Platform, sessions: SessionFactory
) -> None:
    await limit(sessions, text_limit=1)
    await make_user("ana@example.com")
    platform.on(PRIMARY, answer("Yes."))
    bearers = {}
    for name in ("extension", "desktop"):
        body = {"email": "ana@example.com", "password": PASSWORD}
        signed = await client.post(LOGIN, json=body, headers={"X-QA-Client": name})
        bearers[name] = {"Authorization": f"Bearer {signed.json()['access_token']}"}

    async def ask(name: str) -> int:
        return (await client.post(ASK, json={"message": "Hi"}, headers=bearers[name])).status_code

    assert [await ask("extension"), await ask("extension")] == [200, 402]
    assert [await ask("desktop"), await ask("desktop")] == [200, 200]
    assert (await client.get(LEFT, headers=bearers["desktop"])).json()["product"] == "DESKTOP"


async def test_administrators_have_no_limits(
    admin: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    await limit(sessions, text_limit=0)
    platform.on(PRIMARY, answer("Yes."))
    assert (await admin.post(ASK, json={"message": "Hi"})).status_code == 200
    state = (await admin.get(LEFT)).json()
    assert state["source"] == "ADMINISTRATOR" and state["allowances"][0]["limit"] is None
    assert await used(admin) == 1  # counted all the same


async def test_a_new_period_starts_anew(sessions: SessionFactory, make_user: MakeUser) -> None:
    ana = await make_user("ana@example.com")
    await limit(sessions, text_limit=1, period_days=30)
    # Docker's clock, which wrote the date, can be a moment ahead of ours. That would be the end of a period.
    ana.created_at -= timedelta(hours=1)
    async with sessions() as session:
        now = await access.access_of(session, ana, Product.EXTENSION)
        await access.spend(sessions, now, AllowanceKind.TEXT)
        with pytest.raises(access.AllowanceUsedError):
            await access.check(session, ana, Product.EXTENSION, AllowanceKind.TEXT)
        # The same person a period later: the account is 30 days older.
        ana.created_at -= timedelta(days=30)
        later = await access.access_of(session, ana, Product.EXTENSION)
        assert later.left(AllowanceKind.TEXT) == 0  # the period began at the same moment
        ana.created_at += timedelta(days=5)
        assert (await access.access_of(session, ana, Product.EXTENSION)).left(AllowanceKind.TEXT) == 1


# --- What administrators control -----------------------------------------------------------------


async def test_an_administrator_gives_more_and_takes_it_back(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    await limit(sessions, text_limit=0, audio_minutes=15)
    platform.on(PRIMARY, answer("Yes."))
    grants = f"/api/v1/users/{await user_id(user)}/grants"
    more = {"product": "EXTENSION", "text_extra": 1, "audio_minutes_extra": 90, "days": 7, "note": "Sorry"}
    given = await admin.post(grants, json=more)
    assert given.status_code == 201, given.text
    [extension, desktop] = given.json()["access"]
    assert [one["limit"] for one in extension["allowances"]] == [1, 5, 105 * 60]
    assert [one["extra"] for one in extension["allowances"]] == [1, 0, 90 * 60]
    assert desktop["allowances"][0]["extra"] == 0
    assert (await user.post(ASK, json={"message": "Hi"})).status_code == 200
    assert (await user.post(ASK, json={"message": "Hi"})).status_code == 402

    free = await admin.post(grants, json={"product": "EXTENSION", "is_unlimited": True})
    assert free.json()["access"][0]["source"] == "GIVEN"
    assert (await user.post(ASK, json={"message": "Hi"})).status_code == 200
    [newest, _] = free.json()["grants"]
    back = await admin.delete(f"{grants}/{newest['id']}")
    assert back.json()["access"][0]["source"] == "FREE" and len(back.json()["grants"]) == 1
    assert (await user.post(ASK, json={"message": "Hi"})).status_code == 402

    assert (await admin.post(grants, json={"product": "EXTENSION"})).status_code == 422
    unknown = f"/api/v1/users/{uuid.uuid4()}/grants"
    assert (await admin.post(unknown, json=more)).status_code == 404
    async with sessions() as session:
        actions = (await session.scalars(select(AuditLog.action))).all()
        assert actions.count("access.given") == 2 and actions.count("access.ended") == 1


async def test_free_for_everybody(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    await limit(sessions, text_limit=0)
    platform.on(PRIMARY, answer("Yes."))
    await admin.patch("/api/v1/settings", json={"extension_free_for_all": True})
    assert (await user.post(ASK, json={"message": "Hi"})).status_code == 200
    assert (await user.get(LEFT)).json()["source"] == "FREE_FOR_ALL"
    [extension, desktop] = (await user.get(SITE)).json()["products"]
    assert (extension["free_for_all"], desktop["free_for_all"]) == (True, False)


async def test_prices_reach_the_website(admin: httpx.AsyncClient, client: httpx.AsyncClient) -> None:
    created = await admin.post("/api/v1/plans", json=PAID | {"is_public": False, "is_recommended": True})
    assert created.status_code == 201, created.text
    plan = created.json()

    async def offered() -> list[str]:
        [extension, _] = (await client.get(SITE)).json()["products"]
        return [f"{one['name']} {one['price']} {one['text_limit']}" for one in extension["plans"]]

    assert await offered() == ["Free 0.00 20"]  # a draft is not shown
    fields = {key: value for key, value in PAID.items() if key != "product"}
    changed = await admin.put(f"/api/v1/plans/{plan['id']}", json=fields | {"price": "249.50"})
    assert changed.status_code == 200, changed.text
    assert await offered() == ["Free 0.00 20", "Pro 249.50 500"]

    second = PAID | {"name": "Max", "price": "999", "text_limit": None, "is_recommended": True}
    await admin.post("/api/v1/plans", json=second)
    await admin.put(f"/api/v1/plans/{plan['id']}", json=fields | {"is_recommended": True})
    recommended = [one["name"] for one in (await admin.get("/api/v1/plans")).json() if one["is_recommended"]]
    assert recommended == ["Pro"]  # one at a time


async def test_the_free_plan_stays_free(admin: httpx.AsyncClient, user: httpx.AsyncClient) -> None:
    plans = (await admin.get("/api/v1/plans")).json()
    [free] = [one for one in plans if one["is_free"] and one["product"] == "EXTENSION"]
    address = f"/api/v1/plans/{free['id']}"
    fields = {"name": "Free", "is_public": True, "text_limit": 50, "image_limit": 5, "audio_minutes": 60}
    assert (await admin.put(address, json=fields | {"price": "5"})).status_code == 422
    assert (await admin.delete(address)).json()["error"]["code"] == "free_plan"
    assert (await admin.put(address, json=fields)).json()["period_days"] is None  # given once
    state = (await user.get(LEFT)).json()
    assert state["allowances"][0]["limit"] == 50 and state["renews_at"] is None
    await admin.put(address, json=fields | {"is_public": False})
    assert (await user.get(LEFT)).json()["source"] == "NONE"


@pytest.mark.parametrize("change", [{"price": "0"}, {"period_days": None}, {"text_limit": -1}, {"name": ""}])
async def test_impossible_plans(admin: httpx.AsyncClient, change: dict[str, Any]) -> None:
    assert (await admin.post("/api/v1/plans", json=PAID | change)).status_code == 422


# --- Buying --------------------------------------------------------------------------------------


async def test_from_order_to_plan(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    plan = (await admin.post("/api/v1/plans", json=PAID)).json()
    await admin.patch("/api/v1/settings", json={"payment_note": "Pay to shop@upi"})
    placed = await user.post(f"{ACCOUNT}/orders", json={"plan_id": plan["id"]})
    assert placed.status_code == 201, placed.text
    again = await user.post(f"{ACCOUNT}/orders", json={"plan_id": plan["id"]})
    assert again.json()["id"] == placed.json()["id"]  # a second click is the same order
    # A new price does not change what was ordered.
    fields = {key: value for key, value in PAID.items() if key != "product"}
    await admin.put(f"/api/v1/plans/{plan['id']}", json=fields | {"price": "500", "text_limit": 1})

    account = (await user.get(ACCOUNT)).json()
    assert account["payment_note"] == "Pay to shop@upi" and account["access"][0]["source"] == "FREE"
    [order] = (await admin.get("/api/v1/orders", params={"status": "PENDING"})).json()["items"]
    assert (order["user_email"], order["price"]) == ("user@example.com", "199.00")
    paid = await admin.post(f"/api/v1/orders/{order['id']}/confirm", json={"reference": "UPI 42"})
    assert paid.status_code == 204, paid.text
    twice = await admin.post(f"/api/v1/orders/{order['id']}/decline", json={})
    assert twice.json()["error"]["code"] == "order_settled"

    account = (await user.get(ACCOUNT)).json()
    extension = account["access"][0]
    assert (extension["source"], extension["plan_name"]) == ("PAID", "Pro")
    assert [one["limit"] for one in extension["allowances"]] == [500, 100, 300 * 60]
    assert (account["orders"][0]["status"], account["orders"][0]["reference"]) == ("PAID", "UPI 42")
    left = datetime.fromisoformat(extension["ends_at"]) - datetime.now(UTC)
    assert timedelta(days=29, hours=23) < left <= timedelta(days=30, minutes=1)
    assert account["access"][1]["source"] == "FREE"  # the other product was not bought
    assert (await admin.delete(f"/api/v1/plans/{plan['id']}")).json()["error"]["code"] == "plan_in_use"


async def test_buying_again_adds_time_and_another_plan_replaces(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    pro = (await admin.post("/api/v1/plans", json=PAID)).json()["id"]
    top = (await admin.post("/api/v1/plans", json=PAID | {"name": "Max", "text_limit": None})).json()["id"]
    address = f"/api/v1/users/{await user_id(user)}/subscriptions"
    await admin.post(address, json={"plan_id": pro})
    second = (await admin.post(address, json={"plan_id": pro, "days": 10})).json()
    [later, first] = second["subscriptions"]
    assert later["starts_at"] == first["ends_at"]
    replaced = (await admin.post(address, json={"plan_id": top})).json()
    assert replaced["access"][0]["plan_name"] == "Max"
    assert replaced["access"][0]["allowances"][0]["limit"] is None
    assert sum(one["ended_early_at"] is not None for one in replaced["subscriptions"]) == 2
    [running] = [one for one in replaced["subscriptions"] if one["ended_early_at"] is None]
    ended = (await admin.post(f"{address}/{running['id']}/end")).json()
    assert ended["access"][0]["source"] == "FREE"
    free = next(one for one in (await admin.get("/api/v1/plans")).json() if one["is_free"])["id"]
    assert (await admin.post(address, json={"plan_id": free})).status_code == 422


async def test_a_plan_ends_with_its_time(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    plan = (await admin.post("/api/v1/plans", json=PAID)).json()["id"]
    await admin.post(f"/api/v1/users/{await user_id(user)}/subscriptions", json={"plan_id": plan})
    async with sessions.begin() as session:
        month = timedelta(days=30)
        values = {"starts_at": Subscription.starts_at - month, "ends_at": Subscription.ends_at - month}
        await session.execute(update(Subscription).values(**values))
    assert (await user.get(LEFT)).json()["source"] == "FREE"


async def test_orders_belong_to_their_owner(
    app: FastAPI, admin: httpx.AsyncClient, user: httpx.AsyncClient, client: httpx.AsyncClient
) -> None:
    hidden = (await admin.post("/api/v1/plans", json=PAID | {"is_public": False})).json()["id"]
    refused = await user.post(f"{ACCOUNT}/orders", json={"plan_id": hidden})
    assert refused.json()["error"]["code"] == "not_for_sale"
    plan = (await admin.post("/api/v1/plans", json=PAID | {"name": "Open"})).json()["id"]
    order = (await user.post(f"{ACCOUNT}/orders", json={"plan_id": plan})).json()["id"]
    async with http_client(app) as other:
        signed = (await other.post(REGISTER, json=NEW)).json()
        other.headers["Authorization"] = f"Bearer {signed['access_token']}"
        assert (await other.delete(f"{ACCOUNT}/orders/{order}")).status_code == 404
        assert (await other.get(ACCOUNT)).json()["orders"] == []
    assert (await user.delete(f"{ACCOUNT}/orders/{order}")).status_code == 204
    late = await admin.post(f"/api/v1/orders/{order}/confirm", json={})
    assert late.json()["error"]["code"] == "order_settled"
    assert (await user.get(ACCOUNT)).json()["access"][0]["source"] == "FREE"


async def test_customers_with_their_pace(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    await limit(sessions, text_limit=10)
    platform.on(PRIMARY, answer("Yes."))
    for _ in range(5):
        await user.post(ASK, json={"message": "Hi"})
    page = (await admin.get("/api/v1/customers")).json()
    assert [one["email"] for one in page["items"]] == ["user@example.com", "admin@example.com"]
    first = page["items"][0]
    assert first["requests"] == 5 and float(first["cost"]) == 1.0 and first["last_asked_at"]
    text = first["access"][0]["allowances"][0]
    # Five in the first day, so the other five are gone a day later.
    runs_out = datetime.fromisoformat(text["runs_out_at"]) - datetime.now(UTC)
    assert timedelta(hours=23) < runs_out < timedelta(hours=25)
    assert first["access"][1]["allowances"][0]["runs_out_at"] is None
    found = (await admin.get("/api/v1/customers", params={"search": "admin@"})).json()
    assert found["total"] == 1


# --- Listening -----------------------------------------------------------------------------------


@pytest.fixture
def listening(app: FastAPI) -> Any:
    real = app.state.speech
    app.state.speech = SpeechService(Spoken("What is a deadlock"), 1)
    yield
    app.state.speech.stop()
    app.state.speech = real


async def test_listening_is_counted_in_seconds(
    app: FastAPI, user: httpx.AsyncClient, listening: None, sessions: SessionFactory
) -> None:
    async with connected(app) as socket:
        await socket.send({"token": token(user), "sources": ["MICROPHONE", "MEETING"]})
        await socket.next()
        for source in (b"\x00", b"\x01"):  # at the same time, so they count once
            for _ in range(3):
                await socket.send(source + sound(1, True))
        await socket.send({"command": "pause"})
        await socket.send(b"\x01" + sound(1, True))
        await socket.send({"command": "stop"})
        await socket.rest()
    assert await used(user, "AUDIO") == 3


async def test_listening_ends_when_the_minutes_are_used(
    app: FastAPI,
    user: httpx.AsyncClient,
    listening: None,
    sessions: SessionFactory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.api.v1.meeting.RECHECK_SECONDS", 0.05)
    await limit(sessions, audio_minutes=1)
    async with sessions() as session:
        person = (await session.scalars(select(User).where(User.email == "user@example.com"))).one()
        allowed = await access.access_of(session, person, Product.EXTENSION)
    await access.add_sound(sessions, allowed, 58)
    async with connected(app) as socket:
        await socket.send({"token": token(user), "sources": ["MEETING"]})
        await socket.next()
        for _ in range(3):
            await socket.send(b"\x00" + sound(1, True))
        events = await socket.rest()
    assert events[-1]["type"] == "problem" and events[-1]["code"] == "allowance_used"
    assert "all 1 minutes" in events[-1]["message"]
    async with connected(app) as socket:
        await socket.send({"token": token(user), "sources": ["MEETING"]})
        assert [event["code"] for event in await socket.rest()] == ["allowance_used"]
    async with sessions() as session:
        [row] = (await session.scalars(select(AllowanceUsage))).all()
        assert row.used == 61


# --- Downloads -----------------------------------------------------------------------------------


async def test_downloads_need_an_account(
    app: FastAPI,
    client: httpx.AsyncClient,
    user: httpx.AsyncClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(app.state.settings, "downloads_dir", tmp_path)
    names = {
        "0.9.0": ["Party_0.9.0_x64-setup.exe", "party-extension-chrome-0.9.0.zip"],
        "0.10.0": ["Party_0.10.0_x64-setup.exe", "party-server-0.10.0.zip", "RELEASE.txt"],
        "next": ["Party_next_x64-setup.exe"],
    }
    for version, files in names.items():
        (tmp_path / version).mkdir()
        for name in files:
            (tmp_path / version / name).write_bytes(f"{version} {name}".encode())
    [extension, desktop] = (await client.get(SITE)).json()["products"]
    [windows] = desktop["downloads"]
    assert windows["version"] == "0.10.0"  # not 0.9.0, although that sorts later as text
    assert [one["platform"] for one in extension["downloads"]] == ["CHROME"]
    assert (
        "server" not in (await client.get(SITE)).text and str(tmp_path) not in (await client.get(SITE)).text
    )

    assert (await client.get("/api/v1/downloads/WINDOWS")).status_code == 401
    got = await user.get("/api/v1/downloads/WINDOWS")
    assert got.status_code == 200 and got.content == b"0.10.0 Party_0.10.0_x64-setup.exe"
    assert hashlib.sha256(got.content).hexdigest() == windows["sha256"]
    assert len(got.content) == windows["size"] and windows["file_name"] in httpx.URL(
        "http://x/?" + got.headers["content-disposition"].split("''")[-1]
    ).query.decode().replace("%20", " ")
    assert (await user.get("/api/v1/downloads/EDGE")).status_code == 404
    for name in ("SERVER", "..%2F0.10.0%2Fparty-server-0.10.0.zip"):
        assert (await user.get(f"/api/v1/downloads/{name}")).status_code in {404, 422}
