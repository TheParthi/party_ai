"""OpenAI Chat Completions and transcriptions, and servers that offer the same API.

Reference: https://developers.openai.com/api/reference/resources/chat
"""

from collections.abc import AsyncIterator
from typing import Any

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
    SpeechRequest,
    SpokenPart,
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

# A 429 can mean "slow down" or "the money is gone". Only the code tells them apart.
_OUT_OF_QUOTA = {
    "insufficient_quota",
    "credit_balance_exhausted",
    "organization_spend_limit_exceeded",
    "project_spend_limit_exceeded",
    "api_key_spend_limit_exceeded",
    "organization_usage_limit_exceeded",
    "billing_hard_limit_reached",
}


def _parse_error(status: int, body: Any, headers: httpx.Headers) -> ProviderError:
    error = body.get("error") if isinstance(body, dict) else None
    error = error if isinstance(error, dict) else {}
    codes = [str(value) for value in (error.get("code"), error.get("type")) if value]
    category = category_for_status(status)
    if "invalid_api_key" in codes:
        category = ErrorCategory.INVALID_CREDENTIAL
    elif _OUT_OF_QUOTA.intersection(codes):
        category = ErrorCategory.QUOTA_EXHAUSTED
    elif "model_not_found" in codes:
        category = ErrorCategory.UNSUPPORTED_MODEL
    elif "content_policy_violation" in codes or "content_filter" in codes:
        category = ErrorCategory.CONTENT_BLOCKED
    return ProviderError(
        category,
        http_status=status,
        provider_code=codes[0][:60] if codes else None,
        retry_after=retry_after_seconds(headers),
    )


def _usage(body: dict[str, Any]) -> TokenUsage | None:
    usage = body.get("usage")
    if not isinstance(usage, dict) or "prompt_tokens" not in usage:
        return None
    return TokenUsage(usage["prompt_tokens"], usage.get("completion_tokens") or 0)


def _finish_reason(value: str | None) -> FinishReason | None:
    if value is None:
        return None
    known = {reason.value: reason for reason in FinishReason}
    return known.get(value, FinishReason.OTHER)


