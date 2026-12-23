"""The complete flow against real AI providers. Nothing here is simulated.

A provider is tested only when its credentials are in the environment, because a run spends real money
(a few short answers of at most 200 tokens each):

    LIVE_GEMINI_API_KEY      LIVE_GEMINI_MODEL      for example gemini-2.5-flash-lite
    LIVE_OPENAI_API_KEY      LIVE_OPENAI_MODEL
    LIVE_CLAUDE_API_KEY      LIVE_CLAUDE_MODEL      and the same with GROK, GROQ and OPENROUTER
    LIVE_COMPATIBLE_API_KEY  LIVE_COMPATIBLE_MODEL  LIVE_COMPATIBLE_URL   any OpenAI-compatible server

The picture tests also need LIVE_GEMINI_VISION=1, LIVE_OPENAI_VISION=1 or LIVE_COMPATIBLE_VISION=1, because
not every model accepts images. LIVE_TIMEOUT_SECONDS gives a slow local model more time than the usual 60.
"""

import os
from decimal import Decimal
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from tests.integration.ai_support import ASK, STREAM, parse_events
from tests.live import pictures

pytestmark = pytest.mark.live

PROVIDERS = {
    "gemini": "GEMINI",
    "openai": "OPENAI",
    "anthropic": "CLAUDE",
    "xai": "GROK",
    "groq": "GROQ",
    "openrouter": "OPENROUTER",
    "openai_compatible": "COMPATIBLE",
}
TIMEOUT = int(os.environ.get("LIVE_TIMEOUT_SECONDS", "60"))
REFUSED = {
    "anthropic": "sk-ant-not-valid-0000",
    "xai": "xai-not-valid-0000",
    "groq": "gsk_not-valid-0000",
} | {"openrouter": "sk-or-not-valid-0000"}


def configured(provider_type: str) -> dict[str, str]:
    prefix = f"LIVE_{PROVIDERS[provider_type]}_"
    needed = ["API_KEY", "MODEL"] + (["URL"] if provider_type == "openai_compatible" else [])
    values = {name: os.environ.get(prefix + name, "") for name in needed}
    if missing := [prefix + name for name, value in values.items() if not value]:
        pytest.skip(f"not configured: {', '.join(missing)}")
    return values


