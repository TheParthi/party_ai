import asyncio
import json
import time
from collections.abc import Awaitable, Callable
from decimal import Decimal
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from tests.integration.ai_support import (
    ASK,
    BACKUP,
    PRIMARY,
    STREAM,
    Events,
    Platform,
    answer,
    failure,
    parse_events,
)

QUESTION = {"message": "Why is the sky blue?"}


async def test_stream_events_and_accounting(user: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, Events("Because ", "of ", "scattering.").response())
    response = await user.post(STREAM, json=QUESTION)
    assert response.headers["content-type"].startswith("text/event-stream")
    events = parse_events(response.text)
    assert [name for name, _ in events] == ["start", "delta", "delta", "delta", "done"]
    start, done = events[0][1], events[-1][1]
    assert start["provider"] == "Primary" and start["request_id"] == done["request_id"]
    assert "".join(data["text"] for name, data in events if name == "delta") == "Because of scattering."
    assert done["tokens"]["total"] == 150 and Decimal(done["cost"]["amount"]) == Decimal("0.2")
    assert start["conversation_id"] == done["conversation_id"]
    detail = (await user.get(f"/api/v1/conversations/{done['conversation_id']}")).json()
    assert [(m["content"], m["status"]) for m in detail["messages"]] == [
        ("Why is the sky blue?", "COMPLETE"),
        ("Because of scattering.", "COMPLETE"),
    ]
    usage = await platform.last_usage()
    assert usage.is_streamed and usage.status == "SUCCESS"
    assert await platform.reservations() == [("COMMITTED", Decimal("0.22"))]


async def test_the_stream_flag_on_the_plain_endpoint(user: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, Events("Hi").response())
    response = await user.post(ASK, json={**QUESTION, "stream": True})
    assert [name for name, _ in parse_events(response.text)] == ["start", "delta", "done"]


async def test_missing_token_counts_are_estimated_and_say_so(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, Events("Short answer.", tokens=None).response())
    done = parse_events((await user.post(STREAM, json=QUESTION)).text)[-1][1]
    assert done["tokens"]["source"] == "ESTIMATED" and done["tokens"]["output"] > 0
    assert done["cost"]["status"] == "ESTIMATED"


async def test_failure_before_any_text_is_an_http_error_or_a_fallback(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, failure(401, "invalid_api_key"))
    platform.on(BACKUP, Events("From backup").response(), failure(503))
    events = parse_events((await user.post(STREAM, json=QUESTION)).text)
    assert events[0][1]["used_fallback"] is True
    refused = await user.post(STREAM, json=QUESTION)
    assert (refused.status_code, refused.json()["error"]["code"]) == (503, "ai_busy")


async def test_failure_after_some_text_is_an_error_event(user: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(PRIMARY, Events("Because ", httpx.ReadError("gone")).response())
    backup = platform.on(BACKUP, Events("Other").response())
    events = parse_events((await user.post(STREAM, json=QUESTION)).text)
    assert [name for name, _ in events] == ["start", "delta", "error"]
    assert events[-1][1]["code"] == "ai_unavailable" and events[-1][1]["retryable"] is True
    assert backup.call_count == 0  # half an answer from one model must not continue with another
    usage = await platform.last_usage()
    assert (usage.status, usage.error_category, usage.cost_status) == ("FAILED", "NETWORK", "UNAVAILABLE")
    assert usage.budget_charge > 0


async def test_a_stream_that_just_stops_is_not_a_complete_answer(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, Events("Because ", end=False).response())
    assert parse_events((await user.post(STREAM, json=QUESTION)).text)[-1][0] == "error"


async def test_models_without_streaming_are_skipped(user: httpx.AsyncClient, platform: Platform) -> None:
    await platform.edit_model(PRIMARY, supports_streaming=False)
    primary = platform.on(PRIMARY, failure(500))
    platform.on(BACKUP, Events("ok").response())
    assert parse_events((await user.post(STREAM, json=QUESTION)).text)[0][1]["provider"] == "Backup"
    assert primary.call_count == 0


class SlowEvents(Events):
    """Sends one piece at a time and waits to be told to continue."""

    def __init__(self) -> None:
        super().__init__("Because ")
        self.go_on = asyncio.Event()

    async def __aiter__(self) -> Any:
        yield self._event({"choices": [{"delta": {"content": "Because "}}]})
        await self.go_on.wait()
        self.sent += 1
        yield self._event({"choices": [{"delta": {"content": "of scattering."}}]})


async def eventually(read: Callable[[], Awaitable[Any]]) -> Any:
    """The accounting of an abandoned request finishes in the background."""
    for _ in range(250):
        if result := await read():
            return result
        await asyncio.sleep(0.02)
    raise AssertionError("Nothing was recorded within 5 seconds.")


async def call_directly(
    app: FastAPI, token: str, received: "asyncio.Queue[bytes]", hang_up: asyncio.Event
) -> None:
    """Speak ASGI to the application, to control exactly when the client disconnects."""
    body = json.dumps(QUESTION).encode()
    headers = {
        "authorization": token,
        "content-type": "application/json",
        "content-length": str(len(body)),
    }
    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": STREAM,
        "raw_path": STREAM.encode(),
        "query_string": b"",
        "headers": [(k.encode(), v.encode()) for k, v in headers.items()],
        "client": ("127.0.0.1", 1),
        "server": ("testserver", 80),
    }
    sent = False

    async def receive() -> dict[str, Any]:
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        await hang_up.wait()
        return {"type": "http.disconnect"}

    async def send(message: Any) -> None:
        if message["type"] == "http.response.body":
            await received.put(message["body"])

    await app(scope, receive, send)


