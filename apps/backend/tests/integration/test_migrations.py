"""The migrations alone must produce exactly the schema the models describe."""

import asyncio

import asyncpg
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import make_url
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

import app.models  # noqa: F401
from alembic import command
from app.db.base import Base
from tests.conftest import DATABASE_URL, alembic_config, recreate_database

URL = DATABASE_URL + "_migrations"


async def table_names() -> set[str]:
    target = make_url(URL)
    connection = await asyncpg.connect(
        host=target.host,
        port=target.port,
        user=target.username,
        password=target.password,
        database=target.database,
    )
    try:
        rows = await connection.fetch("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
        return {row["tablename"] for row in rows}
    finally:
        await connection.close()


async def schema_differences() -> list[object]:
    engine = create_async_engine(URL, poolclass=NullPool)
    async with engine.connect() as connection:
        differences = await connection.run_sync(
            lambda sync: compare_metadata(MigrationContext.configure(sync), Base.metadata)
        )
    await engine.dispose()
    return list(differences)


def test_fresh_database_upgrade_downgrade_upgrade() -> None:
    asyncio.run(recreate_database(URL))
    config = alembic_config(URL)
    command.upgrade(config, "head")
    assert asyncio.run(table_names()) == set(Base.metadata.tables) | {"alembic_version"}
    assert asyncio.run(schema_differences()) == []
    command.downgrade(config, "base")
    assert asyncio.run(table_names()) == {"alembic_version"}
    command.upgrade(config, "head")