@pytest.mark.parametrize("provider_type", PROVIDERS)
async def test_complete_flow(app: FastAPI, super_admin: httpx.AsyncClient, provider_type: str) -> None:
    live = configured(provider_type)
    admin = super_admin

    async def call(method: str, path: str, body: Any = None, status: int = 200) -> Any:
        response = await admin.request(method, f"/api/v1{path}", json=body, timeout=90)
        assert response.status_code == status, response.text
        assert live["API_KEY"] not in response.text
        return response.json()

    await call("PATCH", "/settings", {"max_output_tokens": 200, "request_timeout_seconds": 60})
    provider = await call(
        "POST",
        "/providers",
        {"name": "Live", "provider_type": provider_type, "base_url": live.get("URL")},
        201,
    )
    path = f"/providers/{provider['id']}"

    # A key the provider refuses is recognised as exactly that.
    await call(
        "POST",
        f"{path}/credentials",
        {"api_key": REFUSED.get(provider_type, "sk-this-key-is-not-valid-0000")},
        201,
    )
    refused = await call("POST", f"{path}/test")
    assert (refused["ok"], refused["error_category"]) == (False, "INVALID_CREDENTIAL")

    await call("POST", f"{path}/credentials/rotate", {"api_key": live["API_KEY"]})
    assert (await call("POST", f"{path}/test"))["ok"] is True
    await call("POST", f"{path}/enable")
    offered = {m["identifier"] for m in await call("GET", f"{path}/available-models")}
    assert live["MODEL"] in offered

    model = await call(
        "POST",
        "/models",
        {
            "provider_id": provider["id"],
            "model_identifier": live["MODEL"],
            "display_name": "Live model",
            # Made-up prices: this checks the arithmetic, not the provider's price list.
            "input_price_per_million": "100",
            "output_price_per_million": "200",
            "price_currency": "INR",
        },
        201,
    )
    await call("PATCH", f"/models/{model['id']}", {"is_enabled": True})
    await call("PUT", "/routing/GENERAL_TEXT", {"is_enabled": True, "model_ids": [model["id"]]})

    first = (await admin.post(ASK, json={"message": "Say hello in one short sentence."}, timeout=90)).json()
    assert first["answer"].strip()
    assert first["tokens"]["source"] == "PROVIDER"
    assert first["tokens"]["input"] > 0 and first["tokens"]["output"] > 0
    expected = (Decimal(first["tokens"]["input"]) * 100 + Decimal(first["tokens"]["output"]) * 200) / 10**6
    assert abs(Decimal(first["cost"]["amount"]) - expected) <= Decimal("0.000001")

    follow_up = {"message": "Say it again, differently.", "conversation_id": first["conversation_id"]}
    response = await admin.post(STREAM, json=follow_up, timeout=90)
    assert response.status_code == 200, response.text
    events = parse_events(response.text)
    names = [name for name, _ in events]
    assert names[0] == "start" and names[-1] == "done" and "delta" in names
    assert events[-1][1]["tokens"]["source"] == "PROVIDER"
    # The second request carries the first exchange, so the provider counts more input.
    assert events[-1][1]["tokens"]["input"] > first["tokens"]["input"]

    conversation = await call("GET", f"/conversations/{first['conversation_id']}")
    assert [m["author"] for m in conversation["messages"]] == ["USER", "ASSISTANT"] * 2
    overview = await call("GET", "/overview")
    assert overview["month"]["succeeded"] == 2
    budget = overview["monthly_budget"]
    assert Decimal(budget["reserved"]) == 0 and Decimal(budget["used"]) > 0


async def set_up(admin: httpx.AsyncClient, provider_type: str, live: dict[str, str], **model: Any) -> None:
    """A provider with one enabled model that answers every kind of question."""

    async def call(method: str, path: str, body: Any = None) -> Any:
        response = await admin.request(method, f"/api/v1{path}", json=body, timeout=TIMEOUT + 30)
        assert response.status_code < 300, response.text
        return response.json()

    await call(
        "PATCH", "/settings", {"max_output_tokens": 400, "request_timeout_seconds": TIMEOUT, "max_retries": 0}
    )
    provider = await call(
        "POST", "/providers", {"name": "Live", "provider_type": provider_type, "base_url": live.get("URL")}
    )
    await call("POST", f"/providers/{provider['id']}/credentials", {"api_key": live["API_KEY"]})
    assert (await call("POST", f"/providers/{provider['id']}/test"))["ok"] is True
    await call("POST", f"/providers/{provider['id']}/enable")
    created = await call(
        "POST",
        "/models",
        {
            "provider_id": provider["id"],
            "model_identifier": live["MODEL"],
            "display_name": "Live model",
            **model,
        },
    )
    await call("PATCH", f"/models/{created['id']}", {"is_enabled": True})
    for route in await call("GET", "/routing"):
        if route["is_available"] and (route["task_type"] != "IMAGE" or model.get("supports_image_input")):
            await call(
                "PUT", f"/routing/{route['task_type']}", {"is_enabled": True, "model_ids": [created["id"]]}
            )


PICTURES = {
    "screenshot": ("DESCRIBE", "", pictures.screenshot, ["backup", "weekly", "photos"]),
    "error": ("ERROR", "", pictures.error, ["8080", "port"]),
    "diagram": ("DIAGRAM", "", pictures.diagram, ["browser", "server", "database"]),
    "chart": ("CHART", "", pictures.chart, ["mar", "80", "35"]),
    "mathematics": ("MATH", "", pictures.mathematics, ["3x", "5"]),
    "code": ("CODE", "", pictures.code, ["factorial", "return"]),
    "question": ("ASK", "Which month has the tallest bar? Answer with one word.", pictures.chart, ["mar"]),
    "text": ("EXTRACT_TEXT", "", pictures.error, ["port 8080 is already in use"]),
}


