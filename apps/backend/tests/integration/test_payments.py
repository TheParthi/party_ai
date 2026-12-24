"""Paying on the website, from the payment window to the plan, with a stand-in for Razorpay."""

import asyncio
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import select

from app.db.session import SessionFactory
from app.main import create_app
from app.models import AuditLog, PlanOrder, Subscription
from app.services import payments as service
from app.services.payments import WATCHED, Payments
from tests.conftest import http_client, make_settings
from tests.integration.payment_support import KEY_ID, SECRET, Razorpay, refused, serve
from tests.integration.test_plans import ACCOUNT, NEW, PAID, REGISTER, SITE

ORDERS = f"{ACCOUNT}/orders"
STATUS = "/api/v1/payments/status"


@pytest.fixture(scope="module")
def stand_in() -> Any:
    razorpay = Razorpay()
    with serve(razorpay) as address:
        yield razorpay, address


@pytest.fixture
def razorpay(stand_in: Any) -> Razorpay:
    found: Razorpay = stand_in[0]
    found.__init__()  # type: ignore[misc]  # empty again
    return found


@pytest.fixture
async def shop(app: FastAPI, stand_in: Any, razorpay: Razorpay) -> AsyncIterator[FastAPI]:
    """The same database, in an application that has the keys."""
    keys = {"razorpay_key_id": KEY_ID, "razorpay_key_secret": SecretStr(SECRET)}
    application = create_app(make_settings(**keys, razorpay_api_url=stand_in[1]))
    yield application
    await application.state.http.aclose()
    await application.state.engine.dispose()


@pytest.fixture
async def buyer(shop: FastAPI, user: httpx.AsyncClient) -> AsyncIterator[httpx.AsyncClient]:
    async with http_client(shop) as http:
        http.headers["Authorization"] = user.headers["Authorization"]
        yield http


@pytest.fixture
async def owner(shop: FastAPI, admin: httpx.AsyncClient) -> AsyncIterator[httpx.AsyncClient]:
    async with http_client(shop) as http:
        http.headers["Authorization"] = admin.headers["Authorization"]
        yield http


@pytest.fixture
async def order(owner: httpx.AsyncClient, buyer: httpx.AsyncClient) -> str:
    plan = (await owner.post("/api/v1/plans", json=PAID)).json()["id"]
    return str((await buyer.post(ORDERS, json={"plan_id": plan})).json()["id"])


def payments_of(shop: FastAPI) -> Payments:
    found: Payments = shop.state.payments
    return found


async def start(buyer: httpx.AsyncClient, order: str) -> dict[str, Any]:
    started = await buyer.post(f"{ORDERS}/{order}/payment")
    assert started.status_code == 200, started.text
    found: dict[str, Any] = started.json()
    return found


async def state(buyer: httpx.AsyncClient) -> tuple[str, str]:
    """Of the newest order, and why the person may use the extension."""
    account = (await buyer.get(ACCOUNT)).json()
    return account["orders"][0]["status"], account["access"][0]["source"]


async def plans_running(sessions: SessionFactory) -> int:
    async with sessions() as session:
        return len((await session.scalars(select(Subscription.id))).all())


# --- Paying --------------------------------------------------------------------------------------


async def test_paying_starts_the_plan(
    owner: httpx.AsyncClient,
    buyer: httpx.AsyncClient,
    order: str,
    razorpay: Razorpay,
    sessions: SessionFactory,
) -> None:
    assert (await buyer.get(SITE)).json()["online_payment"] == "TEST"
    window = await start(buyer, order)
    [at_razorpay] = razorpay.orders.values()
    assert window == {"order_id": at_razorpay["id"], "amount": 19_900, "currency": "INR", "key_id": KEY_ID}
    assert (at_razorpay["amount"], at_razorpay["currency"]) == (19_900, "INR")
    assert 0 < len(at_razorpay["receipt"]) <= 40
    assert (
        await start(buyer, order) == window and len(razorpay.orders) == 1
    )  # a second try is the same payment
    assert await state(buyer) == ("PENDING", "FREE")

    payment = razorpay.pay(window["order_id"])
    confirmed = await buyer.post(f"{ORDERS}/{order}/payment/verify", json=razorpay.report(payment))
    assert confirmed.status_code == 200, confirmed.text
    assert (confirmed.json()["status"], confirmed.json()["razorpay_payment_id"]) == ("PAID", payment["id"])
    assert await state(buyer) == ("PAID", "PAID")

    again = await buyer.post(f"{ORDERS}/{order}/payment/verify", json=razorpay.report(payment))
    assert again.status_code == 200 and await plans_running(sessions) == 1  # said twice, started once
    late = await buyer.post(f"{ORDERS}/{order}/payment")
    assert (late.status_code, late.json()["error"]["code"]) == (409, "order_settled")

    [listed] = (await owner.get("/api/v1/orders")).json()["items"]
    assert (listed["status"], listed["razorpay_payment_id"]) == ("PAID", payment["id"])
    async with sessions() as session:
        entry = await session.scalar(select(AuditLog).where(AuditLog.action == "order.settled"))
        assert entry and entry.actor_id is None and entry.details
        assert (entry.details["status"], entry.details["payment"]) == ("PAID", payment["id"])
        saved = await session.scalar(select(PlanOrder))
        assert saved and saved.settled_by is None


