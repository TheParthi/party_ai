"""Somebody deletes their account: what goes, what stays, and that nothing tells who they were."""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, text, update
from sqlalchemy.exc import DBAPIError

from app.db.base import Base
from app.db.session import SessionFactory
from app.models import (
    AllowanceGrant,
    AllowanceUsage,
    AuditLog,
    BudgetLimit,
    Conversation,
    ConversationMessage,
    PlanOrder,
    Subscription,
    UsageRecord,
    User,
    UserSession,
)
from app.models.enums import OrderStatus, RoleName, UserStatus
from app.services import audit, auth, conversations
from app.services.settings import RuntimeSettings
from tests.conftest import PASSWORD, MakeUser, http_client, sign_in
from tests.integration.ai_support import ASK, PRIMARY, Platform, answer
from tests.integration.test_plans import PAID, user_id

LEAVE = "/api/v1/auth/delete-account"
ME = "/api/v1/auth/me"
OWNED = (Conversation, UserSession, Subscription, AllowanceGrant, AllowanceUsage, BudgetLimit)


async def everything_stored(sessions: SessionFactory) -> str:
    """Every row of every table, apart from the counters against guessing, which end by themselves."""
    async with sessions() as session:
        found = []
        for table in Base.metadata.tables.keys() - {"rate_limit_counters"}:
            found += (await session.scalars(text(f"SELECT t::text FROM {table} t"))).all()  # noqa: S608
    return "\n".join(found)


async def leave(http: httpx.AsyncClient, password: str = PASSWORD) -> httpx.Response:
    return await http.post(LEAVE, json={"password": password})


async def test_whoever_leaves_is_forgotten(
    app: FastAPI,
    user: httpx.AsyncClient,
    super_admin: httpx.AsyncClient,
    platform: Platform,
    sessions: SessionFactory,
) -> None:
    person = await user_id(user)
    await user.patch(
        ME, json={"full_name": "Asha Rao", "preferences": {"background": "Ten years as a midwife"}}
    )
    platform.on(PRIMARY, answer("Thirty-seven to forty-two weeks."))
    asked = await user.post(ASK, json={"message": "How long does a pregnancy last?"})
    assert asked.status_code == 200, asked.text
    await user.post("/api/v1/auth/login", json={"email": "user@example.com", "password": "wrong password"})

    plan, other = [
        (await super_admin.post("/api/v1/plans", json=PAID | {"name": name})).json()
        for name in ("Pro", "Max")
    ]
    bought = (await user.post("/api/v1/account/orders", json={"plan_id": plan["id"]})).json()
    waiting = (await user.post("/api/v1/account/orders", json={"plan_id": other["id"]})).json()
    settled = await super_admin.post(f"/api/v1/orders/{bought['id']}/confirm", json={"reference": ""})
    assert settled.status_code == 204, settled.text
    gift = {"product": "DESKTOP", "text_extra": 10, "note": "A present"}
    given = await super_admin.post(f"/api/v1/users/{person}/grants", json=gift)
    assert given.status_code < 300, given.text
    async with sessions.begin() as session:
        session.add(BudgetLimit(scope="USER", user_id=person, period="DAILY", amount=5))
    before = await everything_stored(sessions)
    traces = ("user@example.com", "Asha Rao", "midwife", "pregnancy", "Thirty-seven")
    assert all(trace in before for trace in traces), "otherwise their absence would prove nothing"

    async with http_client(app) as second:  # signed in on another computer as well
        await sign_in(second, "user@example.com")
        left = await leave(user)
        assert left.status_code == 204, left.text
        assert (await user.get(ME)).status_code == (await second.get(ME)).status_code == 401
    cleared = left.headers.get_list("set-cookie")
    assert {cookie.split("=")[0] for cookie in cleared} == {"qa_refresh", "qa_csrf"}
    assert all("Max-Age=0" in cookie for cookie in cleared)

    after = await everything_stored(sessions)
    assert [trace for trace in traces if trace in after] == []
    async with sessions() as session:
        for owned in OWNED:
            rows = await session.scalar(select(func.count()).where(owned.user_id == person))
            assert rows == 0, owned.__tablename__
        assert await session.scalar(select(func.count()).select_from(ConversationMessage)) == 0
        assert await session.scalar(select(func.count()).where(UsageRecord.user_id == person)) == 1
        orders = {str(one.id): one for one in (await session.scalars(select(PlanOrder))).all()}
        assert orders[bought["id"]].status is OrderStatus.PAID
        assert orders[waiting["id"]].status is OrderStatus.CANCELLED
        entries = (await session.scalars(select(AuditLog).where(AuditLog.actor_id == person))).all()
        assert "user.deleted" in {entry.action for entry in entries}
        assert {(entry.actor_email, entry.ip_address) for entry in entries} == {(None, None)}
        [present] = (await session.scalars(select(AuditLog).where(AuditLog.action == "access.given"))).all()
        assert present.actor_email == "root@example.com" and present.ip_address
        assert present.details == {"product": "DESKTOP", "text_extra": 10, "note": "A present"}