@pytest.mark.parametrize("provider_type", PROVIDERS)
async def test_pictures(app: FastAPI, super_admin: httpx.AsyncClient, provider_type: str) -> None:
    """The model has to report what is really in each picture."""
    live = configured(provider_type)
    if not os.environ.get(f"LIVE_{PROVIDERS[provider_type]}_VISION"):
        pytest.skip(f"not configured: LIVE_{PROVIDERS[provider_type]}_VISION")
    await set_up(super_admin, provider_type, live, supports_image_input=True)
    wrong = []
    for name, (action, message, draw, expected) in PICTURES.items():
        body = {"action": action, "message": message, "images": [{"data": draw(), "name": name}]}
        response = await super_admin.post("/api/v1/answer/image", json=body, timeout=TIMEOUT + 30)
        assert response.status_code == 200, response.text
        answer = response.json()
        print(f"\n=== {name} ({answer['latency_ms']} ms)\n{answer['answer']}")  # noqa: T201
        assert answer["tokens"]["source"] == "PROVIDER"
        if missing := [word for word in expected if word not in answer["answer"].lower()]:
            wrong.append((name, missing))
    assert not wrong


SUM = """def average(numbers):
    total = 0
    for number in numbers:
        total += number
    return total / len(numbers)

print(average([]))"""
TWO_SUM = (
    "Given an array of integers nums and an integer target, return the indices of the two numbers that add "
    "up to target. Exactly one solution exists."
)
CODING: dict[str, tuple[str, dict[str, Any], list[str]]] = {
    "solve": (
        "",
        {"action": "SOLVE", "message": TWO_SUM, "language": "Python"},
        ["def ", "return", "complexity"],
    ),
    "code only": (
        "",
        {"action": "SOLVE", "message": TWO_SUM, "language": "Java", "code_only": True},
        ["```java", "return"],
    ),
    "explain": ("", {"action": "EXPLAIN", "source": SUM, "level": "BEGINNER"}, ["average", "total"]),
    "debug": (
        "/debug",
        {"source": SUM, "error_output": "ZeroDivisionError: division by zero"},
        ["empty", "zero", "```"],
    ),
    "review": ("/review", {"source": SUM}, ["empty"]),
    "test cases": ("/test-cases", {"source": SUM, "language": "Python"}, ["average", "```"]),
}


@pytest.mark.parametrize("provider_type", PROVIDERS)
async def test_coding(app: FastAPI, super_admin: httpx.AsyncClient, provider_type: str) -> None:
    """Judges only what is certain. The answers are printed, so that a person can read them."""
    live = configured(provider_type)
    await set_up(super_admin, provider_type, live)
    changed = await super_admin.patch("/api/v1/settings", json={"coding_max_output_tokens": 1500})
    assert changed.status_code == 200, changed.text
    wrong = []
    for name, (path, given, expected) in CODING.items():
        body = {**given}
        if "source" in body:
            body["source"] = {"kind": "CODE", "text": body["source"]}
        response = await super_admin.post(f"/api/v1/answer/code{path}", json=body, timeout=TIMEOUT + 30)
        assert response.status_code == 200, f"{name}: {response.text}"
        answer = response.json()
        checks = answer.get("code_checks")
        summary = f"{name} ({answer['latency_ms']} ms, {answer['finish_reason']}, {checks})"
        print(f"\n=== {summary}\n{answer['answer']}")  # noqa: T201
        assert answer["tokens"]["source"] == "PROVIDER"
        if missing := [word for word in expected if word not in answer["answer"].lower()]:
            wrong.append((name, missing))
    assert not wrong
