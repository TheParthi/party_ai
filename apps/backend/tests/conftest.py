"""Shared fixtures. Tests use a real PostgreSQL database built only from the migrations."""

import asyncio
import base64
import os
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import TYPE_CHECKING, Any

import asyncpg
import httpx
import pytest
import respx
from alembic.config import Config
from dotenv import dotenv_values
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import AsyncConnection

from alembic import command
from app.core.config import Environment, Settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.session import SessionFactory
from app.main import create_app
from app.models import User
from app.models.enums import RoleName
from app.services.users import set_role

if TYPE_CHECKING:
    from tests.integration.ai_support import Platform

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parents[1]


def _database_url() -> str:
    configured = os.environ.get("TEST_DATABASE_URL") or dotenv_values(ROOT / ".env.test").get(
        "TEST_DATABASE_URL"
    )
    if configured:
        return configured
    development = os.environ.get("DATABASE_URL") or dotenv_values(ROOT / ".env").get("DATABASE_URL")
    if not development:
        pytest.exit("Set TEST_DATABASE_URL or run `npm run setup:env`.", returncode=2)
    # QA_TEST_DB_SUFFIX lets separate test processes run side by side.
    name = "quickassist_test" + os.environ.get("QA_TEST_DB_SUFFIX", "")
    return make_url(development).set(database=name).render_as_string(hide_password=False)


DATABASE_URL = _database_url()


def alembic_config(url: str) -> Config:
    config = Config(str(BACKEND / "alembic.ini"))
    config.attributes["url"] = url
    return config


async def recreate_database(url: str) -> None:
    target = make_url(url)
    assert target.database and "_test" in target.database, "refusing to drop a database not named *_test*"
    connection = await asyncpg.connect(
        host=target.host,
        port=target.port,
        user=target.username,
        password=target.password,
        database="postgres",
    )
    try:
        await connection.execute(f'DROP DATABASE IF EXISTS "{target.database}" WITH (FORCE)')
        await connection.execute(f'CREATE DATABASE "{target.database}"')
        # Durability after a crash is the only thing this gives up; atomicity and isolation are the same.
        await connection.execute(f'ALTER DATABASE "{target.database}" SET synchronous_commit = off')
    finally:
        await connection.close()


@pytest.fixture(scope="session")
def migrated_database() -> str:
    asyncio.run(recreate_database(DATABASE_URL))
    command.upgrade(alembic_config(DATABASE_URL), "head")
    return DATABASE_URL


def make_settings(url: str = DATABASE_URL, **overrides: object) -> Settings:
    values: dict[str, object] = {
        "environment": Environment.TEST,
        "database_url": SecretStr(url),
        "database_pool_size": 20,
        "jwt_secret": SecretStr("test-only-jwt-secret-" + "0" * 32),
        "credential_encryption_keys": SecretStr("test1:" + base64.b64encode(b"k" * 32).decode()),
        "cors_origins": ["http://localhost:5180"],
        "log_level": "INFO",
        "provider_allow_private_urls": True,
    }
    return Settings(_env_file=None, **{**values, **overrides})  # type: ignore[arg-type]


PASSWORD = "correct horse battery"

_KEEP = {"alembic_version", "roles"}


async def _reset(connection: AsyncConnection) -> None:
    """Return to the state the migrations leave behind.

    Deleting a handful of rows is far quicker than truncating, which rewrites every table on disk. The
    replica role skips foreign keys and the append-only trigger, for this one connection only.
    """
    await connection.execute(text("SET LOCAL session_replication_role = replica"))
    for table in Base.metadata.tables.keys() - _KEEP:
        await connection.execute(text(f"DELETE FROM {table}"))  # noqa: S608
    for seed in (
        "INSERT INTO feature_flags (id, key, description, is_enabled)"
        " VALUES (gen_random_uuid(), 'ai_requests', 'Master switch for every AI request', true)",
        "INSERT INTO model_routes (id, task_type) SELECT gen_random_uuid(),"
        " unnest(ARRAY['GENERAL_TEXT','CODING','IMAGE','MEETING_STT','RESUME'])",
        "INSERT INTO budget_limits (id, scope, period, amount)"
        " VALUES (gen_random_uuid(), 'GLOBAL', 'MONTHLY', 500)",
        "INSERT INTO plans (id, product, name, is_free, is_public, price, period_days, text_limit,"
        " image_limit, audio_minutes) SELECT gen_random_uuid(), product, 'Free', true, true, 0, 30, 20, 5, 15"
        " FROM unnest(ARRAY['EXTENSION','DESKTOP']) AS product",
    ):
        await connection.execute(text(seed))


