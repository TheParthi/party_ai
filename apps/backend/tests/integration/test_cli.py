"""The command that lets one person use everything without limits."""

from datetime import UTC, datetime

import pytest
from fastapi import FastAPI
from sqlalchemy import select

from app import cli
from app.db.session import SessionFactory
from app.models import AllowanceGrant, User
from app.models.enums import Product, RoleName
from app.schemas.plans import AccessSource
from app.services import access
from tests.conftest import MakeUser, make_settings


async def lift(monkeypatch: pytest.MonkeyPatch, email: str) -> None:
    monkeypatch.setattr(cli, "get_settings", make_settings)
    await cli.lift_limits_of(email)


async def test_one_person_without_limits(
    app: FastAPI, sessions: SessionFactory, make_user: MakeUser, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_user("asha@example.com", RoleName.USER)
    await make_user("ravi@example.com", RoleName.USER)
    for _ in range(2):  # a second time changes nothing
        await lift(monkeypatch, "asha@example.com")
    async with sessions() as session:
        people = {user.email: user for user in (await session.scalars(select(User))).all()}
        assert len((await session.scalars(select(AllowanceGrant))).all()) == len(Product)
        for product in Product:
            hers = await access.access_of(session, people["asha@example.com"], product)
            his = await access.access_of(session, people["ravi@example.com"], product)
            sources = [one.describe(datetime.now(UTC)).source for one in (hers, his)]
            assert sources == [AccessSource.GIVEN, AccessSource.FREE]


async def test_the_account_can_be_made_before_the_person_comes(
    app: FastAPI, sessions: SessionFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    await lift(monkeypatch, "asha@gmail.com")
    async with sessions() as session:
        user = (await session.scalars(select(User))).one()
    assert (user.has_password, user.role) == (False, RoleName.USER)
