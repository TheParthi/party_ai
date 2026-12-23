"""What client applications can learn about the platform."""

import httpx

from tests.integration.ai_support import ASK, PRIMARY, Platform, answer

CONFIG = "/api/v1/assistant/config"


async def test_config_says_what_works(user: httpx.AsyncClient, platform: Platform) -> None:
    config = (await user.get(CONFIG)).json()
    assert config["ready"] == ["GENERAL_TEXT"] and config["ai_enabled"] is True
    assert config["max_message_chars"] == 16_000
    assert PRIMARY not in str(config) and "Primary" not in str(config)


async def test_config_without_a_model_or_a_session(
    user: httpx.AsyncClient, client: httpx.AsyncClient
) -> None:
    assert (await user.get(CONFIG)).json()["ready"] == []
    assert (await client.get(CONFIG)).status_code == 401


async def test_models_say_who_answers_and_nothing_secret(user: httpx.AsyncClient, platform: Platform) -> None:
    models = (await user.get("/api/v1/assistant/models")).json()
    assert [(m["task_type"], m["model"], m["is_fallback"]) for m in models] == [
        ("GENERAL_TEXT", "Primary model", False),
        ("GENERAL_TEXT", "Backup model", True),
    ]
    assert PRIMARY not in str(models) and "sk-test" not in str(models)


async def test_own_usage_leaves_out_other_people(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer())
    for person, times in ((user, 1), (admin, 2)):
        for _ in range(times):
            assert (await person.post(ASK, json={"message": "Hello"})).status_code == 200
    mine = (await user.get("/api/v1/assistant/usage")).json()
    assert mine["totals"]["requests"] == 1 and mine["totals"]["total_tokens"] == 150
    assert [group["name"] for group in mine["by_model"]] == ["Primary model"]
    assert mine["budgets"] == []  # what everyone together may spend is for administrators
    theirs = (await admin.get("/api/v1/assistant/usage")).json()
    assert theirs["totals"]["requests"] == 2
    assert [(b["scope"], b["amount"]) for b in theirs["budgets"]] == [("GLOBAL", "500.000000")]


async def test_a_personal_budget_is_shown_to_its_owner(
    user: httpx.AsyncClient, admin: httpx.AsyncClient
) -> None:
    limits = [{"scope": "USER_DEFAULT", "period": "MONTHLY", "amount": 50}]
    assert (await admin.put("/api/v1/budgets", json={"limits": limits})).status_code == 200
    budgets = (await user.get("/api/v1/assistant/usage")).json()["budgets"]
    assert [(b["scope"], b["state"]) for b in budgets] == [("USER_DEFAULT", "OK")]
