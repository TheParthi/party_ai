"""Anthropic Claude, through the Messages API.

Reference: https://platform.claude.com/docs/en/api/messages/create and /api/models/list
"""

import re
from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import quote

import httpx

from app.ai.adapters.base import (
    TEXT_AND_IMAGE,
    AdapterInfo,
    ChatMessage,
    DiscoveredModel,
    FinishReason,
    GenerationRequest,
    GenerationResult,
    ProviderAdapter,
    ProviderContext,
    ProviderError,
    StreamChunk,
    TokenUsage,
)
from app.ai.adapters.http import (
    category_for_status,
    decode_event,
    open_event_stream,
    request_json,
    retry_after_seconds,
)
from app.models.enums import ErrorCategory

API_VERSION = "2026-10-21"

_BY_TYPE = {
    "authentication_error": ErrorCategory.INVALID_CREDENTIAL,
    "billing_error": ErrorCategory.QUOTA_EXHAUSTED,
    "permission_error": ErrorCategory.UNAUTHORIZED,
    "not_found_error": ErrorCategory.UNSUPPORTED_MODEL,
    "rate_limit_error": ErrorCategory.RATE_LIMITED,
    "timeout_error": ErrorCategory.TIMEOUT,
    "overloaded_error": ErrorCategory.PROVIDER_UNAVAILABLE,
    "api_error": ErrorCategory.PROVIDER_UNAVAILABLE,
    "invalid_request_error": ErrorCategory.INVALID_REQUEST,
    "request_too_large": ErrorCategory.INVALID_REQUEST,
}
_FIELD = re.compile(r"([a-z_]+(?:\.[a-z_0-9]+)*): ")
_FINISH = {
    "end_turn": FinishReason.STOP,
    "stop_sequence": FinishReason.STOP,
    "max_tokens": FinishReason.LENGTH,
    "refusal": FinishReason.CONTENT_FILTER,
}


def _parse_error(status: int, body: Any, headers: httpx.Headers) -> ProviderError:
    error = body.get("error") if isinstance(body, dict) else None
    error = error if isinstance(error, dict) else {}
    details = error.get("details")
    kind = str(error.get("type") or "")
    code = str(details.get("error_code") or "") if isinstance(details, dict) else ""
    # The type also describes errors in the middle of a stream, which have no status of their own.
    category = _BY_TYPE.get(kind, category_for_status(status))
    if code == "enforced_spend_limit_reached":
        category = ErrorCategory.QUOTA_EXHAUSTED  # a 429, but waiting a moment does not help
    message = str(error.get("message") or "")
    if kind == "invalid_request_error" and "credit balance" in message.lower():
        # An account without credit gets the type of a malformed request. Only the words tell them apart.
        category, code = ErrorCategory.QUOTA_EXHAUSTED, "credit_balance_too_low"
    elif kind == "invalid_request_error" and (field := _FIELD.match(message)):
        code = f"{kind}:{field[1]}"  # the name of the refused field, never its content
    return ProviderError(
        category,
        http_status=status,
        provider_code=(code or kind)[:60] or None,
        retry_after=retry_after_seconds(headers),
    )


def _finish_reason(value: str | None) -> FinishReason | None:
    return None if value is None else _FINISH.get(value, FinishReason.OTHER)


def _usage(counts: dict[str, Any]) -> TokenUsage | None:
    if "input_tokens" not in counts:
        return None
    # ``input_tokens`` leaves out what was written to or read from a cache.
    fields = ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
    return TokenUsage(sum(counts.get(field) or 0 for field in fields), counts.get("output_tokens") or 0)


def _describe(model: dict[str, Any]) -> DiscoveredModel:
    identifier = str(model["id"])
    return DiscoveredModel(
        identifier=identifier,
        display_name=model.get("display_name") or identifier,
        context_window=model.get("max_input_tokens") or None,
        max_output_tokens=model.get("max_tokens") or None,
        supports_generation=True,
        supports_streaming=True,
    )


