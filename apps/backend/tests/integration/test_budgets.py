import asyncio
import uuid
from datetime import timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select

from app.ai.budget import BudgetManager
from app.ai.errors import BudgetExceededError
from app.db.session import SessionFactory
from app.models import BudgetReservation
from app.models.enums import RoleName
from app.services.settings import RuntimeSettings
from tests.conftest import MakeUser, http_client, sign_in
from tests.integration.ai_support import ASK, BACKUP, PRIMARY, Platform, answer, failure

BUDGETS = "/api/v1/budgets"
SETTINGS = RuntimeSettings()
MINUTE = timedelta(minutes=1)


def limit(amount: float, scope: str = "GLOBAL", period: str = "MONTHLY", **values: Any) -> dict[str, Any]:
    return {"scope": scope, "period": period, "amount": str(amount), **values}


async def set_budgets(admin: httpx.AsyncClient, *limits: dict[str, Any]) -> dict[str, Any]:
    response = await admin.put(BUDGETS, json={"limits": list(limits)})
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def test_simultaneous_reservations_cannot_pass_the_limit(
    admin: httpx.AsyncClient, make_user: MakeUser, sessions: SessionFactory
) -> None:
    owner = await make_user("ana@example.com")
    await set_budgets(admin, limit(10))
    manager = BudgetManager(sessions)

    async def reserve() -> bool:
        try:
            await manager.reserve(uuid.uuid4(), owner.id, Decimal(3), SETTINGS, MINUTE)
        except BudgetExceededError:
            return False
        return True

    results = await asyncio.gather(*(reserve() for _ in range(30)))
    assert sum(results) == 3
    async with sessions() as session:
        assert await session.scalar(select(func.sum(BudgetReservation.amount))) == 9


