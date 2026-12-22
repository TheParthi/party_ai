import httpx
from fastapi import FastAPI

from app.main import create_app
from tests.conftest import make_settings


async def test_health_reports_application_and_database(client: httpx.AsyncClient) -> None:
    assert (await client.get("/health")).json() == {"status": "ok"}
    response = await client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "application": "ok", "database": "ok"}


async def test_health_separates_a_database_outage_from_the_application() -> None:
    app: FastAPI = create_app(make_settings("postgresql+asyncpg://u:p@127.0.0.1:1/none"))
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
        assert (await http.get("/health")).status_code == 200
        response = await http.get("/api/v1/health")
    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "application": "ok", "database": "unavailable"}


async def test_version(client: httpx.AsyncClient) -> None:
    body = (await client.get("/api/v1/system/version")).json()
    assert body["api_version"] == "v1"


async def test_errors_share_one_shape_and_carry_the_request_id(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/nope", headers={"X-Request-ID": "caller-id-1234"})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"] == "caller-id-1234"


async def test_oversized_bodies_are_rejected(client: httpx.AsyncClient) -> None:
    async def chunks():  # type: ignore[no-untyped-def]
        for _ in range(5):
            yield b"x" * 100_000

    declared = await client.post("/api/v1/health", content=b"x" * 300_000)
    chunked = await client.post("/api/v1/health", content=chunks())
    assert declared.status_code == chunked.status_code == 413


async def test_cors_allows_only_configured_origins(client: httpx.AsyncClient) -> None:
    allowed = await client.get("/health", headers={"Origin": "http://localhost:5180"})
    refused = await client.get("/health", headers={"Origin": "https://evil.example"})
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5180"
    assert "access-control-allow-origin" not in refused.headers


async def test_api_schema_covers_every_route(client: httpx.AsyncClient) -> None:
    schema = (await client.get("/api/v1/openapi.json")).json()
    stream = schema["paths"]["/api/v1/answer/text/stream"]["post"]["responses"]["200"]["content"]
    assert "text/event-stream" in stream
    assert (await client.get("/api/v1/docs")).status_code == 200
