import httpx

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
