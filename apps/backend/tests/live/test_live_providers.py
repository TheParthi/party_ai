"""The complete flow against real AI providers. Nothing here is simulated.

A provider is tested only when its credentials are in the environment, because a run spends real money
(a few short answers of at most 200 tokens each):

    LIVE_GEMINI_API_KEY      LIVE_GEMINI_MODEL      for example gemini-2.5-flash-lite
    LIVE_OPENAI_API_KEY      LIVE_OPENAI_MODEL
    LIVE_COMPATIBLE_API_KEY  LIVE_COMPATIBLE_MODEL  LIVE_COMPATIBLE_URL   any OpenAI-compatible server
"""

import os
from decimal import Decimal
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from tests.integration.ai_support import ASK, STREAM, parse_events

pytestmark = pytest.mark.live

PROVIDERS = {"gemini": "GEMINI", "openai": "OPENAI", "openai_compatible": "COMPATIBLE"}
REFUSED = "sk-this-key-is-not-valid-0000"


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
    await call("POST", f"{path}/credentials", {"api_key": REFUSED}, 201)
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
