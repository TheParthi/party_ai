from decimal import Decimal
from typing import Any

import httpx
import pytest
import respx

from tests.integration.test_providers import API, LLM, MODELS, create, error_code, with_key

GOOGLE = "https://generativelanguage.googleapis.com/v1beta"


async def add_model(http: httpx.AsyncClient, provider_id: str, name: str = "chat-a", **values: Any) -> Any:
    body = {"provider_id": provider_id, "model_identifier": name, "display_name": name.title(), **values}
    return await http.post(f"{API}/models", json=body)


@respx.mock
async def test_discovery_lists_what_the_key_can_use(admin: httpx.AsyncClient) -> None:
    provider_id = await with_key(admin)
    respx.get(f"{LLM}/models").respond(json=MODELS)
    await add_model(admin, provider_id)
    found = (await admin.get(f"{API}/providers/{provider_id}/available-models")).json()
    assert [(m["identifier"], m["already_added"]) for m in found] == [("chat-a", True), ("chat-b", False)]
    assert found[0]["context_window"] is None  # this API does not report it


@respx.mock
async def test_discovery_failure_is_explained(admin: httpx.AsyncClient) -> None:
    provider_id = await with_key(admin)
    respx.get(f"{LLM}/models").respond(401, json={})
    response = await admin.get(f"{API}/providers/{provider_id}/available-models")
    assert (response.status_code, error_code(response)) == (502, "provider_error")


async def test_a_typed_name_is_not_available_until_the_provider_confirms_it(admin: httpx.AsyncClient) -> None:
    provider_id = (await create(admin))["id"]
    model = (await add_model(admin, provider_id)).json()
    assert (model["availability"], model["is_enabled"]) == ("UNVALIDATED", False)
    enabled = await admin.patch(f"{API}/models/{model['id']}", json={"is_enabled": True})
    assert (enabled.status_code, error_code(enabled)) == (409, "not_validated")
    assert error_code(await admin.post(f"{API}/models/{model['id']}/validate")) == "not_configured"


@respx.mock
async def test_validation_enables_real_models_and_disables_missing_ones(admin: httpx.AsyncClient) -> None:
    provider_id = await with_key(admin)
    route = respx.get(f"{LLM}/models").respond(json=MODELS)
    missing = (await add_model(admin, provider_id, "no-such-model")).json()
    assert (missing["availability"], missing["last_validation_error"]) == ("UNAVAILABLE", "UNSUPPORTED_MODEL")
    model = (await add_model(admin, provider_id)).json()
    assert model["availability"] == "AVAILABLE" and model["last_validated_at"]
    path = f"{API}/models/{model['id']}"
    assert (await admin.patch(path, json={"is_enabled": True})).json()["is_enabled"] is True

    route.respond(503)  # an outage says nothing about the model
    checked = (await admin.post(f"{path}/validate")).json()
    assert (checked["availability"], checked["is_enabled"]) == ("AVAILABLE", True)
    assert checked["last_validation_error"] == "PROVIDER_UNAVAILABLE"

    route.respond(json={"data": []})  # the provider has withdrawn it
    gone = (await admin.post(f"{path}/validate")).json()
    assert (gone["availability"], gone["is_enabled"]) == ("UNAVAILABLE", False)


@respx.mock
async def test_limits_reported_by_the_provider_are_marked_verified(admin: httpx.AsyncClient) -> None:
    provider = await create(admin, "Gemini", provider_type="gemini", base_url=None)
    await admin.post(
        f"{API}/providers/{provider['id']}/credentials", json={"api_key": "test-gemini-key-1234"}
    )
    respx.get(f"{GOOGLE}/models/chat-a").respond(
        json={
            "name": "models/chat-a",
            "inputTokenLimit": 1000,
            "outputTokenLimit": 200,
            "supportedGenerationMethods": ["generateContent"],
        }
    )
    model = (await add_model(admin, provider["id"])).json()
    assert (model["context_window"], model["max_output_tokens"]) == (1000, 200)
    assert model["limits_verified"] and model["config_source"] == "PROVIDER_DISCOVERY"
    edited = await admin.patch(f"{API}/models/{model['id']}", json={"context_window": 5000})
    assert (edited.json()["limits_verified"], edited.json()["config_source"]) == (False, "MANUAL")


async def test_prices_are_unknown_until_entered_and_unverified_until_sourced(
    admin: httpx.AsyncClient,
) -> None:
    provider_id = (await create(admin))["id"]
    model = (await add_model(admin, provider_id)).json()
    assert model["input_price_per_million"] is None and model["price_verified"] is False
    path = f"{API}/models/{model['id']}"
    assert (await admin.patch(path, json={"input_price_per_million": "0.1"})).status_code == 422
    prices = {"input_price_per_million": "0.1", "output_price_per_million": "0.4", "price_currency": "USD"}
    priced = (await admin.patch(path, json=prices)).json()
    assert Decimal(priced["output_price_per_million"]) == Decimal("0.4") and not priced["price_verified"]
    assert (await admin.patch(path, json={"price_verified": True})).status_code == 422
    source = {"price_verified": True, "price_source": "https://llm.test/pricing"}
    assert (await admin.patch(path, json=source)).json()["price_verified"] is True
    raised = await admin.patch(path, json={"output_price_per_million": "0.5"})
    assert raised.json()["price_verified"] is False  # the confirmation was for the old price
    cleared = await admin.patch(path, json=dict.fromkeys(prices))
    assert cleared.json()["price_currency"] is None


@pytest.mark.parametrize(
    "values",
    [
        {"model_identifier": "../admin"},
        {"model_identifier": "a b"},
        {"context_window": 0},
        {"input_price_per_million": "-1"},
        {"is_enabled": True},
    ],
)
async def test_invalid_models_are_refused(admin: httpx.AsyncClient, values: dict[str, Any]) -> None:
    provider_id = (await create(admin))["id"]
    name = values.pop("model_identifier", "chat-a")
    assert (await add_model(admin, provider_id, name, **values)).status_code == 422


async def test_duplicate_models_and_empty_updates_are_refused(admin: httpx.AsyncClient) -> None:
    provider_id = (await create(admin))["id"]
    model = (await add_model(admin, provider_id)).json()
    assert error_code(await add_model(admin, provider_id)) == "model_exists"
    assert (await admin.patch(f"{API}/models/{model['id']}", json={})).status_code == 422
