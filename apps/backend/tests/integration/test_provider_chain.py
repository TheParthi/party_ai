"""One route over different companies: each fails in its own way and the last one answers.

The replies follow the formats of the real services. The services themselves are not called."""

import json
import time
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, select

from app.models import AiModel, ModelRoute, ModelRouteTarget, Provider
from app.models.enums import ConnectionStatus, Currency, ModelAvailability, TaskType
from tests.integration.ai_support import Platform, _nobody, parse_events
from tests.integration.test_images import ask as picture_question
from tests.integration.test_meeting import MEETING
from tests.integration.test_meeting import question as meeting_question

HOSTS = {
    "groq": "api.groq.com",
    "gemini": "generativelanguage.googleapis.com",
    "openrouter": "openrouter.ai",
    "anthropic": "api.anthropic.com",
}


def claude_stream(*pieces: str) -> httpx.Response:
    events: list[dict[str, Any]] = [
        {"type": "message_start", "message": {"usage": {"input_tokens": 100, "output_tokens": 1}}},
        *(
            {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": piece}}
            for piece in pieces
        ),
        {"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 50}},
        {"type": "message_stop"},
    ]
    body = "".join(f"event: {event['type']}\ndata: {json.dumps(event)}\n\n" for event in events)
    return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})


@pytest.fixture
async def chain(platform: Platform) -> dict[str, Any]:
    async with platform.sessions.begin() as session:
        routes = {
            task: (await session.scalars(select(ModelRoute).where(ModelRoute.task_type == task))).one()
            for task in (TaskType.GENERAL_TEXT, TaskType.IMAGE)
        }
        await session.execute(delete(ModelRouteTarget))
        for priority, kind in enumerate(HOSTS, start=1):
            provider = Provider(
                name=kind, provider_type=kind, is_enabled=True, connection_status=ConnectionStatus.HEALTHY
            )
            session.add(provider)
            await session.flush()
            session.add(platform.app.state.providers._seal(provider, f"test-key-of-{kind}-0000", _nobody()))
            model = AiModel(
                provider_id=provider.id,
                model_identifier=f"{kind}-model",
                display_name=kind,
                availability=ModelAvailability.AVAILABLE,
                is_enabled=True,
                supports_image_input=True,
                input_price_per_million=Decimal(0 if kind != "anthropic" else 1),
                output_price_per_million=Decimal(0 if kind != "anthropic" else 5),
                price_currency=Currency.USD,
                price_verified=True,
            )
            session.add(model)
            await session.flush()
            for route in routes.values():
                route.is_enabled = True
                session.add(ModelRouteTarget(route_id=route.id, model_id=model.id, priority=priority))
    replies = {
        "groq": httpx.Response(
            429, json={"error": {"code": "rate_limit_exceeded"}}, headers={"retry-after": "6"}
        ),
        "gemini": httpx.Response(429, json={"error": {"code": 429, "status": "RESOURCE_EXHAUSTED"}}),
        "openrouter": httpx.Response(429, json={"error": {"code": 429, "message": "free-models-per-day"}}),
        "anthropic": claude_stream("Two threads ", "wait."),
    }
    return {
        kind: platform.mock.post(host=host).mock(return_value=replies[kind]) for kind, host in HOSTS.items()
    }


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/v1/answer/text", {"message": "What is a deadlock?"}),
        ("/api/v1/answer/image", picture_question()),
        (MEETING, meeting_question()),
    ],
    ids=["text", "picture", "meeting"],
)
async def test_the_last_company_answers_at_once(
    user: httpx.AsyncClient, platform: Platform, chain: dict[str, Any], path: str, body: dict[str, Any]
) -> None:
    started = time.perf_counter()
    events = parse_events((await user.post(path, json={**body, "stream": True})).text)
    seconds = time.perf_counter() - started
    assert events[0][1]["provider"] == "anthropic" and events[-1][0] == "done"
    assert "".join(data["text"] for name, data in events if name == "delta") == "Two threads wait."
    usage = await platform.last_usage()
    assert [a["provider"] for a in usage.attempts] == list(HOSTS)
    assert [a["error"] for a in usage.attempts[:-1]] == ["RATE_LIMITED"] * 3
    assert [route.call_count for route in chain.values()] == [1, 1, 1, 1]
    assert seconds < 3, "three busy companies must not make the user wait"

    # The next question goes straight to the one that answered.
    chain["anthropic"].mock(return_value=claude_stream("Again."))
    await user.post(path, json={**body, "stream": True})
    assert [route.call_count for route in chain.values()] == [1, 1, 1, 2]
