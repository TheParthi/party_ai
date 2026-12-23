"""What client applications can learn about the platform."""

import httpx

from tests.integration.ai_support import PRIMARY, Platform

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
