from datetime import timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, text, update
from sqlalchemy.exc import DBAPIError

from app.db.session import SessionFactory
from app.models import AuditLog, RefreshToken, User, UserSession
from app.models.enums import RoleName, UserStatus
from tests.conftest import PASSWORD, MakeUser, http_client, sign_in

LOGIN = "/api/v1/auth/login"
REFRESH = "/api/v1/auth/refresh"
LOGOUT = "/api/v1/auth/logout"
ME = "/api/v1/auth/me"


def csrf(http: httpx.AsyncClient) -> dict[str, str]:
    return {"X-CSRF-Token": http.cookies["qa_csrf"]}


async def age_used_tokens(sessions: SessionFactory) -> None:
    """Pretend that every refresh happened a minute ago."""
    async with sessions.begin() as session:
        await session.execute(
            update(RefreshToken)
            .where(RefreshToken.used_at.is_not(None))
            .values(used_at=RefreshToken.used_at - timedelta(minutes=1))
        )


async def test_login_returns_the_user_and_secure_cookies(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    await make_user("ana@example.com", RoleName.ADMIN)
    response = await client.post(LOGIN, json={"email": "ANA@example.com", "password": PASSWORD})
    assert response.status_code == 200
    assert response.json()["user"]["role"] == "ADMIN"
    assert "refresh" not in response.text
    refresh_cookie, csrf_cookie = response.headers.get_list("set-cookie")
    assert refresh_cookie.startswith("qa_refresh=")
    for attribute in ("HttpOnly", "SameSite=strict", "Path=/api/v1/auth"):
        assert attribute in refresh_cookie
    assert csrf_cookie.startswith("qa_csrf=") and "HttpOnly" not in csrf_cookie


async def test_login_failures_look_the_same(
    client: httpx.AsyncClient, make_user: MakeUser, sessions: SessionFactory
) -> None:
    await make_user("ana@example.com")
    disabled = await make_user("off@example.com")
    async with sessions.begin() as session:
        await session.execute(update(User).where(User.id == disabled.id).values(status=UserStatus.DISABLED))
    attempts = [("ana@example.com", "wrong"), ("nobody@example.com", PASSWORD), ("off@example.com", PASSWORD)]
    bodies = []
    for email, password in attempts:
        response = await client.post(LOGIN, json={"email": email, "password": password})
        assert response.status_code == 401
        bodies.append({k: v for k, v in response.json()["error"].items() if k != "request_id"})
    assert bodies[0] == bodies[1] == bodies[2]


async def test_repeated_failures_block_the_address_but_not_the_owner(
    app: FastAPI, client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    await make_user("ana@example.com")
    for _ in range(5):
        assert (
            await client.post(LOGIN, json={"email": "ana@example.com", "password": "no"})
        ).status_code == 401
    blocked = await client.post(LOGIN, json={"email": "ana@example.com", "password": PASSWORD})
    assert blocked.status_code == 429
    assert int(blocked.headers["retry-after"]) > 0
    async with http_client(app, ip="10.0.0.9") as elsewhere:
        await sign_in(elsewhere, "ana@example.com")


async def test_successful_login_resets_the_failure_count(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    await make_user("ana@example.com")
    for _ in range(3):
        for _ in range(3):
            await client.post(LOGIN, json={"email": "ana@example.com", "password": "no"})
        await sign_in(client, "ana@example.com")


async def test_validation_errors_do_not_echo_the_password(client: httpx.AsyncClient) -> None:
    response = await client.post(LOGIN, json={"email": "not-an-email", "password": "my-secret-password"})
    assert response.status_code == 422
    assert "my-secret-password" not in response.text


async def test_refresh_rotates_the_token(user: httpx.AsyncClient) -> None:
    before = user.cookies["qa_refresh"]
    response = await user.post(REFRESH, headers=csrf(user))
    assert response.status_code == 200
    assert user.cookies["qa_refresh"] != before
    user.headers["Authorization"] = f"Bearer {response.json()['access_token']}"
    assert (await user.get(ME)).json()["email"] == "user@example.com"
    assert (await user.post(REFRESH, headers=csrf(user))).status_code == 200


async def test_reusing_an_old_refresh_token_ends_the_session(
    app: FastAPI, user: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    stolen = {name: user.cookies[name] for name in ("qa_refresh", "qa_csrf")}
    assert (await user.post(REFRESH, headers=csrf(user))).status_code == 200
    await age_used_tokens(sessions)
    async with http_client(app, cookies=stolen) as thief:
        response = await thief.post(REFRESH, headers={"X-CSRF-Token": stolen["qa_csrf"]})
        assert response.status_code == 401
    assert (await user.get(ME)).status_code == 401
    assert (await user.post(REFRESH, headers=csrf(user))).status_code == 401
    async with sessions() as session:
        actions = (await session.scalars(select(AuditLog.action))).all()
    assert "auth.refresh_token_reuse" in actions


async def test_two_tabs_refreshing_together_keep_the_session(app: FastAPI, user: httpx.AsyncClient) -> None:
    old = {name: user.cookies[name] for name in ("qa_refresh", "qa_csrf")}
    assert (await user.post(REFRESH, headers=csrf(user))).status_code == 200
    async with http_client(app, cookies=old) as second_tab:
        response = await second_tab.post(REFRESH, headers={"X-CSRF-Token": old["qa_csrf"]})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "refresh_in_progress"
    assert (await user.get(ME)).status_code == 200


async def test_refresh_requires_the_cookie_and_the_csrf_header(user: httpx.AsyncClient) -> None:
    assert (await user.post(REFRESH)).json()["error"]["code"] == "csrf_failed"
    assert (await user.post(REFRESH, headers={"X-CSRF-Token": "0" * 64})).status_code == 403
    token = csrf(user)
    user.cookies.clear()
    assert (await user.post(REFRESH, headers=token)).status_code == 401


async def test_expired_session_cannot_be_refreshed(user: httpx.AsyncClient, sessions: SessionFactory) -> None:
    async with sessions.begin() as session:
        await session.execute(update(UserSession).values(expires_at=func.now() - timedelta(seconds=1)))
    assert (await user.post(REFRESH, headers=csrf(user))).status_code == 401
    assert (await user.get(ME)).status_code == 401


async def test_logout_revokes_the_session_at_once(user: httpx.AsyncClient) -> None:
    old_refresh, old_csrf = user.cookies["qa_refresh"], user.cookies["qa_csrf"]
    assert (await user.post(LOGOUT)).status_code == 403  # the cookie is present, so CSRF applies
    assert (await user.post(LOGOUT, headers=csrf(user))).status_code == 204
    assert "qa_refresh" not in user.cookies
    assert (await user.get(ME)).status_code == 401
    user.cookies.set("qa_refresh", old_refresh)
    assert (await user.post(REFRESH, headers={"X-CSRF-Token": old_csrf})).status_code == 401


async def test_logout_with_only_the_access_token(user: httpx.AsyncClient) -> None:
    user.cookies.clear()
    assert (await user.post(LOGOUT)).status_code == 204
    assert (await user.get(ME)).status_code == 401


async def test_protected_endpoints_need_a_valid_token(client: httpx.AsyncClient) -> None:
    assert (await client.get(ME)).status_code == 401
    assert (await client.get(ME, headers={"Authorization": "Bearer nonsense"})).status_code == 401


async def test_admin_endpoints_check_the_stored_role(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    status = "/api/v1/system/status"
    refused = await user.get(status, headers={"X-Role": "SUPER_ADMIN"})
    assert refused.status_code == 403
    assert (await admin.get(status)).json()["credential_encryption"] == "configured"
    async with sessions.begin() as session:  # demoted while the access token is still valid
        await session.execute(text("DELETE FROM user_roles"))
    assert (await admin.get(status)).status_code == 403


async def test_audit_records_sign_ins_without_secrets(
    client: httpx.AsyncClient, make_user: MakeUser, sessions: SessionFactory
) -> None:
    await make_user("ana@example.com")
    await client.post(LOGIN, json={"email": "ana@example.com", "password": "wrong-password"})
    await sign_in(client, "ana@example.com")
    await client.post(LOGOUT, headers=csrf(client))
    async with sessions() as session:
        entries = (await session.scalars(select(AuditLog).order_by(AuditLog.created_at))).all()
    assert [(e.action, e.outcome.value) for e in entries] == [
        ("auth.login", "FAILURE"),
        ("auth.login", "SUCCESS"),
        ("auth.logout", "SUCCESS"),
    ]
    assert all(e.actor_email == "ana@example.com" and e.request_id and e.ip_address for e in entries)
    assert "wrong-password" not in str([e.details for e in entries])


async def test_audit_log_is_append_only(user: httpx.AsyncClient, sessions: SessionFactory) -> None:
    for statement in ("DELETE FROM audit_logs", "UPDATE audit_logs SET action = 'x'"):
        with pytest.raises(DBAPIError, match="append-only"):
            async with sessions.begin() as session:
                await session.execute(text(statement))


async def test_tokens_and_passwords_are_not_stored_in_clear(
    user: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    async with sessions() as session:
        stored = (await session.scalars(select(RefreshToken.token_hash))).one()
        password_hash = (await session.scalars(select(User.password_hash))).one()
    assert user.cookies["qa_refresh"].encode() not in stored
    assert password_hash.startswith("$argon2id$")


EXTENSION = {"X-QA-Client": "extension"}


async def test_the_extension_has_a_session_of_its_own(app: FastAPI, make_user: MakeUser) -> None:
    """Both clients can be signed in from one browser, which shares cookies between them."""
    await make_user("root@example.com", RoleName.SUPER_ADMIN)
    await make_user("ana@example.com")
    async with http_client(app) as browser:
        await sign_in(browser, "root@example.com")
        login = {"email": "ana@example.com", "password": PASSWORD}
        response = await browser.post("/api/v1/auth/login", json=login, headers=EXTENSION)
        body = response.json()
        cookie = response.headers["set-cookie"]
        assert "qa_ext_refresh=" in cookie and "HttpOnly" in cookie and "samesite=strict" in cookie.lower()
        assert browser.cookies["qa_ext_refresh"] not in response.text

        # Without its CSRF token the extension's cookie is useless.
        assert (await browser.post("/api/v1/auth/refresh", headers=EXTENSION)).status_code == 403
        csrf = {**EXTENSION, "X-CSRF-Token": body["csrf_token"]}
        renewed = await browser.post("/api/v1/auth/refresh", headers=csrf)
        assert renewed.json()["user"]["email"] == "ana@example.com"
        assert renewed.json()["csrf_token"] != body["csrf_token"]

        csrf["X-CSRF-Token"] = renewed.json()["csrf_token"]
        assert (await browser.post("/api/v1/auth/logout", headers=csrf)).status_code == 204
        assert "qa_ext_refresh" not in browser.cookies
        panel = {"X-CSRF-Token": browser.cookies["qa_csrf"]}
        response = await browser.post("/api/v1/auth/refresh", headers=panel)
        assert response.json()["user"]["email"] == "root@example.com"
        assert response.json()["csrf_token"] is None


async def test_desktop_sessions_do_not_disturb_the_others(app: FastAPI, make_user: MakeUser) -> None:
    await make_user("ana@example.com")
    desktop = {"X-QA-Client": "desktop"}
    async with http_client(app) as http:
        body = {"email": "ana@example.com", "password": PASSWORD}
        assert (await http.post(LOGIN, json=body, headers=EXTENSION)).status_code == 200
        signed_in = await http.post(LOGIN, json=body, headers=desktop)
        assert set(http.cookies) == {"qa_ext_refresh", "qa_desktop_refresh"}
        assert (await http.post(REFRESH, headers=desktop)).status_code == 403
        headers = desktop | {"X-CSRF-Token": signed_in.json()["csrf_token"]}
        assert (await http.post(REFRESH, headers=headers)).status_code == 200
    async with http_client(app) as http:
        assert (await http.post(LOGIN, json=body, headers={"X-QA-Client": "other"})).status_code == 422
