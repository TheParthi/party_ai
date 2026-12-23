import asyncio
import logging
from typing import Any

import httpx
import pytest
import respx
from sqlalchemy import select, text

from app.core.crypto import CredentialCipher
from app.db.session import SessionFactory
from app.models import ProviderCredential
from app.services.providers import ProviderService
from tests.conftest import make_settings

API = "/api/v1"
LLM = "https://llm.test/v1"
KEY = "sk-test-first-key-AAAA1111"
SECOND_KEY = "sk-test-second-key-BBBB2222"
MODELS = {"object": "list", "data": [{"id": "chat-a"}, {"id": "chat-b"}]}


async def create(http: httpx.AsyncClient, name: str = "My server", **values: Any) -> dict[str, Any]:
    body = {"name": name, "provider_type": "openai_compatible", "base_url": LLM, **values}
    response = await http.post(f"{API}/providers", json=body)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def with_key(http: httpx.AsyncClient, key: str = KEY) -> str:
    provider_id = str((await create(http))["id"])
    response = await http.post(f"{API}/providers/{provider_id}/credentials", json={"api_key": key})
    assert response.status_code == 201, response.text
    return provider_id


def error_code(response: httpx.Response) -> str:
    return str(response.json()["error"]["code"])


async def test_provider_types_describe_what_exists(admin: httpx.AsyncClient) -> None:
    types = {t["type"]: t for t in (await admin.get(f"{API}/provider-types")).json()}
    assert set(types) == {"gemini", "openai", "anthropic", "xai", "groq", "openrouter", "openai_compatible"}
    assert types["openai_compatible"]["default_base_url"] is None
    assert "IMAGE_INPUT" in types["gemini"]["capabilities"]


async def test_create_and_unconfigured_state(admin: httpx.AsyncClient) -> None:
    gemini = await create(admin, "Gemini", provider_type="gemini", base_url=None)
    assert gemini["configuration_status"] == "UNCONFIGURED"
    assert gemini["connection_status"] == "UNTESTED"
    assert gemini["is_enabled"] is False and gemini["credential"] is None
    path = f"{API}/providers/{gemini['id']}"
    for action in ("test", "enable"):
        response = await admin.post(f"{path}/{action}")
        assert (response.status_code, error_code(response)) == (409, "not_configured")
    assert error_code(await admin.get(f"{path}/available-models")) == "not_configured"


@pytest.mark.parametrize(
    "body",
    [
        {"name": "x", "provider_type": "unknown"},
        {"name": "x", "provider_type": "openai_compatible"},
        {"name": "x", "provider_type": "openai_compatible", "base_url": "not a url"},
        {"name": "x", "provider_type": "gemini", "base_url": "https://evil.example/v1"},
        {"name": " ", "provider_type": "gemini"},
        {"name": "x", "provider_type": "gemini", "is_enabled": True},
    ],
)
async def test_invalid_providers_are_refused(admin: httpx.AsyncClient, body: dict[str, Any]) -> None:
    assert (await admin.post(f"{API}/providers", json=body)).status_code == 422


async def test_names_are_unique(admin: httpx.AsyncClient) -> None:
    await create(admin)
    response = await admin.post(f"{API}/providers", json={"name": "My server", "provider_type": "gemini"})
    assert (response.status_code, error_code(response)) == (409, "name_in_use")


async def test_credential_is_encrypted_and_only_masked_afterwards(
    admin: httpx.AsyncClient, sessions: SessionFactory, app: Any
) -> None:
    provider_id = await with_key(admin)
    detail = await admin.get(f"{API}/providers/{provider_id}")
    assert detail.json()["credential"]["masked_hint"] == "••••1111"
    assert detail.json()["configuration_status"] == "CONFIGURED"
    assert KEY not in detail.text
    async with sessions() as session:
        stored = (await session.scalars(select(ProviderCredential))).one()
        dump = str((await session.execute(text("SELECT c::text FROM provider_credentials c"))).all())
    assert KEY not in dump and KEY.encode().hex() not in dump
    assert app.state.providers.open_credential(stored) == KEY
    again = await admin.post(f"{API}/providers/{provider_id}/credentials", json={"api_key": SECOND_KEY})
    assert (again.status_code, error_code(again)) == (409, "credential_exists")


