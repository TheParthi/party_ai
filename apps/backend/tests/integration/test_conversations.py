import uuid
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import update

from app.models import Conversation
from app.services import conversations
from app.services.settings import RuntimeSettings
from tests.integration.ai_support import ASK, PRIMARY, Platform, answer


async def test_search_rename_and_delete_all_touch_only_ones_own(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer("Water boils at 100% of its boiling point."))
    first = (await user.post(ASK, json={"message": "Tell me about kettles"})).json()["conversation_id"]
    second = (await user.post("/api/v1/conversations", json={"title": "Shopping"})).json()["id"]
    other = (await admin.post("/api/v1/conversations", json={"title": "Kettles of the admin"})).json()["id"]

    async def found(search: str) -> list[str]:
        page = (await user.get("/api/v1/conversations", params={"search": search})).json()
        return [item["id"] for item in page["items"]]

    assert await found("KETTLE") == [first]
    assert await found("100%") == [first]
    assert await found("%") == [first]  # a plain character, not a wildcard
    assert await found("nothing") == []

    renamed = await user.patch(f"/api/v1/conversations/{second}", json={"title": "  Groceries "})
    assert renamed.json()["title"] == "Groceries"
    assert (await user.patch(f"/api/v1/conversations/{second}", json={"title": " "})).status_code == 422
    assert (await user.patch(f"/api/v1/conversations/{other}", json={"title": "Mine"})).status_code == 404

    assert (await user.delete("/api/v1/conversations")).status_code == 204
    assert await found("") == []
    assert (await admin.get(f"/api/v1/conversations/{other}")).json()["title"] == "Kettles of the admin"


async def test_old_conversations_go_when_the_administrator_says_so(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer("Done."))
    old, new = [(await user.post(ASK, json={"message": "Hi"})).json()["conversation_id"] for _ in range(2)]
    async with platform.sessions.begin() as session:
        past = datetime.now(UTC) - timedelta(days=31)
        await session.execute(
            update(Conversation).where(Conversation.id == uuid.UUID(old)).values(updated_at=past)
        )

    async def left() -> list[str]:
        async with platform.sessions() as session:
            await conversations.remove_expired(session, await RuntimeSettings.load(session))
        return [item["id"] for item in (await user.get("/api/v1/conversations")).json()["items"]]

    assert await left() == [new, old]  # nothing is deleted at first
    settings = {"conversation_retention_days": 30}
    assert (await admin.patch("/api/v1/settings", json=settings)).status_code == 200
    assert (await user.get("/api/v1/assistant/config")).json()["conversation_retention_days"] == 30
    assert await left() == [new]
    assert len(await platform.usage()) == 2
