"""Services with OpenAI's API, an address of their own, and small differences."""

from collections.abc import AsyncGenerator
from contextlib import aclosing
from dataclasses import replace
from typing import Any

import httpx

from app.ai.adapters.base import (
    TEXT_AND_IMAGE,
    AdapterInfo,
    DiscoveredModel,
    GenerationRequest,
    GenerationResult,
    ProviderContext,
    ProviderError,
    StreamChunk,
    TokenUsage,
)
from app.ai.adapters.http import request_json
from app.ai.adapters.openai import OpenAICompatibleAdapter
from app.models.enums import ErrorCategory, Thinking


class GrokAdapter(OpenAICompatibleAdapter):
    info = AdapterInfo(
        type="xai",
        display_name="xAI Grok",
        description="Grok models from xAI. Not the same as Groq.",
        default_base_url="https://api.x.ai/v1",
        key_page_url="https://console.x.ai",
        setup_hint="Create a key in the xAI console. The account needs credits.",
        capabilities=TEXT_AND_IMAGE,
    )

    def check_key_format(self, api_key: str) -> str | None:
        return None if api_key.startswith("xai-") else "Grok keys start with xai-."

    def parse_error(self, status: int, body: Any, headers: httpx.Headers) -> ProviderError:
        error = super().parse_error(status, body, headers)
        # The code beside a wrong key is that of any wrong field. Only the sentence tells them apart.
        text = body.get("error") if isinstance(body, dict) else None
        if status == 400 and isinstance(text, str) and text.startswith("Incorrect API key"):
            error.category = ErrorCategory.INVALID_CREDENTIAL
        return error

    def usage(self, body: dict[str, Any]) -> TokenUsage | None:
        """Tokens for thinking are billed as output, but only the total contains them."""
        usage = super().usage(body)
        total = (body.get("usage") or {}).get("total_tokens")
        if usage is None or not isinstance(total, int):
            return usage
        return TokenUsage(usage.input_tokens, max(usage.output_tokens, total - usage.input_tokens))

    def describe(self, model: dict[str, Any]) -> DiscoveredModel:
        name = str(model["id"])
        return DiscoveredModel(name, name, context_window=model.get("context_length"))


class GroqAdapter(OpenAICompatibleAdapter):
    info = AdapterInfo(
        type="groq",
        display_name="Groq",
        description="Open models, answered very fast. Not the same as Grok.",
        default_base_url="https://api.groq.com/openai/v1",
        key_page_url="https://console.groq.com/keys",
        setup_hint="Create a key in the Groq console. Its limits page shows what your account may use.",
        capabilities=TEXT_AND_IMAGE,
    )

    def check_key_format(self, api_key: str) -> str | None:
        return None if api_key.startswith("gsk_") else "Groq keys start with gsk_."

    def _body(self, request: GenerationRequest) -> dict[str, Any]:
        body = super()._body(request)
        if request.thinking is Thinking.AUTOMATIC:
            return body
        # The thoughts are left out: some models otherwise write them into the answer.
        return body | {"reasoning_effort": request.thinking.lower(), "include_reasoning": False}

    @staticmethod
    def _without_thinking(request: GenerationRequest, error: ProviderError) -> GenerationRequest:
        """Models that cannot think refuse the field, and their list does not say which ones can."""
        if request.thinking is Thinking.AUTOMATIC or error.category is not ErrorCategory.INVALID_REQUEST:
            raise error
        return replace(request, thinking=Thinking.AUTOMATIC)

    async def generate(self, context: ProviderContext, request: GenerationRequest) -> GenerationResult:
        try:
            return await super().generate(context, request)
        except ProviderError as error:
            request = self._without_thinking(request, error)
        return await super().generate(context, request)

    async def stream(
        self, context: ProviderContext, request: GenerationRequest
    ) -> AsyncGenerator[StreamChunk]:
        # A request is refused before the first piece, so nothing is said twice.
        try:
            async with aclosing(super().stream(context, request)) as chunks:
                async for chunk in chunks:
                    yield chunk
            return
        except ProviderError as error:
            request = self._without_thinking(request, error)
        async with aclosing(super().stream(context, request)) as chunks:
            async for chunk in chunks:
                yield chunk

    def describe(self, model: dict[str, Any]) -> DiscoveredModel:
        name = str(model["id"])
        limits = (model.get("context_window"), model.get("max_completion_tokens"))
        return DiscoveredModel(name, name, *limits)


class OpenRouterAdapter(OpenAICompatibleAdapter):
    info = AdapterInfo(
        type="openrouter",
        display_name="OpenRouter",
        description="Many makers' models with one key. Those ending in :free are free, up to a daily limit.",
        default_base_url="https://openrouter.ai/api/v1",
        key_page_url="https://openrouter.ai/settings/keys",
        setup_hint="Create a key at OpenRouter. Its privacy settings say who may train on what you send.",
        capabilities=TEXT_AND_IMAGE,
    )

    def check_key_format(self, api_key: str) -> str | None:
        return None if api_key.startswith("sk-or-") else "OpenRouter keys start with sk-or-."

    async def verify_connection(self, context: ProviderContext) -> None:
        # The list of models is public and would accept any key.
        await request_json(
            context,
            "GET",
            f"{context.base_url}/key",
            headers=self._headers(context),
            parse_error=self.parse_error,
        )

    def describe(self, model: dict[str, Any]) -> DiscoveredModel:
        name = str(model["id"])
        most = (model.get("top_provider") or {}).get("max_completion_tokens")
        return DiscoveredModel(name, model.get("name") or name, model.get("context_length"), most)
