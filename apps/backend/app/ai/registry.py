"""Provider registry. To support another provider, write an adapter and add it here."""

from app.ai.adapters.anthropic import AnthropicAdapter
from app.ai.adapters.base import ProviderAdapter
from app.ai.adapters.gemini import GeminiAdapter
from app.ai.adapters.hosted import GrokAdapter, GroqAdapter, OpenRouterAdapter
from app.ai.adapters.openai import OpenAIAdapter, OpenAICompatibleAdapter


class ProviderRegistry:
    def __init__(self, adapters: list[ProviderAdapter]) -> None:
        self._adapters = {adapter.info.type: adapter for adapter in adapters}

    def get(self, provider_type: str) -> ProviderAdapter | None:
        return self._adapters.get(provider_type)

    def all(self) -> list[ProviderAdapter]:
        return list(self._adapters.values())


def default_registry() -> ProviderRegistry:
    return ProviderRegistry(
        [
            GeminiAdapter(),
            OpenAIAdapter(),
            AnthropicAdapter(),
            GrokAdapter(),
            GroqAdapter(),
            OpenRouterAdapter(),
            OpenAICompatibleAdapter(),
        ]
    )