async def test_simultaneous_requests_cannot_overspend(
    app: FastAPI, admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    """Each request may cost about INR 2.9 at worst, so INR 12 allows four at the same moment."""

    async def slow(_: httpx.Request) -> httpx.Response:
        await asyncio.sleep(1)
        return answer()

    route = platform.on(PRIMARY, slow)
    await set_budgets(admin, limit(12))
    responses = await asyncio.gather(*(user.post(ASK, json={"message": "hi"}) for _ in range(12)))
    codes = [r.status_code for r in responses]
    assert set(codes) == {200, 402}
    assert codes.count(200) == route.call_count == 4
    refused = next(r for r in responses if r.status_code == 402).json()["error"]
    assert refused["code"] == "budget_exhausted"
    # Afterwards only the real cost remains, so there is room again.
    status = (await admin.get(BUDGETS)).json()["limits"][0]["status"]
    assert (Decimal(status["used"]), Decimal(status["reserved"])) == (Decimal("0.88"), 0)
    assert (await user.post(ASK, json={"message": "hi"})).status_code == 200


async def test_hard_limit_and_warning(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer(tokens=(1000, 1000)))  # INR 3, or 3.30 with the margin
    await set_budgets(admin, limit(5, warning_threshold_percent=60))
    assert (await user.post(ASK, json={"message": "hi"})).status_code == 200
    status = (await admin.get("/api/v1/overview")).json()["monthly_budget"]
    assert (Decimal(status["remaining"]), status["state"]) == (Decimal("1.7"), "WARNING")
    refused = await user.post(ASK, json={"message": "hi"})
    assert (refused.status_code, refused.json()["error"]["code"]) == (402, "budget_exhausted")
    usage = await platform.last_usage()
    assert (usage.status, usage.error_category, usage.budget_charge) == ("REJECTED", "BUDGET_EXHAUSTED", 0)


@pytest.mark.parametrize("period", ["DAILY", "MONTHLY"])
async def test_user_budgets(
    app: FastAPI,
    admin: httpx.AsyncClient,
    user: httpx.AsyncClient,
    platform: Platform,
    make_user: MakeUser,
    period: str,
) -> None:
    platform.on(PRIMARY, answer(tokens=(1000, 1000)))
    vip = await make_user("vip@example.com")
    await set_budgets(
        admin,
        limit(100),
        limit(4, "USER_DEFAULT", period),
        limit(50, "USER", period, user_id=str(vip.id)),
    )
    async with http_client(app) as vip_client:
        await sign_in(vip_client, "vip@example.com")
        for http, second in ((user, 402), (vip_client, 200)):
            assert (await http.post(ASK, json={"message": "hi"})).status_code == 200
            assert (await http.post(ASK, json={"message": "hi"})).status_code == second


async def test_request_cost_limit(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    route = platform.on(PRIMARY, answer())
    await admin.patch("/api/v1/settings", json={"max_request_cost": "1"})
    response = await user.post(ASK, json={"message": "hi"})
    assert (response.status_code, response.json()["error"]["code"]) == (402, "request_cost_limit")
    assert route.call_count == 0


async def test_unknown_price_uses_an_allowance_or_is_refused(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer())
    platform.on(BACKUP, answer("from backup"))
    no_price = {"input_price_per_million": None, "output_price_per_million": None, "price_currency": None}
    await platform.edit_model(PRIMARY, **no_price)
    assert (await admin.get(BUDGETS)).json()["unpriced_enabled_models"] == 1
    body = (await user.post(ASK, json={"message": "hi"})).json()
    assert body["cost"] == {"amount": None, "currency": "INR", "status": "UNAVAILABLE"}
    usage = await platform.last_usage()
    assert (usage.estimated_cost, usage.budget_charge) == (None, 2)

    await admin.patch("/api/v1/settings", json={"unpriced_policy": "BLOCK"})
    assert (await user.post(ASK, json={"message": "hi"})).json()["provider"] == "Backup"
    await platform.edit_model(BACKUP, **no_price)
    refused = await user.post(ASK, json={"message": "hi"})
    assert (refused.status_code, refused.json()["error"]["code"]) == (503, "price_unknown")


async def test_fallback_must_also_fit_the_budget(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, httpx.ReadTimeout("slow"))  # its reservation of about INR 2.4 stays counted
    backup = platform.on(BACKUP, answer())
    await set_budgets(admin, limit(4))
    assert (await user.post(ASK, json={"message": "hi"})).status_code == 402
    assert backup.call_count == 0
    usage = await platform.last_usage()
    assert usage.status == "FAILED" and usage.budget_charge > 2


async def test_unsettled_reservation_keeps_counting(
    admin: httpx.AsyncClient, make_user: MakeUser, sessions: SessionFactory
) -> None:
    """If the server dies during a call the money may be gone, so the budget must not get it back."""
    owner = await make_user("ana@example.com")
    await set_budgets(admin, limit(10))
    manager = BudgetManager(sessions)
    await manager.reserve(uuid.uuid4(), owner.id, Decimal(8), SETTINGS, timedelta(seconds=-1))
    with pytest.raises(BudgetExceededError):
        await manager.reserve(uuid.uuid4(), owner.id, Decimal(3), SETTINGS, MINUTE)
    await manager.reserve(uuid.uuid4(), owner.id, Decimal(1), SETTINGS, MINUTE)
    async with sessions() as session:
        states = (await session.scalars(select(BudgetReservation.status))).all()
    assert sorted(states) == ["ACTIVE", "EXPIRED"]


async def test_budget_administration(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, make_user: MakeUser
) -> None:
    assert (await user.get(BUDGETS)).status_code == 403
    assert (await user.put(BUDGETS, json={"limits": []})).status_code == 403
    initial = (await admin.get(BUDGETS)).json()["limits"]
    assert [(entry["scope"], entry["period"], Decimal(entry["amount"])) for entry in initial] == [
        ("GLOBAL", "MONTHLY", 500)
    ]
    ana = await make_user("ana@example.com", RoleName.USER)
    saved = await set_budgets(
        admin, limit(600), limit(20, "USER", user_id=str(ana.id)), limit(5, "USER_DEFAULT", "DAILY")
    )
    assert {entry["scope"] for entry in saved["limits"]} == {"GLOBAL", "USER", "USER_DEFAULT"}
    assert next(e for e in saved["limits"] if e["scope"] == "USER")["user_email"] == "ana@example.com"
    for bad in (
        [limit(1), limit(2)],
        [limit(-1)],
        [limit(1, "USER")],
        [limit(1, user_id=str(ana.id))],
        [limit(1, "USER", user_id=str(uuid.uuid4()))],
    ):
        assert (await admin.put(BUDGETS, json={"limits": bad})).status_code == 422
    assert len((await set_budgets(admin, limit(600)))["limits"]) == 1
    log = (await admin.get("/api/v1/audit-logs", params={"action": "budget.updated"})).json()
    assert log["total"] == 2
    assert await set_budgets(admin, limit(600)) and log["total"] == 2


async def test_failed_requests_give_the_money_back(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, failure(400, "content_policy_violation"))
    await set_budgets(admin, limit(3))
    for _ in range(3):
        assert (await user.post(ASK, json={"message": "hi"})).status_code == 422
    assert Decimal((await admin.get(BUDGETS)).json()["limits"][0]["status"]["remaining"]) == 3
