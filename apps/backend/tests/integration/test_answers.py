"""Complete answers: routing, retry, fallback, errors, conversations and the kill switch."""

import asyncio
import json
import logging
import time
from decimal import Decimal

import httpx
import pytest
from sqlalchemy import update

from app.models import ModelRoute
from tests.integration.ai_support import ASK, BACKUP, KEYS, PRIMARY, Platform, answer, failure

QUESTION = {"message": "Explain Java dependency injection with an example."}


async def test_answer_is_complete_and_recorded(user: httpx.AsyncClient, platform: Platform) -> None:
    route = platform.on(PRIMARY, answer("Dependency injection means…"))
    body = (await user.post(ASK, json=QUESTION)).json()
    assert body["answer"] == "Dependency injection means…"
    assert (body["provider"], body["model"], body["used_fallback"]) == ("Primary", "Primary model", False)
    assert body["tokens"] == {"input": 100, "output": 50, "total": 150, "source": "PROVIDER"}
    assert (Decimal(body["cost"]["amount"]), body["cost"]["status"]) == (Decimal("0.2"), "CALCULATED")
    assert body["finish_reason"] == "stop" and body["conversation_id"] and body["message_id"]
    sent = route.calls.last.request
    assert sent.headers["authorization"] == f"Bearer {KEYS[PRIMARY]}"
    assert json.loads(sent.content)["messages"][-1] == {"role": "user", "content": QUESTION["message"]}

    usage = await platform.last_usage()
    assert (usage.status, usage.total_tokens, usage.cost_status) == ("SUCCESS", 150, "CALCULATED")
    assert (usage.estimated_cost, usage.budget_charge) == (Decimal("0.2"), Decimal("0.22"))
    assert str(usage.conversation_id) == body["conversation_id"]
    assert usage.latency_ms >= 0 and usage.error_category is None
    assert await platform.reservations() == [("COMMITTED", Decimal("0.22"))]


async def test_temporary_error_is_retried(user: httpx.AsyncClient, platform: Platform) -> None:
    primary = platform.on(PRIMARY, failure(503), answer())
    backup = platform.on(BACKUP, answer("from backup"))
    body = (await user.post(ASK, json=QUESTION)).json()
    assert (body["provider"], primary.call_count, backup.call_count) == ("Primary", 2, 0)
    attempts = (await platform.last_usage()).attempts
    assert [a["error"] for a in attempts] == ["PROVIDER_UNAVAILABLE", None]


async def test_the_last_model_gets_every_try(user: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, failure(401, "invalid_api_key"))
    backup = platform.on(BACKUP, failure(503), httpx.ConnectError("x"), answer("at last"))
    assert (await user.post(ASK, json=QUESTION)).json()["answer"] == "at last"
    assert backup.call_count == 3


