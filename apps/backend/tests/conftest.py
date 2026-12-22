"""Shared fixtures. Tests use a real PostgreSQL database built only from the migrations."""

import asyncio
import base64
import os
from collections.abc import AsyncIterator
from pathlib import Path

import asyncpg
import httpx
import pytest
from alembic.config import Config
from dotenv import dotenv_values
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import make_url

from alembic import command
from app.core.config import Environment, Settings
from app.main import create_app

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


@pytest.fixture
async def app(migrated_database: str) -> AsyncIterator[FastAPI]:
    application = create_app(make_settings())
    async with application.router.lifespan_context(application):
        yield application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
        yield http