@pytest.mark.parametrize("key", ["short", "has a space in it", "x" * 600, "ключ-ключ-ключ"])
async def test_malformed_keys_are_refused_without_echo(admin: httpx.AsyncClient, key: str) -> None:
    provider_id = (await create(admin))["id"]
    response = await admin.post(f"{API}/providers/{provider_id}/credentials", json={"api_key": key})
    assert response.status_code == 422
    assert key not in response.text


async def test_key_format_is_checked_per_provider(admin: httpx.AsyncClient) -> None:
    provider_id = (await create(admin, "OpenAI", provider_type="openai", base_url=None))["id"]
    response = await admin.post(f"{API}/providers/{provider_id}/credentials", json={"api_key": "not-openai"})
    assert error_code(response) == "invalid_key_format"


@respx.mock
async def test_connection_test_then_enable_then_disable(admin: httpx.AsyncClient) -> None:
    provider_id = await with_key(admin)
    path = f"{API}/providers/{provider_id}"
    assert error_code(await admin.post(f"{path}/enable")) == "not_tested"
    route = respx.get(f"{LLM}/models").respond(json=MODELS)
    result = (await admin.post(f"{path}/test")).json()
    assert result["ok"] is True and result["latency_ms"] >= 0
    assert route.calls.last.request.headers["authorization"] == f"Bearer {KEY}"
    enabled = (await admin.post(f"{path}/enable")).json()
    assert enabled["is_enabled"] and enabled["connection_status"] == "HEALTHY"
    assert enabled["last_success_at"] and enabled["credential"]["last_success_at"]
    assert (await admin.post(f"{path}/disable")).json()["is_enabled"] is False


@pytest.mark.parametrize(
    ("mock", "category"),
    [
        ({"return_value": httpx.Response(401, json={})}, "INVALID_CREDENTIAL"),
        ({"return_value": httpx.Response(403, json={})}, "UNAUTHORIZED"),
        ({"return_value": httpx.Response(429, json={})}, "RATE_LIMITED"),
        ({"return_value": httpx.Response(503)}, "PROVIDER_UNAVAILABLE"),
        ({"side_effect": httpx.ConnectError("refused")}, "NETWORK"),
        ({"side_effect": httpx.ReadTimeout("slow")}, "TIMEOUT"),
        ({"return_value": httpx.Response(200, text="<html>")}, "UNKNOWN"),
    ],
)
@respx.mock
async def test_failed_tests_say_why(admin: httpx.AsyncClient, mock: dict[str, Any], category: str) -> None:
    provider_id = await with_key(admin)
    respx.get(f"{LLM}/models").mock(**mock)
    result = (await admin.post(f"{API}/providers/{provider_id}/test")).json()
    assert (result["ok"], result["error_category"]) == (False, category)
    assert result["message"]
    detail = (await admin.get(f"{API}/providers/{provider_id}")).json()
    assert (detail["connection_status"], detail["last_failure_category"]) == ("FAILING", category)
    assert detail["credential"]["last_failure_category"] == category


