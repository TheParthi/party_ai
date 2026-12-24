"""Tracking of the API keys: calls, cost, limits, and when they are reached."""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import func, select, update

from app.db.session import SessionFactory
from app.models import Provider, ProviderCredential, ProviderQuota, UsageRecord
from tests.integration.ai_support import ASK, BACKUP, PRIMARY, STREAM, Events, Platform, answer, failure

KEYS = "/api/v1/tracking/keys"


async def key(http: httpx.AsyncClient, name: str = "Primary") -> dict[str, Any]:
    response = await http.get(KEYS)
    assert response.status_code == 200, response.text
    assert "sk-test-primary-key" not in response.text  # only the masked end is shown
    [found] = [one for one in response.json()["keys"] if one["provider_name"] == name]
    return dict(found)


async def test_every_call_is_counted(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer("Yes."), answer("Yes."), failure(429))
    platform.on(BACKUP, answer("From the backup."))
    for http in (user, user, admin, admin):
        assert (await http.post(ASK, json={"message": "Hi"})).status_code == 200
    primary, backup = await key(admin), await key(admin, "Backup")
    # From the third request on, the backup answers.
    assert primary["rate_limited"] == primary["failed"] >= 1 and backup["calls"] == 2
    calls = sum(len(record.attempts) for record in await platform.usage())
    assert primary["calls"] + backup["calls"] == calls
    assert primary["calls_today"] == primary["calls"] == primary["calls_last_hour"]
    assert len(primary["days"]) == 30 and primary["days"][-1]["calls"] == primary["calls"]
    assert float(primary["cost"]) + float(backup["cost"]) == 0.8
    assert primary["input_tokens"] + backup["input_tokens"] == 400
    assert {one["email"] for one in primary["users"]} | {one["email"] for one in backup["users"]} == {
        "user@example.com",
        "admin@example.com",
    }
    [model] = primary["models"]
    assert (model["identifier"], model["calls"], model["quota"]) == (
        "primary-model",
        primary["calls"],
        None,
    )


async def test_the_provider_says_what_is_left(
    admin: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    said = {
        "x-ratelimit-limit-requests": "1000",
        "x-ratelimit-remaining-requests": "10",
        "x-ratelimit-reset-requests": "23h30m0s",
        "x-ratelimit-limit-tokens": "8000",
        "x-ratelimit-remaining-tokens": "7800",
        "x-ratelimit-reset-tokens": "1.5s",
    }
    reply = answer("Yes.")
    reply.headers.update(said)
    platform.on(PRIMARY, reply)
    for _ in range(5):
        assert (await admin.post(ASK, json={"message": "Hi"})).status_code == 200
    quota = (await key(admin))["models"][0]["quota"]
    assert (quota["requests_left"], quota["requests_limit"], quota["tokens_limit"]) == (10, 1000, 8000)
    # Five in an hour, so ten more last two hours, long before the limit starts anew.
    left = datetime.fromisoformat(quota["runs_out_at"]) - datetime.now(UTC)
    assert timedelta(minutes=110) < left < timedelta(minutes=125)

    async with sessions.begin() as session:  # a day later
        await session.execute(
            update(ProviderQuota).values(requests_reset_at=datetime.now(UTC) - timedelta(minutes=1))
        )
    quota = (await key(admin))["models"][0]["quota"]
    assert quota["requests_left"] == 1000 and quota["runs_out_at"] is None
    async with sessions.begin() as session:  # another key
        await session.execute(update(ProviderCredential).values(created_at=func.now()))
    replaced = await key(admin)
    assert replaced["models"][0]["quota"] is None and replaced["calls"] == 0


async def test_limits_are_read_from_streams_and_refusals(
    admin: httpx.AsyncClient, platform: Platform
) -> None:
    stream = Events("Hello").response()
    stream.headers["x-ratelimit-remaining-requests"] = "7"
    platform.on(PRIMARY, stream)
    await admin.post(STREAM, json={"message": "Hi"})
    assert (await key(admin))["models"][0]["quota"]["requests_left"] == 7
    platform.on(PRIMARY, failure(429, x_ratelimit_remaining_requests="0", x_ratelimit_reset_requests="1h"))
    platform.on(BACKUP, answer("Yes."))
    await admin.post(ASK, json={"message": "Hi"})
    quota = (await key(admin))["models"][0]["quota"]
    assert quota["requests_left"] == 0 and quota["runs_out_at"] is not None


async def test_credit_runs_down(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform, sessions: SessionFactory
) -> None:
    platform.on(PRIMARY, answer("Yes."))
    await admin.post(ASK, json={"message": "Hi"})
    first = await key(admin)
    assert first["credit"] is None
    address = f"{KEYS}/{first['provider_id']}/credit"
    assert (await user.put(address, json={"amount": "5", "currency": "INR"})).status_code == 403
    assert (await admin.put(address, json={"amount": "5", "currency": None})).status_code == 422
    assert (await admin.put(address, json={"amount": "1.00", "currency": "INR"})).status_code == 200
    credit = (await key(admin))["credit"]
    assert float(credit["left"]) == 1.0  # what was spent before does not count
    await admin.post(ASK, json={"message": "Hi"})
    credit = (await key(admin))["credit"]
    assert float(credit["spent"]) == 0.2 and float(credit["left"]) == 0.8
    # 0.4 a day so far, so 0.8 lasts two days.
    left = datetime.fromisoformat(credit["runs_out_at"]) - datetime.now(UTC)
    assert timedelta(hours=47) < left < timedelta(hours=49)

    await admin.put(address, json={"amount": "10", "currency": "USD"})
    credit = (await key(admin))["credit"]
    assert credit["left"] is None  # without an exchange rate nobody knows
    await admin.patch("/api/v1/settings", json={"usd_to_inr_rate": "80"})
    assert float((await key(admin))["credit"]["left"]) == 10
    await admin.put(address, json={"amount": None, "currency": None})
    assert (await key(admin))["credit"] is None


async def test_a_budget_says_when_it_is_gone(admin: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, answer("Yes."))

    async def status(amount: str) -> dict[str, Any]:
        limits = [{"scope": "GLOBAL", "period": "MONTHLY", "amount": amount}]
        saved = await admin.put("/api/v1/budgets", json={"limits": limits})
        return dict(saved.json()["limits"][0]["status"])

    assert (await status("500"))["runs_out_at"] is None  # nothing was spent
    assert (await admin.post(ASK, json={"message": "Hi"})).status_code == 200
    assert (await status("500"))["runs_out_at"] is None  # it lasts longer than the month
    gone = await status("0.20")
    assert float(gone["used"]) == 0.22 and gone["state"] == "EXHAUSTED" and gone["runs_out_at"]


async def test_provider_without_a_key_is_left_out(admin: httpx.AsyncClient, platform: Platform) -> None:
    async with platform.sessions.begin() as session:
        provider = (await session.scalars(select(Provider).where(Provider.name == "Backup"))).one()
        await session.execute(
            update(ProviderCredential)
            .where(ProviderCredential.provider_id == provider.id)
            .values(status="REVOKED", ciphertext=None, nonce=None, wrapped_key=None, wrap_nonce=None)
        )
    assert [one["provider_name"] for one in (await admin.get(KEYS)).json()["keys"]] == ["Primary"]
    refused = await admin.put(f"{KEYS}/{provider.id}/credit", json={"amount": "5", "currency": "INR"})
    assert refused.json()["error"]["code"] == "not_configured"
    async with platform.sessions() as session:
        assert (await session.scalars(select(UsageRecord))).all() == []