class OpenAIAdapter(ProviderAdapter):
    info = AdapterInfo(
        type="openai",
        display_name="OpenAI",
        description="OpenAI models through the Chat Completions API.",
        default_base_url="https://api.openai.com/v1",
        key_page_url="https://platform.openai.com/api-keys",
        setup_hint="Create a secret key on the OpenAI platform. The account needs billing or credits.",
        capabilities=TEXT_AND_IMAGE,
        transcribes=True,
    )
    output_limit_field = "max_completion_tokens"
    extra_body: dict[str, Any] = {"store": False}
    transcript_format = "json"
    """The only format that all of OpenAI's own models for speech know."""

    def check_key_format(self, api_key: str) -> str | None:
        return None if api_key.startswith("sk-") else "OpenAI keys start with sk-."

    def parse_error(self, status: int, body: Any, headers: httpx.Headers) -> ProviderError:
        return _parse_error(status, body, headers)

    def usage(self, body: dict[str, Any]) -> TokenUsage | None:
        return _usage(body)

    def describe(self, model: dict[str, Any]) -> DiscoveredModel:
        """OpenAI returns names only: no limits, capabilities or prices."""
        return DiscoveredModel(identifier=str(model["id"]), display_name=str(model["id"]))

    @staticmethod
    def _headers(context: ProviderContext) -> dict[str, str]:
        return {"Authorization": f"Bearer {context.api_key}"}

    async def verify_connection(self, context: ProviderContext) -> None:
        await self.list_models(context)

    async def list_models(self, context: ProviderContext) -> list[DiscoveredModel]:
        body = await request_json(
            context,
            "GET",
            f"{context.base_url}/models",
            headers=self._headers(context),
            parse_error=self.parse_error,
        )
        found = [self.describe(m) for m in body.get("data") or [] if isinstance(m, dict) and m.get("id")]
        return sorted(found, key=lambda model: model.identifier)

    async def find_model(self, context: ProviderContext, identifier: str) -> DiscoveredModel | None:
        return next((m for m in await self.list_models(context) if m.identifier == identifier), None)

    @staticmethod
    def _content(message: ChatMessage) -> str | list[dict[str, Any]]:
        if not message.images:
            return message.content
        images = [
            {"type": "image_url", "image_url": {"url": f"data:{image.media_type};base64,{image.base64}"}}
            for image in message.images
        ]
        return [*images, {"type": "text", "text": message.content}]

    def _body(self, request: GenerationRequest) -> dict[str, Any]:
        messages: list[dict[str, Any]] = [
            {"role": m.role.value, "content": self._content(m)} for m in request.messages
        ]
        if request.system_instruction:
            messages.insert(0, {"role": "system", "content": request.system_instruction})
        return {
            "model": request.model,
            "messages": messages,
            self.output_limit_field: request.max_output_tokens,
            **self.extra_body,
        }

    async def generate(self, context: ProviderContext, request: GenerationRequest) -> GenerationResult:
        body = await request_json(
            context,
            "POST",
            f"{context.base_url}/chat/completions",
            headers=self._headers(context),
            body=self._body(request),
            parse_error=self.parse_error,
        )
        usage = self.usage(body)
        choice = next(iter(body.get("choices") or []), None)
        if choice is None:
            raise ProviderError(ErrorCategory.UNKNOWN, may_be_billed=True, usage=usage)
        message = choice.get("message") or {}
        text = message.get("content") or message.get("refusal") or ""
        reason = _finish_reason(choice.get("finish_reason")) or FinishReason.OTHER
        return GenerationResult(text, reason, usage)

    async def stream(
        self, context: ProviderContext, request: GenerationRequest
    ) -> AsyncIterator[StreamChunk]:
        body = self._body(request) | {"stream": True, "stream_options": {"include_usage": True}}
        async with open_event_stream(
            context,
            f"{context.base_url}/chat/completions",
            headers=self._headers(context),
            body=body,
            parse_error=self.parse_error,
        ) as events:
            async for data in events:
                if data == "[DONE]":
                    return
                event = decode_event(data)
                if event.get("error"):
                    error = self.parse_error(500, event, httpx.Headers())
                    error.may_be_billed = True
                    raise error
                # The chunk that carries the usage has no choices.
                choice: dict[str, Any] = next(iter(event.get("choices") or []), {})
                delta = choice.get("delta") or {}
                yield StreamChunk(
                    delta.get("content") or delta.get("refusal") or "",
                    _finish_reason(choice.get("finish_reason")),
                    self.usage(event),
                )

    async def transcribe(self, context: ProviderContext, request: SpeechRequest) -> list[SpokenPart]:
        form = {"model": request.model, "response_format": self.transcript_format, "temperature": "0"}
        if request.language:
            form["language"] = request.language
        if request.hint:
            form["prompt"] = request.hint
        body = await request_json(
            context,
            "POST",
            f"{context.base_url}/audio/transcriptions",
            headers=self._headers(context),
            form=form,
            files={"file": ("speech.wav", request.sound, "audio/wav")},
            parse_error=self.parse_error,
        )
        if isinstance(parts := body.get("segments"), list):
            return [
                SpokenPart(
                    str(part["text"]).strip(),
                    float(part.get("no_speech_prob") or 0),
                    float(part.get("avg_logprob") or 0),
                )
                for part in parts
            ]
        return [SpokenPart(str(body["text"]).strip())]


class OpenAICompatibleAdapter(OpenAIAdapter):
    info = AdapterInfo(
        type="openai_compatible",
        display_name="OpenAI-compatible server",
        description="Any server that offers /models and /chat/completions, hosted or local.",
        default_base_url=None,
        key_page_url=None,
        setup_hint="Enter the address up to and including /v1, and the key that server expects.",
        capabilities=TEXT_AND_IMAGE,
        transcribes=True,
    )
    # Compatible servers commonly know only the older field, and may refuse fields they do not know.
    output_limit_field = "max_tokens"
    extra_body: dict[str, Any] = {}
    # Whisper says in this format how sure it is.
    transcript_format = "verbose_json"

    def check_key_format(self, api_key: str) -> str | None:
        return None
