import asyncio
import uuid
from datetime import UTC, datetime
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI

from app.core.periods import period_end, period_start
from app.db.session import SessionFactory
from app.models import UsageRecord
from app.models.enums import BudgetPeriod, CostStatus, RoleName, TaskType, TokenSource, UsageStatus
from tests.conftest import PASSWORD, MakeUser, http_client, sign_in

USERS = "/api/v1/users"


async def test_ordinary_users_are_refused_everywhere(user: httpx.AsyncClient) -> None:
    some_id = uuid.uuid4()
    calls = [
        ("GET", "/api/v1/overview"),
        ("GET", "/api/v1/audit-logs"),
        ("GET", "/api/v1/settings"),
        ("PATCH", "/api/v1/settings"),
        ("GET", USERS),
        ("POST", USERS),
        ("GET", f"{USERS}/{some_id}"),
        ("POST", f"{USERS}/{some_id}/activate"),
        ("POST", f"{USERS}/{some_id}/deactivate"),
        ("PUT", f"{USERS}/{some_id}/role"),
        ("POST", f"{USERS}/{some_id}/revoke-sessions"),
        ("PUT", f"{USERS}/{some_id}/password"),
    ]
    bodies = {"POST": {}, "PATCH": {}, "PUT": {"role": "ADMIN"}}
    for method, path in calls:
        response = await user.request(method, path, json=bodies.get(method))
        assert response.status_code == 403, f"{method} {path}"


async def test_list_search_and_filter(super_admin: httpx.AsyncClient, make_user: MakeUser) -> None:
    await make_user("ana@example.com")
    await make_user("bo_b@example.com", RoleName.ADMIN)

    async def emails(**params: str | int) -> list[str]:
        body = (await super_admin.get(USERS, params=params)).json()
        return [item["email"] for item in body["items"]]

    assert await emails() == ["bo_b@example.com", "ana@example.com", "root@example.com"]
    assert await emails(search="ANA") == ["ana@example.com"]
    assert await emails(search="_") == ["bo_b@example.com"]  # an underscore is not a wildcard
    assert await emails(role="ADMIN") == ["bo_b@example.com"]
    assert await emails(status="DISABLED") == []
    page = (await super_admin.get(USERS, params={"limit": 1, "offset": 1})).json()
    assert (page["total"], page["items"][0]["email"]) == (3, "ana@example.com")


async def test_administrators_do_not_see_what_users_told_party(
    admin: httpx.AsyncClient, user: httpx.AsyncClient
) -> None:
    told = {"preferences": {"background": "Worked at a bank for nine years."}}
    me = (await user.patch("/api/v1/auth/me", json=told)).json()
    assert me["preferences"]["background"] == told["preferences"]["background"]
    everybody = await admin.get("/api/v1/users")
    one = await admin.get(f"/api/v1/users/{me['id']}")
    assert me["id"] in everybody.text and one.json()["id"] == me["id"]
    assert "bank" not in everybody.text and "bank" not in one.text
    assert "preferences" not in one.json()


async def test_create_user_and_reject_duplicates(admin: httpx.AsyncClient, client: httpx.AsyncClient) -> None:
    new = {"email": "New@Example.com", "full_name": "New Person", "password": PASSWORD}
    response = await admin.post(USERS, json=new)
    assert response.status_code == 201
    assert response.json()["email"] == "new@example.com" and response.json()["role"] == "USER"
    assert "password" not in response.text
    assert (await admin.post(USERS, json=new)).json()["error"]["code"] == "email_in_use"
    await sign_in(client, "new@example.com")


async def test_deactivation_signs_out_and_activation_restores(
    admin: httpx.AsyncClient, user: httpx.AsyncClient
) -> None:
    user_id = (await user.get("/api/v1/auth/me")).json()["id"]
    detail = (await admin.get(f"{USERS}/{user_id}")).json()
    assert len(detail["active_sessions"]) == 1
    assert (await admin.post(f"{USERS}/{user_id}/deactivate")).json()["status"] == "DISABLED"
    assert (await user.get("/api/v1/auth/me")).status_code == 401
    assert (await admin.post(f"{USERS}/{user_id}/activate")).json()["status"] == "ACTIVE"
    assert (await user.get("/api/v1/auth/me")).status_code == 401  # the old session stays ended
    await sign_in(user, "user@example.com")