async def test_a_number_of_tries_set_for_the_route_is_followed(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    async with platform.sessions.begin() as session:
        await session.execute(update(ModelRoute).values(max_retries=2))
    primary = platform.on(PRIMARY, failure(503), httpx.ConnectError("x"), answer())
    assert (await user.post(ASK, json=QUESTION)).json()["provider"] == "Primary"
    assert primary.call_count == 3


async def test_a_model_that_just_failed_goes_behind_the_others(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    primary = platform.on(PRIMARY, failure(429, "rate_limit_exceeded", retry_after="5"), answer("primary"))
    backup = platform.on(BACKUP, answer("backup"), answer("backup"), failure(401, "invalid_api_key"))
    for _ in range(2):
        assert (await user.post(ASK, json=QUESTION)).json()["answer"] == "backup"
    assert (primary.call_count, backup.call_count) == (1, 2)
    # It is still there when the others cannot answer, and then has its first place again.
    for _ in range(2):
        assert (await user.post(ASK, json=QUESTION)).json()["answer"] == "primary"
    assert (primary.call_count, backup.call_count) == (3, 3)


@pytest.mark.parametrize(
    ("reply", "calls", "category"),
    [
        (failure(503), 2, "PROVIDER_UNAVAILABLE"),
        (failure(401, "invalid_api_key"), 1, "INVALID_CREDENTIAL"),
        (failure(404, "model_not_found"), 1, "UNSUPPORTED_MODEL"),
        (failure(429, "insufficient_quota"), 1, "QUOTA_EXHAUSTED"),
        (failure(429, "rate_limit_exceeded", retry_after="3"), 1, "RATE_LIMITED"),
        (failure(429, "rate_limit_exceeded", retry_after="120"), 1, "RATE_LIMITED"),
        (httpx.ReadTimeout("slow"), 1, "TIMEOUT"),
        # Groq, when a question is longer than the free limit; and a model that cannot read a picture.
        (failure(413, "rate_limit_exceeded"), 1, "INVALID_REQUEST"),
        (failure(400, "invalid_request_error"), 1, "INVALID_REQUEST"),
    ],
)
async def test_fallback_answers_when_the_primary_cannot(
    user: httpx.AsyncClient, platform: Platform, reply: httpx.Response | Exception, calls: int, category: str
) -> None:
    primary = platform.on(PRIMARY, reply)
    platform.on(BACKUP, answer("from backup"))
    body = (await user.post(ASK, json=QUESTION)).json()
    assert (body["answer"], body["provider"], body["used_fallback"]) == ("from backup", "Backup", True)
    assert primary.call_count == calls
    usage = await platform.last_usage()
    assert usage.used_fallback and usage.status == "SUCCESS"
    assert usage.attempts[0]["error"] == category and usage.attempts[-1]["provider"] == "Backup"


@pytest.mark.parametrize(
    "reply",
    [failure(404, "model_not_found"), failure(401, "invalid_api_key"), failure(403)],
)
async def test_failures_that_trying_again_cannot_solve(
    user: httpx.AsyncClient, platform: Platform, reply: httpx.Response
) -> None:
    platform.on(PRIMARY, reply)
    platform.on(BACKUP, reply)
    response = await user.post(ASK, json=QUESTION)
    error = response.json()["error"]
    assert (response.status_code, error["code"]) == (503, "ai_needs_attention")
    assert "administrator" in error["message"] and "Try again" not in error["message"]


async def test_missing_credit_is_the_reason_that_is_told(user: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, failure(429, "insufficient_quota"))
    platform.on(BACKUP, failure(404, "model_not_found"))
    error = (await user.post(ASK, json=QUESTION)).json()["error"]
    assert error["code"] == "ai_no_credit" and "no credit" in error["message"]


async def test_a_busy_model_is_asked_again_when_no_other_one_can_answer(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    primary = platform.on(
        PRIMARY, failure(429, "rate_limit_exceeded", retry_after="0.3"), answer("after a moment")
    )
    backup = platform.on(BACKUP, failure(400, "invalid_request_error"))
    started = time.perf_counter()
    body = (await user.post(ASK, json=QUESTION)).json()
    assert body["answer"] == "after a moment" and time.perf_counter() - started >= 0.3
    assert (primary.call_count, backup.call_count) == (2, 1)
    usage = await platform.last_usage()
    assert [a["error"] for a in usage.attempts] == ["RATE_LIMITED", "INVALID_REQUEST", None]


@pytest.mark.parametrize(("wait", "calls"), [("0.1", 2), ("120", 1), (None, 1)])
async def test_a_busy_model_is_the_reason_before_missing_credit(
    user: httpx.AsyncClient, platform: Platform, wait: str | None, calls: int
) -> None:
    """Trying again helps the person who asks. Only an administrator can add credit."""
    headers = {"retry_after": wait} if wait else {}
    primary = platform.on(PRIMARY, failure(429, "rate_limit_exceeded", **headers))
    platform.on(BACKUP, failure(402, "insufficient_quota"))
    async with platform.sessions.begin() as session:
        await session.execute(update(ModelRoute).values(max_retries=0))
    response = await user.post(ASK, json=QUESTION)
    assert (response.status_code, response.json()["error"]["code"]) == (503, "ai_busy")
    assert primary.call_count == calls


@pytest.mark.parametrize(
    ("wait", "words"),
    [
        ("45", "in a moment"),
        ("870", "in about 15 minutes"),
        ("7300", "in about 3 hours"),
        (None, "in a moment"),
    ],
)
async def test_a_limit_that_lasts_says_for_how_long(
    user: httpx.AsyncClient, platform: Platform, wait: str | None, words: str
) -> None:
    headers = {"retry_after": wait} if wait else {}
    platform.on(PRIMARY, failure(429, "rate_limit_exceeded", **headers))
    platform.on(BACKUP, failure(402, "insufficient_quota"))
    error = (await user.post(ASK, json=QUESTION)).json()["error"]
    assert error["code"] == "ai_busy" and error["message"].endswith(f"Try again {words}.")


async def test_timeout_counts_the_whole_reservation_because_it_may_be_billed(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, httpx.ReadTimeout("slow"))
    platform.on(BACKUP, httpx.ReadTimeout("slow"))
    response = await user.post(ASK, json=QUESTION)
    assert (response.status_code, response.json()["error"]["code"]) == (504, "ai_timeout")
    usage = await platform.last_usage()
    assert (usage.status, usage.cost_status, usage.estimated_cost) == ("FAILED", "UNAVAILABLE", None)
    assert usage.budget_charge > 4  # twice 1,024 output tokens at INR 2,000 per million, plus the margin


async def test_both_models_down(user: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, failure(500))
    platform.on(BACKUP, failure(500))
    response = await user.post(ASK, json=QUESTION)
    assert (response.status_code, response.json()["error"]["code"]) == (503, "ai_busy")
    for internal in ("Primary", "Backup", "500", "primary-model"):
        assert internal not in response.json()["error"]["message"]
    usage = await platform.last_usage()
    assert (usage.status, usage.error_category) == ("FAILED", "PROVIDER_UNAVAILABLE")
    assert (usage.cost_status, usage.estimated_cost, usage.budget_charge) == ("NOT_CHARGED", 0, 0)
    assert await platform.reservations() == [("RELEASED", 0)]
    assert (await user.get("/api/v1/conversations")).json()["total"] == 0


async def test_refused_content_is_not_sent_to_the_fallback(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, failure(400, "content_policy_violation"))
    backup = platform.on(BACKUP, answer())
    response = await user.post(ASK, json=QUESTION)
    assert (response.status_code, response.json()["error"]["code"]) == (422, "content_blocked")
    assert backup.call_count == 0


async def test_empty_and_malformed_answers_use_the_fallback(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    strange = httpx.Response(200, json={"choices": ["not an object"]})
    platform.on(PRIMARY, answer(""), strange)
    platform.on(BACKUP, answer("from backup"))
    for _ in range(2):
        assert (await user.post(ASK, json=QUESTION)).json()["answer"] == "from backup"
    codes = [record.attempts[0]["provider_code"] for record in await platform.usage()]
    assert codes == ["empty_answer", "unexpected_format"]


async def test_disabled_or_incapable_models_are_never_used(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    primary = platform.on(PRIMARY, answer())
    platform.on(BACKUP, answer("from backup"))
    await platform.edit_model(PRIMARY, is_enabled=False)
    assert (await user.post(ASK, json=QUESTION)).json()["used_fallback"] is True
    await platform.edit_model(BACKUP, supports_text_output=False)
    response = await user.post(ASK, json=QUESTION)
    assert (response.status_code, response.json()["error"]["code"]) == (503, "no_model_available")
    assert primary.call_count == 0
    usage = await platform.last_usage()
    assert (usage.status, usage.cost_status, usage.provider_id) == ("REJECTED", "NOT_CHARGED", None)


async def test_unreadable_key_never_reaches_the_provider(user: httpx.AsyncClient, platform: Platform) -> None:
    route = platform.on(PRIMARY, answer())
    platform.on(BACKUP, answer())
    await platform.erase_keys()
    assert (await user.post(ASK, json=QUESTION)).status_code == 503
    assert route.call_count == 0
    usage = await platform.last_usage()
    assert (usage.cost_status, usage.budget_charge) == ("NOT_CHARGED", 0)


async def test_rejected_key_is_shown_to_administrators(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, failure(401, "invalid_api_key"))
    platform.on(BACKUP, answer())
    await user.post(ASK, json=QUESTION)
    health = {p["name"]: p for p in (await admin.get("/api/v1/overview")).json()["provider_health"]}
    assert health["Primary"]["connection_status"] == "FAILING"
    assert health["Primary"]["last_failure_category"] == "INVALID_CREDENTIAL"


async def test_kill_switch(user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform) -> None:
    route = platform.on(PRIMARY, answer())
    assert (await user.post("/api/v1/system/ai/disable")).status_code == 403
    assert (await admin.post("/api/v1/system/ai/disable")).json() == {"enabled": False}
    response = await user.post(ASK, json=QUESTION)
    assert (response.status_code, response.json()["error"]["code"]) == (503, "ai_disabled")
    assert route.call_count == 0
    assert (await admin.get("/api/v1/overview")).json()["ai_enabled"] is False
    await admin.post("/api/v1/system/ai/enable")
    assert (await user.post(ASK, json=QUESTION)).status_code == 200
    log = (await admin.get("/api/v1/audit-logs")).json()["items"]
    assert [e["action"] for e in log if e["action"].startswith("ai.")] == ["ai.enabled", "ai.disabled"]


async def test_request_limits(user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, answer())
    limits = {"max_message_chars": 100, "requests_per_minute": 3}
    assert (await admin.patch("/api/v1/settings", json=limits)).status_code == 200
    too_long = await user.post(ASK, json={"message": "x" * 101})
    assert (too_long.status_code, too_long.json()["error"]["code"]) == (422, "message_too_long")
    for bad in (
        {"message": "  "},
        {},
        {"message": "hi", "conversation_id": "x"},
        {"message": "hi", "model": "m"},
    ):
        assert (await user.post(ASK, json=bad)).status_code == 422
    assert [(await user.post(ASK, json={"message": "hi"})).status_code for _ in range(3)] == [200, 200, 429]
    assert (
        await httpx.AsyncClient(transport=user._transport, base_url="http://t").post(ASK)
    ).status_code == 401


async def test_conversation_is_remembered_and_bounded(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform
) -> None:
    route = platform.on(PRIMARY, answer("a1"), answer("a2"), answer("a3"))
    first = (await user.post(ASK, json={"message": "q1"})).json()
    conversation = {"conversation_id": first["conversation_id"]}
    await user.post(ASK, json={"message": "q2", **conversation})
    assert [m["content"] for m in json.loads(route.calls.last.request.content)["messages"][1:]] == [
        "q1",
        "a1",
        "q2",
    ]
    await admin.patch("/api/v1/settings", json={"max_history_messages": 2})
    await user.post(ASK, json={"message": "q3", **conversation})
    assert [m["content"] for m in json.loads(route.calls.last.request.content)["messages"][1:]] == [
        "q2",
        "a2",
        "q3",
    ]
    path = f"/api/v1/conversations/{first['conversation_id']}"
    detail = (await user.get(path)).json()
    assert detail["title"] == "q1" and detail["total_messages"] == 6
    assert [m["content"] for m in detail["messages"]] == ["q1", "a1", "q2", "a2", "q3", "a3"]
    page = (await user.get(path, params={"limit": 2, "offset": 2})).json()
    assert [m["content"] for m in page["messages"]] == ["q2", "a2"]


async def test_conversations_belong_to_their_owner(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer())
    conversation_id = (await user.post(ASK, json=QUESTION)).json()["conversation_id"]
    path = f"/api/v1/conversations/{conversation_id}"
    assert (await admin.get(path)).status_code == 404
    assert (await admin.delete(path)).status_code == 404
    stolen = await admin.post(ASK, json={"message": "hi", "conversation_id": conversation_id})
    assert stolen.status_code == 404
    assert (await admin.get("/api/v1/conversations")).json()["total"] == 0
    assert (await user.delete(path)).status_code == 204
    assert (await user.get(path)).status_code == 404
    kept = (await platform.usage())[0]
    assert kept.conversation_id is None and kept.total_tokens == 150


async def test_conversation_endpoints(user: httpx.AsyncClient) -> None:
    for title in ("One", "Two"):
        assert (await user.post("/api/v1/conversations", json={"title": title})).status_code == 201
    page = (await user.get("/api/v1/conversations", params={"limit": 1})).json()
    assert (page["total"], page["items"][0]["title"]) == (2, "Two")


async def test_simultaneous_messages_in_one_conversation_stay_in_order(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer())
    conversation_id = (await user.post("/api/v1/conversations", json={})).json()["id"]
    body = {"message": "hi", "conversation_id": conversation_id}
    responses = await asyncio.gather(*(user.post(ASK, json=body) for _ in range(5)))
    assert {r.status_code for r in responses} == {200}
    detail = (await user.get(f"/api/v1/conversations/{conversation_id}")).json()
    assert [m["sequence"] for m in detail["messages"]] == list(range(1, 11))
    assert [m["author"] for m in detail["messages"]] == ["USER", "ASSISTANT"] * 5


async def test_conversation_deleted_while_answering(user: httpx.AsyncClient, platform: Platform) -> None:
    conversation_id = (await user.post("/api/v1/conversations", json={})).json()["id"]

    async def delete_then_answer(_: httpx.Request) -> httpx.Response:
        await user.delete(f"/api/v1/conversations/{conversation_id}")
        return answer()

    platform.on(PRIMARY, delete_then_answer)
    body = (await user.post(ASK, json={"message": "hi", "conversation_id": conversation_id})).json()
    assert body["answer"] == "Hello there." and body["conversation_id"] is None
    assert (await platform.last_usage()).status == "SUCCESS"


async def test_message_text_and_keys_stay_out_of_the_logs(
    user: httpx.AsyncClient, platform: Platform, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    platform.on(PRIMARY, failure(500), answer("the private answer"))
    await user.post(ASK, json={"message": "my private question"})
    logs = "\n".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    assert "ai_request" in logs and "provider_call_failed" in logs
    for private in ("my private question", "the private answer", KEYS[PRIMARY]):
        assert private not in logs