@pytest.fixture(scope="session")
async def shared_app(migrated_database: str) -> AsyncIterator[FastAPI]:
    application = create_app(make_settings())
    async with application.router.lifespan_context(application):
        yield application


@pytest.fixture
async def app(shared_app: FastAPI) -> FastAPI:
    """The application on a database holding only what the migrations seed.

    The application keeps no state between requests outside the database, so one instance is shared.
    """
    # Notes about a long conversation may still be on their way. They must not arrive in the next test.
    await shared_app.state.orchestrator.stop_background_work()
    async with shared_app.state.engine.begin() as connection:
        await _reset(connection)
    return shared_app


@pytest.fixture
def sessions(app: FastAPI) -> SessionFactory:
    factory: SessionFactory = app.state.sessions
    return factory


@asynccontextmanager
async def http_client(app: FastAPI, **kwargs: Any) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, client=(kwargs.pop("ip", "127.0.0.1"), 50000))
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver", **kwargs) as http:
        yield http


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with http_client(app) as http:
        yield http


_password_hash: str | None = None


async def password_hash() -> str:
    """The shared password's hash. Hashing is slow on purpose, so do it once per process."""
    global _password_hash
    if _password_hash is None:
        _password_hash = await hash_password(PASSWORD)
    return _password_hash


MakeUser = Callable[..., Awaitable[User]]


@pytest.fixture
def make_user(sessions: SessionFactory) -> MakeUser:
    async def make(email: str, role: RoleName = RoleName.USER) -> User:
        user = User(email=email, full_name=email.split("@")[0].title(), password_hash=await password_hash())
        async with sessions.begin() as session:
            session.add(user)
            await session.flush()
            await set_role(session, user, role)
        return user

    return make


async def sign_in(http: httpx.AsyncClient, email: str, password: str = PASSWORD) -> dict[str, Any]:
    response = await http.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    http.headers["Authorization"] = f"Bearer {body['access_token']}"
    return body


@asynccontextmanager
async def signed_in(
    app: FastAPI, make_user: MakeUser, email: str, role: RoleName
) -> AsyncIterator[httpx.AsyncClient]:
    await make_user(email, role)
    async with http_client(app) as http:
        await sign_in(http, email)
        yield http


@pytest.fixture
async def super_admin(app: FastAPI, make_user: MakeUser) -> AsyncIterator[httpx.AsyncClient]:
    async with signed_in(app, make_user, "root@example.com", RoleName.SUPER_ADMIN) as http:
        yield http


@pytest.fixture
async def admin(app: FastAPI, make_user: MakeUser) -> AsyncIterator[httpx.AsyncClient]:
    async with signed_in(app, make_user, "admin@example.com", RoleName.ADMIN) as http:
        yield http


@pytest.fixture
async def user(app: FastAPI, make_user: MakeUser) -> AsyncIterator[httpx.AsyncClient]:
    async with signed_in(app, make_user, "user@example.com", RoleName.USER) as http:
        yield http


@pytest.fixture
async def platform(app: FastAPI, sessions: SessionFactory) -> AsyncIterator["Platform"]:
    """Two configured providers whose HTTP answers the test scripts. Retries do not wait."""
    from tests.integration.ai_support import Platform

    with respx.mock(assert_all_called=False) as mock, pytest.MonkeyPatch.context() as patch:
        patch.setattr("app.ai.retry.RetryManager.base_delay", 0.0)
        result = Platform(app, sessions, mock)
        await result.configure()
        yield result