async def test_revoke_sessions(admin: httpx.AsyncClient, user: httpx.AsyncClient) -> None:
    user_id = (await user.get("/api/v1/auth/me")).json()["id"]
    assert (await admin.post(f"{USERS}/{user_id}/revoke-sessions")).json() == {"revoked": 1}
    assert (await user.get("/api/v1/auth/me")).status_code == 401


async def test_set_a_forgotten_password(
    admin: httpx.AsyncClient, super_admin: httpx.AsyncClient, user: httpx.AsyncClient
) -> None:
    user_id = (await user.get("/api/v1/auth/me")).json()["id"]
    new = "another long password"
    short = await admin.put(f"{USERS}/{user_id}/password", json={"password": "short"})
    assert short.status_code == 422
    assert (await user.get("/api/v1/auth/me")).status_code == 200
    assert (await admin.put(f"{USERS}/{user_id}/password", json={"password": new})).status_code == 204
    assert (await user.get("/api/v1/auth/me")).status_code == 401
    old = await user.post("/api/v1/auth/login", json={"email": "user@example.com", "password": PASSWORD})
    assert old.status_code == 401
    login = {"email": "user@example.com", "password": new}
    assert (await user.post("/api/v1/auth/login", json=login)).status_code == 200
    # Never for the own account, and never by an administrator for a higher one.
    for client, code in ((admin, 403), (super_admin, 409)):
        root_id = (await super_admin.get("/api/v1/auth/me")).json()["id"]
        answer = await client.put(f"{USERS}/{root_id}/password", json={"password": new})
        assert answer.status_code == code
    log = (await admin.get("/api/v1/audit-logs", params={"limit": 50})).json()["items"]
    assert "user.password_set" in {entry["action"] for entry in log}
    assert new not in str(log)


async def test_administrators_cannot_manage_administrators(
    admin: httpx.AsyncClient, super_admin: httpx.AsyncClient, user: httpx.AsyncClient
) -> None:
    root_id = (await super_admin.get("/api/v1/auth/me")).json()["id"]
    user_id = (await user.get("/api/v1/auth/me")).json()["id"]
    assert (await admin.post(f"{USERS}/{root_id}/deactivate")).status_code == 403
    assert (await admin.put(f"{USERS}/{user_id}/role", json={"role": "ADMIN"})).status_code == 403
    new_admin = {"email": "x@example.com", "full_name": "X", "password": PASSWORD, "role": "ADMIN"}
    assert (await admin.post(USERS, json=new_admin)).status_code == 403
    promoted = await super_admin.put(f"{USERS}/{user_id}/role", json={"role": "ADMIN"})
    assert promoted.json()["role"] == "ADMIN"
    assert (await user.get("/api/v1/overview")).status_code == 200  # effective without signing in again


async def test_nobody_can_change_their_own_role_or_status(super_admin: httpx.AsyncClient) -> None:
    own_id = (await super_admin.get("/api/v1/auth/me")).json()["id"]
    assert (await super_admin.post(f"{USERS}/{own_id}/deactivate")).json()["error"]["code"] == "own_account"
    assert (await super_admin.put(f"{USERS}/{own_id}/role", json={"role": "USER"})).status_code == 409


async def test_two_super_admins_cannot_demote_each_other_at_once(
    app: FastAPI, super_admin: httpx.AsyncClient, make_user: MakeUser
) -> None:
    second = await make_user("second@example.com", RoleName.SUPER_ADMIN)
    first_id = (await super_admin.get("/api/v1/auth/me")).json()["id"]
    async with http_client(app) as other:
        await sign_in(other, "second@example.com")
        results = await asyncio.gather(
            super_admin.put(f"{USERS}/{second.id}/role", json={"role": "USER"}),
            other.put(f"{USERS}/{first_id}/role", json={"role": "USER"}),
        )
    assert sorted(r.status_code for r in results) == [200, 403]


