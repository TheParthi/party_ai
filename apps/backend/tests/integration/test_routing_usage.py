"""Route administration, usage queries, and the whole product flow from an empty database."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx
import respx
from fastapi import FastAPI

from tests.conftest import PASSWORD, http_client, sign_in
from tests.integration.ai_support import ASK, BACKUP, PRIMARY, Platform, answer, failure

ROUTE = "/api/v1/routing/GENERAL_TEXT"


def route_body(platform: Platform, *urls: str, **values: Any) -> dict[str, Any]:
    return {"is_enabled": True, "model_ids": [str(platform.models[url].id) for url in urls], **values}


async def test_changing_the_route_changes_who_answers(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer("one"))
    platform.on(BACKUP, answer("two"))
    assert (await user.post(ASK, json={"message": "hi"})).json()["answer"] == "one"
    swapped = await admin.put(ROUTE, json=route_body(platform, BACKUP, PRIMARY))
    assert [t["priority"] for t in swapped.json()["targets"]] == [1, 2]
    body = (await user.post(ASK, json={"message": "hi"})).json()
    assert (body["answer"], body["used_fallback"]) == ("two", False)
    off = await admin.put(ROUTE, json={**route_body(platform, BACKUP), "is_enabled": False})
    assert off.json()["is_enabled"] is False
    assert (await user.post(ASK, json={"message": "hi"})).status_code == 503


async def test_route_retries_override_the_default(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    primary = platform.on(PRIMARY, failure(503))
    await admin.put(ROUTE, json=route_body(platform, PRIMARY, max_retries=0, timeout_seconds=5))
    assert (await user.post(ASK, json={"message": "hi"})).status_code == 503
    assert primary.call_count == 1


async def test_routes_are_checked_before_saving(admin: httpx.AsyncClient, platform: Platform) -> None:
    refused = [
        {"is_enabled": True, "model_ids": []},
        {"is_enabled": True, "model_ids": [str(uuid.uuid4())]},
        route_body(platform, PRIMARY, PRIMARY),
        route_body(platform, PRIMARY, timeout_seconds=0),
        route_body(platform, PRIMARY, required_capabilities=["IMAGE_INPUT"]),
    ]
    for body in refused:
        assert (await admin.put(ROUTE, json=body)).status_code == 422, body
    await platform.edit_model(BACKUP, is_enabled=False)
    response = await admin.put(ROUTE, json=route_body(platform, PRIMARY, BACKUP))
    assert response.json()["error"]["details"] == [
        {"field": "model_ids.1", "message": "Backup model: It is turned off."}
    ]
    routes = {r["task_type"]: r for r in (await admin.get("/api/v1/routing")).json()}
    targets = routes["GENERAL_TEXT"]["targets"]
    assert [t["problem"] for t in targets] == [None, "It is turned off."]


async def test_later_task_types_can_be_prepared_but_not_enabled(
    admin: httpx.AsyncClient, platform: Platform
) -> None:
    routes = {r["task_type"]: r["is_available"] for r in (await admin.get("/api/v1/routing")).json()}
    assert routes == {
        "GENERAL_TEXT": True,
        "CODING": True,
        "IMAGE": True,
        "MEETING_STT": False,
        "RESUME": False,
    }
    path, body = "/api/v1/routing/RESUME", route_body(platform, PRIMARY)
    response = await admin.put(path, json=body)
    assert response.json()["error"]["code"] == "task_not_available"
    assert (await admin.put(path, json={**body, "is_enabled": False})).status_code == 200


async def test_image_route_takes_only_models_that_see(admin: httpx.AsyncClient, platform: Platform) -> None:
    path = "/api/v1/routing/IMAGE"
    refused = await admin.put(path, json=route_body(platform, PRIMARY))
    assert refused.status_code == 422
    await platform.edit_model(PRIMARY, supports_image_input=True)
    assert (await admin.put(path, json=route_body(platform, PRIMARY))).status_code == 200


async def test_routing_and_usage_need_an_administrator(user: httpx.AsyncClient) -> None:
    for method, path in (
        ("GET", "/api/v1/routing"),
        ("PUT", ROUTE),
        ("GET", "/api/v1/usage"),
        ("GET", "/api/v1/usage/summary"),
        ("POST", "/api/v1/system/ai/enable"),
    ):
        body = {"is_enabled": False, "model_ids": []} if method == "PUT" else None
        assert (await user.request(method, path, json=body)).status_code == 403


async def test_usage_can_be_filtered_and_summarized(
    admin: httpx.AsyncClient, user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer(), answer(), failure(400, "content_policy_violation"))
    platform.on(BACKUP, answer())
    for http in (user, admin, user):
        await http.post(ASK, json={"message": "hi"})
    await admin.put(ROUTE, json=route_body(platform, BACKUP))
    await user.post(ASK, json={"message": "hi"})

    async def count(**params: Any) -> int:
        response = await admin.get("/api/v1/usage", params=params)
        assert response.status_code == 200, response.text
        return int(response.json()["total"])

    me = (await user.get("/api/v1/auth/me")).json()["id"]
    primary = platform.models[PRIMARY]
    now = datetime.now(UTC)
    assert await count() == 4
    assert await count(user_id=me) == 3
    assert await count(provider_id=str(primary.provider_id)) == 3
    assert await count(model_id=str(primary.id), status="FAILED") == 1
    assert await count(task_type="GENERAL_TEXT") == 4 and await count(task_type="CODING") == 0
    assert await count(until=(now - timedelta(hours=1)).isoformat()) == 0
    backwards = {"since": now.isoformat(), "until": (now - timedelta(days=1)).isoformat()}
    assert (await admin.get("/api/v1/usage", params=backwards)).status_code == 422

    summary = (await admin.get("/api/v1/usage/summary")).json()
    totals = summary["totals"]
    assert (totals["requests"], totals["succeeded"], totals["failed"]) == (4, 3, 1)
    assert totals["total_tokens"] == 450 and Decimal(totals["estimated_cost"]) == Decimal("0.6")
    assert {g["name"]: g["totals"]["requests"] for g in summary["by_provider"]} == {"Primary": 3, "Backup": 1}
    assert {g["name"]: g["totals"]["succeeded"] for g in summary["by_user"]} == {
        "user@example.com": 2,
        "admin@example.com": 1,
    }
    assert len(summary["by_model"]) == 2
    assert sum(d["totals"]["requests"] for d in summary["by_day"]) == 4


@respx.mock
async def test_whole_flow_from_an_empty_platform(app: FastAPI, super_admin: httpx.AsyncClient) -> None:
    """The sixteen steps of the specification, through the public API only."""
    llm = "https://llm.test/v1"
    key = "sk-test-integration-key-9999"
    respx.get(f"{llm}/models").respond(json={"data": [{"id": "chat-a"}]})
    chat = respx.post(f"{llm}/chat/completions").mock(return_value=answer("It works.", (1000, 500)))
    admin = super_admin  # 1. signed in

    async def post(path: str, body: Any = None) -> Any:
        response = await admin.post(f"/api/v1{path}", json=body)
        assert response.is_success, response.text
        assert key not in response.text
        return response.json()

    new = {"name": "LLM", "provider_type": "openai_compatible", "base_url": llm}
    provider = f"/providers/{(await post('/providers', new))['id']}"  # 2
    await post(f"{provider}/credentials", {"api_key": key})  # 3 and 4
    assert (await post(f"{provider}/test"))["ok"] is True  # 5
    assert (await post(f"{provider}/enable"))["is_enabled"] is True  # 6
    model = await post(  # 7
        "/models",
        {
            "provider_id": provider.split("/")[-1],
            "model_identifier": "chat-a",
            "display_name": "Chat A",
            "input_price_per_million": "10",
            "output_price_per_million": "20",
            "price_currency": "INR",
        },
    )
    assert model["availability"] == "AVAILABLE"
    await admin.patch(f"/api/v1/models/{model['id']}", json={"is_enabled": True})
    saved = await admin.put(ROUTE, json={"is_enabled": True, "model_ids": [model["id"]]})  # 8
    assert saved.status_code == 200
    await post("/users", {"email": "ana@example.com", "full_name": "Ana", "password": PASSWORD})

    async with http_client(app) as ana:
        await sign_in(ana, "ana@example.com")  # 9
        reply = (await ana.post(ASK, json={"message": "Does it work?"})).json()  # 10 to 12
        assert reply["answer"] == "It works." and reply["model"] == "Chat A"
        assert chat.calls.last.request.headers["authorization"] == f"Bearer {key}"
        conversation = await ana.get(f"/api/v1/conversations/{reply['conversation_id']}")  # 14
        assert [m["content"] for m in conversation.json()["messages"]] == ["Does it work?", "It works."]

    overview = (await admin.get("/api/v1/overview")).json()  # 13, 15 and 16
    assert overview["month"]["succeeded"] == 1 and overview["month"]["total_tokens"] == 1500
    assert Decimal(overview["month"]["estimated_cost"]) == Decimal("0.02")
    budget = overview["monthly_budget"]
    assert (Decimal(budget["used"]), Decimal(budget["reserved"])) == (Decimal("0.022"), 0)
    assert overview["active_models"] == 1 and overview["providers"]["enabled"] == 1