@respx.mock
async def test_replacing_a_key_turns_the_provider_off_until_tested(
    admin: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    provider_id = await with_key(admin)
    path = f"{API}/providers/{provider_id}"
    route = respx.get(f"{LLM}/models").respond(json=MODELS)
    await admin.post(f"{path}/test")
    await admin.post(f"{path}/enable")
    replaced = (await admin.patch(f"{path}/credentials", json={"api_key": SECOND_KEY})).json()
    assert (replaced["is_enabled"], replaced["connection_status"]) == (False, "UNTESTED")
    assert replaced["credential"]["masked_hint"] == "••••2222"
    await admin.post(f"{path}/test")
    assert route.calls.last.request.headers["authorization"] == f"Bearer {SECOND_KEY}"
    history = (await admin.get(path)).json()["credential_history"]
    assert [c["status"] for c in history] == ["ACTIVE", "REPLACED"]
    async with sessions() as session:
        old = (
            await session.scalars(select(ProviderCredential).where(ProviderCredential.status == "REPLACED"))
        ).one()
    assert old.ciphertext is None and old.wrapped_key is None  # the old key is gone, not just hidden


@respx.mock
async def test_rotation_keeps_the_working_key_when_the_new_one_fails(admin: httpx.AsyncClient) -> None:
    provider_id = await with_key(admin)
    path = f"{API}/providers/{provider_id}"

    def reply(request: httpx.Request) -> httpx.Response:
        good = request.headers["authorization"] in {f"Bearer {KEY}", f"Bearer {SECOND_KEY}"}
        return httpx.Response(200, json=MODELS) if good else httpx.Response(401, json={})

    respx.get(f"{LLM}/models").mock(side_effect=reply)
    await admin.post(f"{path}/test")
    await admin.post(f"{path}/enable")
    bad = (await admin.post(f"{path}/credentials/rotate", json={"api_key": "sk-test-wrong-key-CC"})).json()
    assert (bad["test"]["ok"], bad["test"]["error_category"]) == (False, "INVALID_CREDENTIAL")
    assert bad["provider"]["is_enabled"] and bad["provider"]["connection_status"] == "HEALTHY"
    assert bad["provider"]["credential"]["masked_hint"] == "••••1111"
    good = (await admin.post(f"{path}/credentials/rotate", json={"api_key": SECOND_KEY})).json()
    assert good["test"]["ok"] and good["provider"]["is_enabled"]
    assert good["provider"]["credential"]["masked_hint"] == "••••2222"


@respx.mock
async def test_revoking_erases_the_key_and_disables_the_provider(
    admin: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    provider_id = await with_key(admin)
    path = f"{API}/providers/{provider_id}"
    respx.get(f"{LLM}/models").respond(json=MODELS)
    await admin.post(f"{path}/test")
    await admin.post(f"{path}/enable")
    revoked = (await admin.delete(f"{path}/credentials")).json()
    assert (revoked["configuration_status"], revoked["is_enabled"]) == ("UNCONFIGURED", False)
    async with sessions() as session:
        row = (await session.scalars(select(ProviderCredential))).one()
    assert (row.status.value, row.ciphertext, row.key_id) == ("REVOKED", None, None)
    assert error_code(await admin.delete(f"{path}/credentials")) == "not_configured"
    added = await admin.post(f"{path}/credentials", json={"api_key": SECOND_KEY})
    assert added.status_code == 201


async def test_address_cannot_change_while_a_key_is_stored(admin: httpx.AsyncClient) -> None:
    provider_id = await with_key(admin)
    path = f"{API}/providers/{provider_id}"
    response = await admin.patch(path, json={"base_url": "https://attacker.example/v1"})
    assert (response.status_code, error_code(response)) == (409, "credential_in_use")
    await admin.delete(f"{path}/credentials")
    moved = await admin.patch(path, json={"base_url": "https://new.test/v1", "name": "Renamed"})
    assert (moved.json()["base_url"], moved.json()["name"]) == ("https://new.test/v1", "Renamed")


async def test_simultaneous_adds_leave_one_active_key(
    admin: httpx.AsyncClient, sessions: SessionFactory
) -> None:
    path = f"{API}/providers/{(await create(admin))['id']}/credentials"
    keys = [KEY, SECOND_KEY, "sk-test-third-key-CCCC3333"]
    responses = await asyncio.gather(*(admin.post(path, json={"api_key": key}) for key in keys))
    assert sorted(r.status_code for r in responses) == [201, 409, 409]


async def test_missing_encryption_key_fails_closed(
    admin: httpx.AsyncClient, app: Any, monkeypatch: pytest.MonkeyPatch, sessions: SessionFactory
) -> None:
    provider_id = (await create(admin))["id"]
    service: ProviderService = app.state.providers
    monkeypatch.setattr(
        service, "cipher", CredentialCipher.from_settings(make_settings(credential_encryption_keys=""))
    )
    response = await admin.post(f"{API}/providers/{provider_id}/credentials", json={"api_key": KEY})
    assert (response.status_code, error_code(response)) == (503, "encryption_unavailable")
    async with sessions() as session:
        assert (await session.scalars(select(ProviderCredential))).all() == []


async def test_only_administrators_reach_provider_endpoints(
    user: httpx.AsyncClient, client: httpx.AsyncClient, admin: httpx.AsyncClient
) -> None:
    provider_id = await with_key(admin)
    path = f"{API}/providers/{provider_id}"
    key = {"api_key": SECOND_KEY}
    calls: list[tuple[str, str, dict[str, Any] | None]] = [
        ("GET", f"{API}/provider-types", None),
        ("GET", f"{API}/providers", None),
        ("POST", f"{API}/providers", {"name": "x", "provider_type": "gemini"}),
        ("GET", path, None),
        ("PATCH", path, {"name": "x"}),
        ("POST", f"{path}/test", None),
        ("POST", f"{path}/enable", None),
        ("POST", f"{path}/disable", None),
        ("GET", f"{path}/available-models", None),
        ("POST", f"{path}/credentials", key),
        ("PATCH", f"{path}/credentials", key),
        ("POST", f"{path}/credentials/rotate", key),
        ("DELETE", f"{path}/credentials", None),
        ("GET", f"{API}/models", None),
        ("POST", f"{API}/models", {"provider_id": provider_id, "model_identifier": "a", "display_name": "a"}),
        ("PATCH", f"{API}/models/{provider_id}", {"is_enabled": True}),
        ("POST", f"{API}/models/{provider_id}/validate", None),
    ]
    for method, url, body in calls:
        assert (await user.request(method, url, json=body)).status_code == 403, f"{method} {url}"
        assert (await client.request(method, url, json=body)).status_code == 401, f"{method} {url}"


@respx.mock
async def test_keys_never_leak_through_responses_logs_or_audit(
    admin: httpx.AsyncClient, sessions: SessionFactory, caplog: pytest.LogCaptureFixture
) -> None:
    """Drive the whole lifecycle, with a provider that repeats the key in its errors."""
    caplog.set_level(logging.DEBUG)
    seen: list[str] = []

    async def call(method: str, url: str, body: dict[str, Any] | None = None) -> httpx.Response:
        response = await admin.request(method, url, json=body)
        seen.append(response.text + str(response.headers))
        return response

    path = f"{API}/providers/{(await create(admin))['id']}"
    respx.get(f"{LLM}/models").respond(
        401, json={"error": {"message": f"Bad key {KEY} {SECOND_KEY}", "code": f"bad:{KEY}"}}
    )
    await call("POST", f"{path}/credentials", {"api_key": KEY})
    await call("POST", f"{path}/test")
    await call("GET", f"{path}/available-models")
    await call("POST", f"{path}/credentials/rotate", {"api_key": SECOND_KEY})
    await call("PATCH", f"{path}/credentials", {"api_key": SECOND_KEY})
    await call("POST", f"{path}/credentials", {"api_key": KEY, "extra": KEY})
    await call("GET", path)
    await call("GET", f"{API}/providers")
    await call("DELETE", f"{path}/credentials")
    await call("GET", f"{API}/audit-logs")
    async with sessions() as session:
        audit = str((await session.execute(text("SELECT a::text FROM audit_logs a"))).all())
    logs = "\n".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    for secret in (KEY, SECOND_KEY):
        assert all(secret not in output for output in [*seen, audit, logs])


async def test_every_change_is_audited(admin: httpx.AsyncClient) -> None:
    provider_id = await with_key(admin)
    path = f"{API}/providers/{provider_id}"
    with respx.mock:
        respx.get(f"{LLM}/models").respond(json=MODELS)
        await admin.post(f"{path}/test")
        await admin.post(f"{path}/enable")
        await admin.post(f"{path}/credentials/rotate", json={"api_key": SECOND_KEY})
        await admin.post(f"{path}/disable")
        await admin.delete(f"{path}/credentials")
    items = (await admin.get(f"{API}/audit-logs")).json()["items"]
    # Not compared in order: the clock of a Docker virtual machine sometimes steps back.
    actions = [i["action"] for i in items if i["resource_type"] == "provider"]
    assert sorted(actions) == [
        "credential.added",
        "credential.revoked",
        "credential.rotated",
        "credential.tested",
        "provider.created",
        "provider.disabled",
        "provider.enabled",
    ]


async def test_rewrap_moves_stored_keys_to_a_new_encryption_key(
    admin: httpx.AsyncClient, app: Any, sessions: SessionFactory
) -> None:
    await with_key(admin)
    current: ProviderService = app.state.providers
    old = make_settings().credential_encryption_keys.get_secret_value()
    settings = make_settings(
        credential_encryption_keys="next:" + "bmV4dG5leHRuZXh0bmV4dG5leHRuZXh0bmV4dG5leHQ=," + old
    )
    rotated = ProviderService(
        settings, current.registry, CredentialCipher.from_settings(settings), current.http
    )
    async with sessions() as session:
        assert await rotated.rewrap_all(session) == 1
    async with sessions() as session:
        stored = (await session.scalars(select(ProviderCredential))).one()
    assert stored.key_id == "next"
    assert rotated.open_credential(stored) == KEY