async def test_settings_are_validated_saved_and_audited(admin: httpx.AsyncClient) -> None:
    defaults = (await admin.get("/api/v1/settings")).json()
    assert (defaults["timezone"], defaults["currency"]) == ("Asia/Kolkata", "INR")
    assert (await admin.patch("/api/v1/settings", json={"timezone": "UTC"})).json()["timezone"] == "UTC"
    assert (await admin.get("/api/v1/settings")).json()["timezone"] == "UTC"
    for bad in ({"timezone": "Mars/Base"}, {"unknown": 1}, {"usage_period_days": 0}):
        response = await admin.patch("/api/v1/settings", json=bad)
        assert response.status_code == 422
        assert response.json()["error"]["details"][0]["field"] == next(iter(bad))
    entries = (await admin.get("/api/v1/audit-logs", params={"action": "settings.updated"})).json()
    assert entries["total"] == 1
    assert entries["items"][0]["details"] == {"changes": {"timezone": {"from": "Asia/Kolkata", "to": "UTC"}}}


async def test_profile_and_password(app: FastAPI, user: httpx.AsyncClient) -> None:
    changed = await user.patch("/api/v1/auth/me", json={"full_name": "Una User", "theme": "DARK"})
    assert (changed.json()["full_name"], changed.json()["theme"]) == ("Una User", "DARK")
    assert (await user.patch("/api/v1/auth/me", json={"role": "ADMIN"})).status_code == 422
    async with http_client(app) as other_device:
        await sign_in(other_device, "user@example.com")
        path, new = "/api/v1/auth/change-password", "a brand new password"
        wrong = {"current_password": "nope", "new_password": new}
        assert (await user.post(path, json=wrong)).json()["error"]["code"] == "wrong_password"
        right = {"current_password": PASSWORD, "new_password": new}
        assert (await user.post(path, json=right)).status_code == 204
        assert (await user.get("/api/v1/auth/me")).status_code == 200
        assert (await other_device.get("/api/v1/auth/me")).status_code == 401
        await sign_in(other_device, "user@example.com", new)


async def test_overview_reports_only_stored_records(
    admin: httpx.AsyncClient, make_user: MakeUser, sessions: SessionFactory
) -> None:
    empty = (await admin.get("/api/v1/overview")).json()
    assert empty["month"]["requests"] == 0 and empty["provider_health"] == []
    assert empty["users"] == {"total": 1, "active": 1}
    assert Decimal(empty["monthly_budget"]["remaining"]) == 500

    owner = await make_user("ana@example.com")

    def usage(**values: object) -> UsageRecord:
        base = {"request_id": uuid.uuid4(), "user_id": owner.id, "task_type": TaskType.GENERAL_TEXT}
        return UsageRecord(**base, latency_ms=10, **values)

    async with sessions.begin() as session:
        session.add_all(
            [
                usage(
                    status=UsageStatus.SUCCESS,
                    total_tokens=120,
                    token_source=TokenSource.PROVIDER,
                    estimated_cost=Decimal("400"),
                    budget_charge=Decimal("440"),
                    cost_status=CostStatus.CALCULATED,
                ),
                usage(status=UsageStatus.FAILED, cost_status=CostStatus.UNAVAILABLE),
                usage(status=UsageStatus.REJECTED, cost_status=CostStatus.NOT_CHARGED),
            ]
        )
    body = (await admin.get("/api/v1/overview")).json()
    month = body["month"]
    assert [month[k] for k in ("requests", "succeeded", "failed", "rejected")] == [3, 1, 1, 1]
    assert (month["total_tokens"], month["requests_without_cost"]) == (120, 1)
    assert Decimal(month["estimated_cost"]) == 400
    budget = body["monthly_budget"]
    assert (Decimal(budget["used"]), Decimal(budget["remaining"])) == (440, 60)
    assert budget["state"] == "WARNING"


@pytest.mark.parametrize(
    ("period", "start", "end"),
    [
        (BudgetPeriod.DAILY, datetime(2026, 12, 31, 18, 30), datetime(2027, 1, 1, 18, 30)),  # noqa: DTZ001
        (BudgetPeriod.MONTHLY, datetime(2026, 12, 31, 18, 30), datetime(2027, 1, 31, 18, 30)),  # noqa: DTZ001
    ],
)
def test_periods_follow_the_configured_timezone(period: BudgetPeriod, start: datetime, end: datetime) -> None:
    now = datetime(2026, 12, 31, 20, 0, tzinfo=UTC)  # already 1 January in Kolkata
    assert period_start(period, "Asia/Kolkata", now) == start.replace(tzinfo=UTC)
    assert period_end(period, "Asia/Kolkata", now) == end.replace(tzinfo=UTC)