@pytest.mark.parametrize(
    "change",
    [
        {"razorpay_signature": "0" * 64},
        {"razorpay_signature": "é" * 64},
        {"razorpay_payment_id": "pay_00000000009999"},
        {"razorpay_order_id": "order_00000000009999"},
        {"razorpay_signature": ""},
        {"razorpay_payment_id": ""},
        {"razorpay_order_id": ""},
    ],
    ids=lambda change: "-".join(
        f"{key.removeprefix('razorpay_')}:{value[:5]}" for key, value in change.items()
    ),
)
async def test_a_made_up_report_changes_nothing(
    buyer: httpx.AsyncClient,
    order: str,
    razorpay: Razorpay,
    sessions: SessionFactory,
    change: dict[str, str],
) -> None:
    window = await start(buyer, order)
    report = razorpay.report(razorpay.pay(window["order_id"], status="failed")) | change
    calls = len(razorpay.calls)
    answer = await buyer.post(f"{ORDERS}/{order}/payment/verify", json=report)
    assert answer.status_code == 400, answer.text
    assert answer.json()["error"]["code"] in {"payment_not_valid", "payment_incomplete"}
    assert len(razorpay.calls) == calls
    assert await state(buyer) == ("PENDING", "FREE") and await plans_running(sessions) == 0


async def test_nothing_at_all_is_not_a_report(buyer: httpx.AsyncClient, order: str) -> None:
    empty = await buyer.post(f"{ORDERS}/{order}/payment/verify", json={})
    assert (empty.status_code, empty.json()["error"]["code"]) == (400, "payment_incomplete")


async def test_a_signature_without_money_is_not_enough(
    buyer: httpx.AsyncClient, order: str, razorpay: Razorpay, sessions: SessionFactory
) -> None:
    payment = razorpay.pay((await start(buyer, order))["order_id"], status="failed")
    answer = await buyer.post(f"{ORDERS}/{order}/payment/verify", json=razorpay.report(payment))
    assert (answer.status_code, answer.json()["status"]) == (200, "PENDING")
    assert await plans_running(sessions) == 0


async def test_the_report_of_another_order_does_not_count(
    owner: httpx.AsyncClient,
    buyer: httpx.AsyncClient,
    order: str,
    razorpay: Razorpay,
    sessions: SessionFactory,
) -> None:
    """Paying the cheap plan must not start the expensive one."""
    top = (await owner.post("/api/v1/plans", json=PAID | {"name": "Max", "price": "999"})).json()["id"]
    dear = (await buyer.post(ORDERS, json={"plan_id": top})).json()["id"]
    await start(buyer, dear)
    cheap = razorpay.pay((await start(buyer, order))["order_id"])
    answer = await buyer.post(f"{ORDERS}/{dear}/payment/verify", json=razorpay.report(cheap))
    assert answer.json()["error"]["code"] == "payment_not_valid"
    assert await plans_running(sessions) == 0


