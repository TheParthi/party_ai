"""Google Gemini, through the ``generateContent`` REST API.

Reference: https://ai.google.dev/api/generate-content and https://ai.google.dev/api/models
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
    MessageRole,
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

_BLOCKED = {"SAFETY", "RECITATION", "LANGUAGE", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"}
_DURATION = re.compile(r"(\d+(?:\.\d+)?)s")


def _parse_error(status: int, body: Any, headers: httpx.Headers) -> ProviderError:
    error = body.get("error") if isinstance(body, dict) else None
    error = error if isinstance(error, dict) else {}
    details = [d for d in error.get("details") or [] if isinstance(d, dict)]
    reasons = {str(d.get("reason")) for d in details if d.get("reason")}
    code = str(error.get("status") or error.get("code") or "") or None
    category = category_for_status(status)
    # An invalid key is reported as 400 INVALID_ARGUMENT; only the reason tells it apart.
    if reasons & {"API_KEY_INVALID", "API_KEY_EXPIRED"}:
        category = ErrorCategory.INVALID_CREDENTIAL
    elif status == 404:
        category = ErrorCategory.UNSUPPORTED_MODEL
    elif code == "quota_exceeded":
        category = ErrorCategory.QUOTA_EXHAUSTED
    retry_after = retry_after_seconds(headers)
    for detail in details:
        if match := _DURATION.fullmatch(str(detail.get("retryDelay", ""))):
            retry_after = float(match[1])
    return ProviderError(
        category,
        http_status=status,
        provider_code=next(iter(sorted(reasons)), code),
        retry_after=retry_after,
    )


def _usage(body: dict[str, Any]) -> TokenUsage | None:
    data = body.get("usageMetadata")
    if not isinstance(data, dict) or "promptTokenCount" not in data:
        return None
    # Thinking tokens are billed as output and are counted separately from the answer.
    return TokenUsage(
        input_tokens=data["promptTokenCount"] + data.get("toolUsePromptTokenCount", 0),
        output_tokens=data.get("candidatesTokenCount", 0) + data.get("thoughtsTokenCount", 0),
    )


def _finish_reason(value: str | None) -> FinishReason | None:
    if value is None:
        return None
    if value in _BLOCKED:
        return FinishReason.CONTENT_FILTER
    known = {"STOP": FinishReason.STOP, "MAX_TOKENS": FinishReason.LENGTH}
    return known.get(value, FinishReason.OTHER)


def _read(body: dict[str, Any]) -> StreamChunk:
    """A complete response and a streamed chunk have the same shape."""
    usage = _usage(body)
    feedback = body.get("promptFeedback") or {}
    if feedback.get("blockReason"):
        raise ProviderError(
            ErrorCategory.CONTENT_BLOCKED, provider_code=str(feedback["blockReason"]), usage=usage
        )
    candidate: dict[str, Any] = next(iter(body.get("candidates") or []), {})
    parts = (candidate.get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    return StreamChunk(text, _finish_reason(candidate.get("finishReason")), usage)


def _describe(model: dict[str, Any]) -> DiscoveredModel:
    identifier = str(model["name"]).removeprefix("models/")
    methods = model.get("supportedGenerationMethods")
    generates = "generateContent" in methods if isinstance(methods, list) else None
    return DiscoveredModel(
        identifier=identifier,
        display_name=model.get("displayName") or identifier,
        context_window=model.get("inputTokenLimit"),
        max_output_tokens=model.get("outputTokenLimit"),
        supports_generation=generates,
        supports_streaming=generates,
    )


class GeminiAdapter(ProviderAdapter):
    info = AdapterInfo(
        type="gemini",
        display_name="Google Gemini",
        description="Gemini models through the Google AI Studio API.",
        default_base_url="https://generativelanguage.googleapis.com/v1beta",
        key_page_url="https://aistudio.google.com/apikey",
        setup_hint="Create a key in Google AI Studio and paste it here. A new key can take a minute to work.",
        capabilities=TEXT_AND_IMAGE,
    )

    @staticmethod
    def _headers(context: ProviderContext) -> dict[str, str]:
        # A header, not the ``key`` query parameter: URLs end up in logs.
        return {"x-goog-api-key": context.api_key}

    @staticmethod
    def _model_url(context: ProviderContext, model: str, method: str = "") -> str:
        return f"{context.base_url}/models/{quote(model, safe='')}{method}"

    async def verify_connection(self, context: ProviderContext) -> None:
        await self._list_page(context, {"pageSize": "1"})

    async def _list_page(self, context: ProviderContext, params: dict[str, str]) -> dict[str, Any]:
        return await request_json(
            context,
            "GET",
            f"{context.base_url}/models",
            headers=self._headers(context),
            params=params,
            parse_error=_parse_error,
        )

    async def list_models(self, context: ProviderContext) -> list[DiscoveredModel]:
        models: list[DiscoveredModel] = []
        params = {"pageSize": "1000"}
        for _ in range(10):
            page = await self._list_page(context, params)
            models += [_describe(m) for m in page.get("models") or []]
            if not page.get("nextPageToken"):
                break
            params["pageToken"] = page["nextPageToken"]
        return models

    async def find_model(self, context: ProviderContext, identifier: str) -> DiscoveredModel | None:
        try:
            body = await request_json(
                context,
                "GET",
                self._model_url(context, identifier),
                headers=self._headers(context),
                parse_error=_parse_error,
            )
        except ProviderError as exc:
            if exc.category is ErrorCategory.UNSUPPORTED_MODEL:
                return None
            raise
        return _describe(body)

    @staticmethod
    def _parts(message: ChatMessage) -> list[dict[str, Any]]:
        images = [
            {"inlineData": {"mimeType": image.media_type, "data": image.base64}} for image in message.images
        ]
        return [*images, {"text": message.content}]

    @classmethod
    def _body(cls, request: GenerationRequest) -> dict[str, Any]:
        roles = {MessageRole.USER: "user", MessageRole.ASSISTANT: "model"}
        body: dict[str, Any] = {
            "contents": [{"role": roles[m.role], "parts": cls._parts(m)} for m in request.messages],
            "generationConfig": {"maxOutputTokens": request.max_output_tokens},
        }
        if request.system_instruction:
            body["systemInstruction"] = {"parts": [{"text": request.system_instruction}]}
        return body

    async def generate(self, context: ProviderContext, request: GenerationRequest) -> GenerationResult:
        body = await request_json(
            context,
            "POST",
            self._model_url(context, request.model, ":generateContent"),
            headers=self._headers(context),
            body=self._body(request),
            parse_error=_parse_error,
        )
        answer = _read(body)
        return GenerationResult(answer.text, answer.finish_reason or FinishReason.OTHER, answer.usage)

    async def stream(
        self, context: ProviderContext, request: GenerationRequest
    ) -> AsyncIterator[StreamChunk]:
        async with open_event_stream(
            context,
            self._model_url(context, request.model, ":streamGenerateContent"),
            headers=self._headers(context),
            params={"alt": "sse"},
            body=self._body(request),
            parse_error=_parse_error,
        ) as events:
            async for data in events:
                event = decode_event(data)
                if "error" in event:
                    status = event["error"].get("code") if isinstance(event["error"], dict) else None
                    error = _parse_error(status if isinstance(status, int) else 500, event, httpx.Headers())
                    error.may_be_billed = True
                    raise error
                yield _read(event)