class AnthropicAdapter(ProviderAdapter):
    info = AdapterInfo(
        type="anthropic",
        display_name="Anthropic Claude",
        description="Claude models through the Claude API. A subscription to claude.ai does not include it.",
        default_base_url="https://api.anthropic.com/v1",
        key_page_url="https://platform.claude.com/settings/keys",
        setup_hint="Create a key in the Claude Console. The account needs credits.",
        capabilities=TEXT_AND_IMAGE,
    )

    def check_key_format(self, api_key: str) -> str | None:
        return None if api_key.startswith("sk-ant-") else "Claude keys start with sk-ant-."

    @staticmethod
    def _headers(context: ProviderContext) -> dict[str, str]:
        return {"x-api-key": context.api_key, "anthropic-version": API_VERSION}

    async def _get(
        self, context: ProviderContext, path: str, params: dict[str, str] | None = None
    ) -> dict[str, Any]:
        return await request_json(
            context,
            "GET",
            f"{context.base_url}/models{path}",
            headers=self._headers(context),
            params=params,
            parse_error=_parse_error,
        )

    async def verify_connection(self, context: ProviderContext) -> None:
        await self._get(context, "", {"limit": "1"})

    async def list_models(self, context: ProviderContext) -> list[DiscoveredModel]:
        models: list[DiscoveredModel] = []
        params = {"limit": "1000"}
        for _ in range(10):
            page = await self._get(context, "", params)
            models += [_describe(m) for m in page.get("data") or []]
            if not page.get("has_more") or not page.get("last_id"):
                break
            params["after_id"] = str(page["last_id"])
        return models

    async def find_model(self, context: ProviderContext, identifier: str) -> DiscoveredModel | None:
        try:
            return _describe(await self._get(context, f"/{quote(identifier, safe='')}"))
        except ProviderError as exc:
            if exc.category is ErrorCategory.UNSUPPORTED_MODEL:
                return None
            raise

    @staticmethod
    def _content(message: ChatMessage) -> str | list[dict[str, Any]]:
        if not message.images:
            return message.content
        images = [
            {
                "type": "image",
                "source": {"type": "base64", "media_type": image.media_type, "data": image.base64},
            }
            for image in message.images
        ]
        return [*images, {"type": "text", "text": message.content}]

    def _body(self, request: GenerationRequest) -> dict[str, Any]:
        body: dict[str, Any] = {
            "model": request.model,
            "max_tokens": request.max_output_tokens,
            "messages": [{"role": m.role.value, "content": self._content(m)} for m in request.messages],
        }
        if request.system_instruction:
            body["system"] = request.system_instruction
        return body

    async def generate(self, context: ProviderContext, request: GenerationRequest) -> GenerationResult:
        body = await request_json(
            context,
            "POST",
            f"{context.base_url}/messages",
            headers=self._headers(context),
            body=self._body(request),
            parse_error=_parse_error,
        )
        # Thinking comes in blocks of its own, which are not part of the answer.
        text = "".join(b.get("text") or "" for b in body.get("content") or [] if b.get("type") == "text")
        reason = _finish_reason(body.get("stop_reason")) or FinishReason.OTHER
        return GenerationResult(text, reason, _usage(body.get("usage") or {}))

    async def stream(
        self, context: ProviderContext, request: GenerationRequest
    ) -> AsyncIterator[StreamChunk]:
        counts: dict[str, Any] = {}
        async with open_event_stream(
            context,
            f"{context.base_url}/messages",
            headers=self._headers(context),
            body=self._body(request) | {"stream": True},
            parse_error=_parse_error,
        ) as events:
            async for data in events:
                event = decode_event(data)
                match event.get("type"):
                    case "error":
                        error = _parse_error(500, event, httpx.Headers())
                        error.may_be_billed = True
                        raise error
                    case "message_start":
                        # Not passed on yet: an answer that stops here would seem to have cost nothing.
                        counts |= (event.get("message") or {}).get("usage") or {}
                    case "content_block_delta":
                        delta = event.get("delta") or {}
                        if delta.get("type") == "text_delta":
                            yield StreamChunk(delta.get("text") or "")
                    case "message_delta":
                        # These counts are totals so far, and may leave out what has not changed.
                        news = event.get("usage") or {}
                        counts |= {name: value for name, value in news.items() if value is not None}
                        reason = _finish_reason((event.get("delta") or {}).get("stop_reason"))
                        yield StreamChunk("", reason, _usage(counts))
                    case "message_stop":
                        return