async def test_the_browser_cannot_name_a_price(
    owner: httpx.AsyncClient, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    asked = await buyer.post(f"{ORDERS}/{order}/payment", json={"amount": 100, "price": 1})
    assert asked.json()["amount"] == 19_900
    plan = (await owner.get("/api/v1/plans")).json()
    [pro] = [one for one in plan if one["name"] == "Pro"]
    fields = {key: value for key, value in PAID.items() if key != "product"}
    await owner.put(f"/api/v1/plans/{pro['id']}", json=fields | {"price": "500"})
    assert (await start(buyer, order))["amount"] == 19_900  # ordered at the old price

    # Whoever orders the plan again has seen the new price, so that one counts.
    second = (await buyer.post(ORDERS, json={"plan_id": pro["id"]})).json()
    assert second["id"] != order and second["price"] == "500.00"
    assert (await start(buyer, second["id"]))["amount"] == 50_000
    listed = (await buyer.get(ACCOUNT)).json()["orders"]
    assert [one["status"] for one in listed] == ["PENDING", "CANCELLED"]


async def test_two_clicks_are_one_payment(buyer: httpx.AsyncClient, order: str, razorpay: Razorpay) -> None:
    windows = await asyncio.gather(*(start(buyer, order) for _ in range(5)))
    assert len({window["order_id"] for window in windows}) == 1
    assert (await start(buyer, order)) == windows[0]


# --- The browser never comes back ------------------------------------------------------------------


async def test_whoever_closes_the_browser_gets_the_plan(
    shop: FastAPI, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay, sessions: SessionFactory
) -> None:
    window = await start(buyer, order)
    await payments_of(shop).look_at_open(WATCHED)
    assert await state(buyer) == ("PENDING", "FREE")
    razorpay.pay(window["order_id"])
    await payments_of(shop).look_at_open(WATCHED)
    assert await state(buyer) == ("PAID", "PAID")
    calls = len(razorpay.calls)
    await payments_of(shop).look_at_open(WATCHED)
    assert len(razorpay.calls) == calls and await plans_running(sessions) == 1  # nothing is open any more


async def test_payments_from_long_ago_are_left_alone(
    shop: FastAPI, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    await start(buyer, order)
    calls = len(razorpay.calls)
    await payments_of(shop).look_at_open(timedelta(0))
    assert len(razorpay.calls) == calls


async def test_the_watch_goes_on_after_an_error(
    shop: FastAPI, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "WATCH_SECONDS", 0.01)
    razorpay.pay((await start(buyer, order))["order_id"])
    razorpay.failure = (500, {"error": {"code": "SERVER_ERROR", "description": "Down"}})
    watching = asyncio.create_task(payments_of(shop).watch())
    try:
        async with asyncio.timeout(10):
            calls = len(razorpay.calls)
            while len(razorpay.calls) < calls + 2:  # noqa: ASYNC110
                await asyncio.sleep(0.01)
            assert await state(buyer) == ("PENDING", "FREE")
            razorpay.failure = None
            while await state(buyer) != ("PAID", "PAID"):  # noqa: ASYNC110
                await asyncio.sleep(0.01)
    finally:
        watching.cancel()


async def test_the_account_page_asks_again(buyer: httpx.AsyncClient, order: str, razorpay: Razorpay) -> None:
    untouched = await buyer.post(f"{ORDERS}/{order}/payment/check")
    assert untouched.json()["status"] == "PENDING" and razorpay.calls == []  # no payment was started
    razorpay.pay((await start(buyer, order))["order_id"])
    found = await buyer.post(f"{ORDERS}/{order}/payment/check")
    assert found.json()["status"] == "PAID" and await state(buyer) == ("PAID", "PAID")


async def test_paying_again_after_an_unreported_payment(
    buyer: httpx.AsyncClient, order: str, razorpay: Razorpay, sessions: SessionFactory
) -> None:
    razorpay.pay((await start(buyer, order))["order_id"])
    again = await buyer.post(f"{ORDERS}/{order}/payment")
    assert (again.status_code, again.json()["error"]["code"]) == (409, "order_settled")
    assert await state(buyer) == ("PAID", "PAID") and len(razorpay.orders) == 1


async def test_paid_is_paid_even_after_taking_the_order_back(
    shop: FastAPI, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    window = await start(buyer, order)
    assert (await buyer.delete(f"{ORDERS}/{order}")).status_code == 204
    assert await state(buyer) == ("CANCELLED", "FREE")
    razorpay.pay(window["order_id"])
    await payments_of(shop).look_at_open(WATCHED)
    assert await state(buyer) == ("PAID", "PAID")


async def test_confirmed_by_hand_and_paid_as_well(
    shop: FastAPI,
    owner: httpx.AsyncClient,
    buyer: httpx.AsyncClient,
    order: str,
    razorpay: Razorpay,
    sessions: SessionFactory,
) -> None:
    window = await start(buyer, order)
    await owner.post(f"/api/v1/orders/{order}/confirm", json={"reference": "UPI 42"})
    payment = razorpay.pay(window["order_id"])
    await payments_of(shop).look_at_open(WATCHED)
    [listed] = (await owner.get("/api/v1/orders")).json()["items"]
    assert (listed["reference"], listed["razorpay_payment_id"]) == (
        "UPI 42",
        payment["id"],
    )  # seen, to give back
    assert await plans_running(sessions) == 1


# --- What can happen at Razorpay -------------------------------------------------------------------


async def test_a_payment_that_is_only_held_is_taken(
    buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    payment = razorpay.pay((await start(buyer, order))["order_id"], status="authorized")
    confirmed = await buyer.post(f"{ORDERS}/{order}/payment/verify", json=razorpay.report(payment))
    assert confirmed.json()["status"] == "PAID" and payment["status"] == "captured"


async def test_a_held_payment_is_not_taken_for_an_order_that_was_taken_back(
    shop: FastAPI, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    payment = razorpay.pay((await start(buyer, order))["order_id"], status="authorized")
    await buyer.delete(f"{ORDERS}/{order}")
    await payments_of(shop).look_at_open(WATCHED)
    assert await state(buyer) == ("CANCELLED", "FREE") and payment["status"] == "authorized"


async def test_money_that_was_given_back_starts_nothing(
    buyer: httpx.AsyncClient, order: str, razorpay: Razorpay, sessions: SessionFactory
) -> None:
    first = await start(buyer, order)
    razorpay.pay(first["order_id"], status="refunded", refund_status="full")
    assert (await buyer.post(f"{ORDERS}/{order}/payment/check")).json()["status"] == "PENDING"
    second = await start(buyer, order)  # Razorpay takes one payment for each order, so this needs another
    assert second["order_id"] != first["order_id"] and await plans_running(sessions) == 0


async def test_an_order_from_other_keys_is_made_anew(
    buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    """For example after the change from the test keys to the live ones."""
    first = await start(buyer, order)
    razorpay.orders.clear()
    second = await start(buyer, order)
    assert second["order_id"] != first["order_id"]
    old = razorpay.report({"order_id": first["order_id"], "id": "pay_00000000000099"})
    refusal = await buyer.post(f"{ORDERS}/{order}/payment/verify", json=old)
    assert refusal.json()["error"]["code"] == "payment_not_valid"


async def test_when_razorpay_fails(
    owner: httpx.AsyncClient, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay, caplog: Any
) -> None:
    assert (await owner.get(STATUS)).json() == {"mode": "TEST", "problem": None}
    razorpay.failure = (500, {"error": {"code": "SERVER_ERROR", "description": "We are facing some trouble"}})
    failed = await buyer.post(f"{ORDERS}/{order}/payment")
    assert (failed.status_code, failed.json()["error"]["code"]) == (500, "payment_unavailable")
    assert "trouble" not in failed.text and (await owner.get(STATUS)).json()["problem"] == "NOT_REACHED"
    # Refused keys are a mistake of the shop. 401 would tell the browser that the customer is signed out.
    razorpay.failure = refused("Authentication failed", 401)
    failed = await buyer.post(f"{ORDERS}/{order}/payment")
    assert (failed.status_code, failed.json()["error"]["code"]) == (500, "payment_unavailable")
    assert (await owner.get(STATUS)).json()["problem"] == "KEYS_REFUSED"
    assert await state(buyer) == ("PENDING", "FREE")
    assert SECRET not in caplog.text
    razorpay.failure = None
    assert (await start(buyer, order))["amount"] == 19_900


async def test_razorpay_cannot_be_reached_after_paying(
    buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    report = razorpay.report(razorpay.pay((await start(buyer, order))["order_id"]))
    razorpay.failure = (502, {"error": {"code": "GATEWAY_ERROR", "description": ""}})
    unknown = await buyer.post(f"{ORDERS}/{order}/payment/verify", json=report)
    assert unknown.json()["error"]["code"] == "payment_unavailable"
    razorpay.failure = None
    assert (await buyer.post(f"{ORDERS}/{order}/payment/check")).json()["status"] == "PAID"


async def test_nobody_is_listening(
    app: FastAPI, admin: httpx.AsyncClient, user: httpx.AsyncClient, order: str
) -> None:
    keys = {"razorpay_key_id": KEY_ID, "razorpay_key_secret": SecretStr(SECRET)}
    alone = create_app(make_settings(**keys, razorpay_api_url="http://127.0.0.1:1"))
    try:
        async with http_client(alone) as http:
            http.headers["Authorization"] = user.headers["Authorization"]
            failed = await http.post(f"{ORDERS}/{order}/payment")
            assert (failed.status_code, failed.json()["error"]["code"]) == (500, "payment_unavailable")
    finally:
        await alone.state.http.aclose()
        await alone.state.engine.dispose()


async def test_less_than_a_rupee(
    owner: httpx.AsyncClient, buyer: httpx.AsyncClient, razorpay: Razorpay
) -> None:
    plan = (await owner.post("/api/v1/plans", json=PAID | {"price": "0.99"})).json()["id"]
    order = (await buyer.post(ORDERS, json={"plan_id": plan})).json()["id"]
    small = await buyer.post(f"{ORDERS}/{order}/payment")
    assert (small.status_code, small.json()["error"]["code"]) == (400, "amount_too_small")
    assert razorpay.calls == []


# --- Who may what ----------------------------------------------------------------------------------


async def test_only_the_owner_of_an_order_can_pay_it(
    shop: FastAPI, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    report = razorpay.report(razorpay.pay((await start(buyer, order))["order_id"]))
    calls = [("payment", {}), ("payment/verify", report), ("payment/check", {})]
    async with http_client(shop) as other:
        for path, body in calls:
            assert (await other.post(f"{ORDERS}/{order}/{path}", json=body)).status_code == 401
        signed = (await other.post(REGISTER, json=NEW)).json()
        other.headers["Authorization"] = f"Bearer {signed['access_token']}"
        for path, body in calls:
            assert (await other.post(f"{ORDERS}/{order}/{path}", json=body)).status_code == 404
        assert (await other.get(STATUS)).status_code == 403
    assert await state(buyer) == ("PENDING", "FREE")


async def test_an_administrator_switches_it_off(
    owner: httpx.AsyncClient, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    window = await start(buyer, order)
    await owner.patch("/api/v1/settings", json={"online_payment_enabled": False})
    assert (await buyer.get(SITE)).json()["online_payment"] == "OFF"
    assert (await owner.get(STATUS)).json()["mode"] == "TEST"  # what the keys are for
    refusal = await buyer.post(f"{ORDERS}/{order}/payment")
    assert (refusal.status_code, refusal.json()["error"]["code"]) == (409, "no_online_payment")
    # Whoever was in the payment window at that moment still gets what they paid for.
    report = razorpay.report(razorpay.pay(window["order_id"]))
    confirmed = await buyer.post(f"{ORDERS}/{order}/payment/verify", json=report)
    assert confirmed.json()["status"] == "PAID"


async def test_without_keys_people_pay_the_administrator(
    app: FastAPI, admin: httpx.AsyncClient, user: httpx.AsyncClient
) -> None:
    assert (await user.get(SITE)).json()["online_payment"] == "OFF"
    assert (await admin.get(STATUS)).json() == {"mode": "OFF", "problem": None}
    plan = (await admin.post("/api/v1/plans", json=PAID)).json()["id"]
    order = (await user.post(ORDERS, json={"plan_id": plan})).json()["id"]
    refusal = await user.post(f"{ORDERS}/{order}/payment")
    assert refusal.json()["error"]["code"] == "no_online_payment"
    made_up = {"razorpay_order_id": "a", "razorpay_payment_id": "b", "razorpay_signature": "c"}
    refusal = await user.post(f"{ORDERS}/{order}/payment/verify", json=made_up)
    assert refusal.json()["error"]["code"] == "payment_not_valid"
    assert (await user.post(f"{ORDERS}/{order}/payment/check")).json()["status"] == "PENDING"
    await payments_of(app).watch()  # has nothing to do and returns


async def test_the_secret_stays_on_the_server(
    owner: httpx.AsyncClient, buyer: httpx.AsyncClient, order: str, razorpay: Razorpay
) -> None:
    window = await buyer.post(f"{ORDERS}/{order}/payment")
    answers = [window, await buyer.get(ACCOUNT), await buyer.get(SITE), await owner.get(STATUS)]
    answers += [await owner.get("/api/v1/settings"), await owner.get("/api/v1/system/status")]
    assert all(one.status_code == 200 and SECRET not in one.text for one in answers)


async def test_paying_has_a_limit(buyer: httpx.AsyncClient, order: str, razorpay: Razorpay) -> None:
    codes = [(await buyer.post(f"{ORDERS}/{order}/payment")).status_code for _ in range(31)]
    assert codes == [200] * 30 + [429]