async def test_text_is_sent_as_it_arrives_and_a_disconnect_stops_the_provider(
    app: FastAPI, user: httpx.AsyncClient, platform: Platform
) -> None:
    source = SlowEvents()
    platform.on(PRIMARY, source.response())
    received: asyncio.Queue[bytes] = asyncio.Queue()
    hang_up = asyncio.Event()
    call = asyncio.create_task(call_directly(app, user.headers["authorization"], received, hang_up))
    async with asyncio.timeout(10):
        assert b"event: start" in await received.get()
        assert b"Because " in await received.get()  # delivered while the provider is still working
        hang_up.set()
        await call
    assert source.closed and source.sent == 0
    records = await eventually(platform.usage)
    assert (records[0].status, records[0].error_category) == ("CANCELLED", "CLIENT_DISCONNECTED")
    assert records[0].token_source == "ESTIMATED" and records[0].budget_charge > 1
    status, committed = (await platform.reservations())[0]
    assert status == "COMMITTED" and committed == records[0].budget_charge

    async def conversations() -> Any:
        return (await user.get("/api/v1/conversations")).json()["items"]

    saved = await eventually(conversations)
    detail = (await user.get(f"/api/v1/conversations/{saved[0]['id']}")).json()
    assert detail["messages"][-1]["status"] == "INCOMPLETE"


async def test_a_silent_provider_times_out(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform
) -> None:
    await admin.patch("/api/v1/settings", json={"request_timeout_seconds": 1})
    source = SlowEvents()
    platform.on(PRIMARY, source.response())
    events = parse_events((await user.post(STREAM, json=QUESTION)).text)
    assert events[-1][0] == "error" and events[-1][1]["code"] == "ai_timeout"
    assert source.closed


async def test_a_silent_model_gives_way_to_the_next_one(
    user: httpx.AsyncClient, platform: Platform, monkeypatch: pytest.MonkeyPatch
) -> None:
    class Silent(Events):
        async def __aiter__(self) -> Any:
            await asyncio.sleep(30)
            yield b""

    monkeypatch.setattr("app.ai.router.FIRST_TEXT_SECONDS", 0.2)
    source = Silent()
    platform.on(PRIMARY, source.response())
    platform.on(BACKUP, Events("From backup").response())
    started = time.perf_counter()
    events = parse_events((await user.post(STREAM, json=QUESTION)).text)
    assert events[0][1]["provider"] == "Backup" and events[-1][0] == "done"
    assert time.perf_counter() - started < 5 and source.closed
    attempts = (await platform.last_usage()).attempts
    assert [a["error"] for a in attempts] == ["TIMEOUT", None]


async def test_a_model_that_has_begun_may_take_its_time(
    user: httpx.AsyncClient, platform: Platform, monkeypatch: pytest.MonkeyPatch
) -> None:
    class Slow(Events):
        async def __aiter__(self) -> Any:
            yield self._event({"choices": [{"delta": {"content": "Because "}}]})
            await asyncio.sleep(1)
            async for event in super().__aiter__():
                yield event

    monkeypatch.setattr("app.ai.router.FIRST_TEXT_SECONDS", 0.5)
    platform.on(PRIMARY, Slow("of scattering.").response())
    events = parse_events((await user.post(STREAM, json=QUESTION)).text)
    assert (events[0][1]["provider"], events[-1][0]) == ("Primary", "done")


async def test_regenerate_replaces_the_last_answer(user: httpx.AsyncClient, platform: Platform) -> None:
    platform.on(
        PRIMARY,
        answer("First."),
        answer("Second."),
        Events("Bet", "ter.").response(),
        failure(400, "content_policy_violation"),
    )
    one = (await user.post(ASK, json={"message": "One?"})).json()
    conversation = f"/api/v1/conversations/{one['conversation_id']}"
    await user.post(ASK, json={"message": "Two?", "conversation_id": one["conversation_id"]})

    events = parse_events((await user.post(f"{conversation}/regenerate")).text)
    assert "".join(data["text"] for name, data in events if name == "delta") == "Better."
    sent = json.loads(platform.mock.calls.last.request.content)["messages"]
    assert [m["content"] for m in sent[1:]] == ["One?", "First.", "Two?"]

    async def stored() -> list[tuple[int, str]]:
        return [(m["sequence"], m["content"]) for m in (await user.get(conversation)).json()["messages"]]

    expected = [(1, "One?"), (2, "First."), (3, "Two?"), (4, "Better.")]
    assert await stored() == expected
    # A failure keeps the answer that was there.
    assert (await user.post(f"{conversation}/regenerate")).status_code == 422
    assert await stored() == expected
    assert len(await platform.usage()) == 4


async def test_regenerate_needs_an_answer_of_ones_own(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform
) -> None:
    empty = (await user.post("/api/v1/conversations", json={})).json()
    path = f"/api/v1/conversations/{empty['id']}/regenerate"
    assert (await user.post(path)).status_code == 422
    assert (await admin.post(path)).status_code == 404