async def test_the_password_is_asked_for_again(user: httpx.AsyncClient, sessions: SessionFactory) -> None:
    before = await everything_stored(sessions)
    without = await user.post(LEAVE, json={})
    assert (without.status_code, without.json()["error"]["code"]) == (400, "wrong_password")
    codes = [(await leave(user, "a wrong password")).json()["error"]["code"] for _ in range(5)]
    assert codes == ["wrong_password"] * 4 + ["too_many_requests"]
    assert await everything_stored(sessions) == before


async def test_an_administrator_cannot_leave_like_this(
    admin: httpx.AsyncClient, super_admin: httpx.AsyncClient
) -> None:
    for http in (admin, super_admin):
        refused = await leave(http)
        assert (refused.status_code, refused.json()["error"]["code"]) == (403, "administrator_account")
        assert (await http.get(ME)).status_code == 200


async def test_the_email_is_free_again_and_a_second_click_does_no_harm(
    app: FastAPI, client: httpx.AsyncClient, user: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    person = await user_id(user)
    assert (await leave(user)).status_code == 204
    assert (await leave(user)).status_code == 401
    old = {"email": "user@example.com", "password": PASSWORD}
    refused = await client.post("/api/v1/auth/login", json=old)
    assert refused.json()["error"]["code"] == "invalid_credentials"
    body = {"email": "user@example.com", "full_name": "Asha", "password": "a long enough password"}
    again = await client.post("/api/v1/auth/register", json=body)
    assert again.status_code == 201, again.text
    assert again.json()["user"]["id"] != person
    async with sessions() as session:
        statuses = (await session.scalars(select(User.status).order_by(User.created_at))).all()
        assert statuses == [UserStatus.DELETED, UserStatus.ACTIVE]


async def test_administrators_no_longer_see_the_person(
    user: httpx.AsyncClient, super_admin: httpx.AsyncClient
) -> None:
    person = await user_id(user)
    plan = (await super_admin.post("/api/v1/plans", json=PAID)).json()
    await user.post("/api/v1/account/orders", json={"plan_id": plan["id"]})
    assert (await super_admin.get("/api/v1/overview")).json()["users"] == {"total": 2, "active": 2}
    await leave(user)

    assert (await super_admin.get("/api/v1/overview")).json()["users"] == {"total": 1, "active": 1}
    for path in ("/api/v1/users", "/api/v1/users?status=DELETED", "/api/v1/customers"):
        assert person not in (await super_admin.get(path)).text
    for method, path, body in (
        ("GET", f"/api/v1/users/{person}", None),
        ("GET", f"/api/v1/users/{person}/access", None),
        ("POST", f"/api/v1/users/{person}/activate", None),
        ("PUT", f"/api/v1/users/{person}/password", {"password": "a long enough password"}),
        ("POST", f"/api/v1/users/{person}/grants", {"product": "DESKTOP", "text_extra": 1, "note": "x"}),
    ):
        answered = await super_admin.request(method, path, json=body)
        assert answered.status_code == 404, (path, answered.text)
    [order] = (await super_admin.get("/api/v1/orders")).json()["items"]
    assert (order["user_name"], order["status"]) == ("Deleted account", "CANCELLED")


async def test_the_log_can_forget_a_person_but_not_what_happened(
    user: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    values = {"actor_email": "root@example.com", "ip_address": "10.0.0.2", "request_id": "r1"}
    async with sessions.begin() as session:
        session.add(
            AuditLog(
                action="access.given",
                actor_id=await user_id(user),
                resource_type="user",
                resource_id="1",
                details={"user": "a@example.com", "note": "x"},
                **values,
            )
        )
    entry = "WHERE action = 'access.given'"
    for change in (
        "action = 'x'",
        "created_at = now()",
        "outcome = 'FAILURE'",
        "resource_id = NULL",
        "actor_id = NULL",
        "request_id = NULL",
        "actor_email = 'somebody@example.com'",
        "ip_address = '10.0.0.1'",
        "details = NULL",
        "details = '{}'",
        "details = details - 'note'",
        'details = details || \'{"user": "b@example.com"}\'',
        "actor_email = NULL, action = 'x'",
    ):
        with pytest.raises(DBAPIError, match="append-only"):
            async with sessions.begin() as session:
                await session.execute(text(f"UPDATE audit_logs SET {change} {entry}"))  # noqa: S608
    forgotten = "actor_email = NULL, ip_address = NULL, details = details - 'user'"
    async with sessions.begin() as session:
        await session.execute(text(f"UPDATE audit_logs SET {forgotten} {entry}"))  # noqa: S608
    async with sessions() as session:
        [given] = (await session.scalars(select(AuditLog).where(AuditLog.action == "access.given"))).all()
        assert (given.actor_email, given.ip_address, given.details) == (None, None, {"note": "x"})
        assert given.request_id == "r1"


async def test_what_outlived_its_owner_or_its_time_is_removed(
    user: httpx.AsyncClient, make_user: MakeUser, sessions: SessionFactory
) -> None:
    gone, stays = await make_user("gone@example.com"), await user_id(user)
    now = datetime.now(UTC)
    async with sessions.begin() as session:
        session.add_all([Conversation(user_id=owner, title="Late") for owner in (gone.id, stays)])
        await session.execute(update(User).where(User.id == gone.id).values(status=UserStatus.DELETED))
        later, month = now + timedelta(days=9), timedelta(days=30)
        for name, expires, revoked in (
            ("expired", now - month - timedelta(days=1), None),
            ("expired lately", now - month + timedelta(days=1), None),
            ("ended", later, now - month - timedelta(days=1)),
            ("ended lately", later, now),
        ):
            session.add(UserSession(user_id=gone.id, user_agent=name, expires_at=expires, revoked_at=revoked))
    async with sessions() as session:
        await conversations.remove_expired(session, RuntimeSettings())
        await auth.remove_ended_sessions(session)
        assert [str(one) for one in (await session.scalars(select(Conversation.user_id))).all()] == [stays]
        kept = set((await session.scalars(select(UserSession.user_agent))).all())
    assert {"expired lately", "ended lately"} < kept and not {"expired", "ended"} & kept
    assert (await user.get(ME)).status_code == 200


async def test_strangers_are_forgotten_after_a_month(
    client: httpx.AsyncClient, user: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    """Whoever mistypes an address has no account that could be deleted."""
    month = timedelta(days=30)
    async with sessions.begin() as session:
        for email, age in (
            ("mistyped@example.com", month + timedelta(days=1)),
            ("lately@example.com", month - timedelta(days=1)),
            ("user@example.com", month + timedelta(days=1)),
        ):
            values = {"actor_email": email, "ip_address": "10.0.0.2", "created_at": datetime.now(UTC) - age}
            session.add(AuditLog(action="auth.login", outcome="FAILURE", **values))
    async with sessions() as session:
        await audit.forget_strangers(session)
        failed = select(AuditLog.actor_email, AuditLog.ip_address).where(AuditLog.outcome == "FAILURE")
        assert {tuple(row) for row in (await session.execute(failed)).all()} == {
            (None, None),
            ("lately@example.com", "10.0.0.2"),
            ("user@example.com", "10.0.0.2"),
        }


async def test_the_role_counts_as_it_is_now(
    app: FastAPI, make_user: MakeUser, super_admin: httpx.AsyncClient
) -> None:
    """Not as it was when they signed in."""
    await make_user("new-admin@example.com")
    async with http_client(app) as http:
        person = (await sign_in(http, "new-admin@example.com"))["user"]["id"]
        promoted = await super_admin.put(f"/api/v1/users/{person}/role", json={"role": RoleName.ADMIN})
        assert promoted.status_code == 200, promoted.text
        assert (await leave(http)).status_code == 403
