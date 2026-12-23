"""Adapters against recorded wire formats. The invalid-key bodies were captured from the live services."""

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest

from app.ai.adapters.base import (
    ChatMessage,
    FinishReason,
    GenerationRequest,
    ImageData,
    MessageRole,
    ProviderAdapter,
    ProviderContext,
    ProviderError,
    StreamChunk,
    TokenUsage,
)
from app.ai.adapters.gemini import GeminiAdapter
from app.ai.adapters.openai import OpenAIAdapter, OpenAICompatibleAdapter
from app.models.enums import ErrorCategory

KEY = "sk-test-not-a-real-key"
REQUEST = GenerationRequest(
    model="model-a",
    system_instruction="Be brief.",
    max_output_tokens=50,
    messages=[
        ChatMessage(MessageRole.USER, "Hi"),
        ChatMessage(MessageRole.ASSISTANT, "Hello"),
        ChatMessage(MessageRole.USER, "Why?"),
    ],
)
GEMINI_INVALID_KEY = {
    "error": {
        "code": 400,
        "message": "API key not valid. Please pass a valid API key.",
        "status": "INVALID_ARGUMENT",
        "details": [
            {
                "@type": "type.googleapis.com/google.rpc.ErrorInfo",
                "reason": "API_KEY_INVALID",
                "domain": "googleapis.com",
            },
            {"@type": "type.googleapis.com/google.rpc.LocalizedMessage", "locale": "en-US"},
        ],
    }
}
OPENAI_INVALID_KEY = {
    "error": {
        "message": "Incorrect API key provided: sk-fake-***hape.",
        "type": "invalid_request_error",
        "param": None,
        "code": "invalid_api_key",
    }
}


class Server:
    """Answers every request the same way and remembers the last one."""

    def __init__(
        self, status: int = 200, body: Any = None, *, raw: bytes | None = None, **headers: str
    ) -> None:
        self.reply = (status, raw if raw is not None else json.dumps(body).encode(), headers)
        self.request: httpx.Request | None = None

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.request = request
        status, content, headers = self.reply

        async def in_small_pieces() -> AsyncIterator[bytes]:
            for start in range(0, len(content), 7):
                yield content[start : start + 7]

        return httpx.Response(
            status, content=in_small_pieces(), headers={k.replace("_", "-"): v for k, v in headers.items()}
        )

    def context(self) -> ProviderContext:
        http = httpx.AsyncClient(transport=httpx.MockTransport(self.handle))
        return ProviderContext(http, KEY, "https://llm.test/v1", httpx.Timeout(5))

    @property
    def sent(self) -> Any:
        assert self.request is not None
        return json.loads(self.request.content)


def sse(*events: Any) -> bytes:
    lines = [e if isinstance(e, str) else json.dumps(e, ensure_ascii=False) for e in events]
    return "".join(f"data: {line}\r\n\r\n" for line in lines).encode()


async def collect(adapter: ProviderAdapter, server: Server) -> list[StreamChunk]:
    return [chunk async for chunk in adapter.stream(server.context(), REQUEST)]


async def failure(adapter: ProviderAdapter, server: Server) -> ProviderError:
    with pytest.raises(ProviderError) as caught:
        await adapter.generate(server.context(), REQUEST)
    return caught.value


def candidate(text: str, finish: str | None = None, **extra: Any) -> dict[str, Any]:
    content = {"role": "model", "parts": [{"text": text}]}
    return {"candidates": [{"content": content, **({"finishReason": finish} if finish else {})}], **extra}


# --- Gemini ----------------------------------------------------------------------------------


async def test_gemini_generate() -> None:
    body = candidate("Because.", "STOP")
    body["candidates"][0]["content"]["parts"].insert(0, {"text": "secret thoughts", "thought": True})
    body["usageMetadata"] = {
        "promptTokenCount": 10,
        "candidatesTokenCount": 4,
        "thoughtsTokenCount": 6,
        "totalTokenCount": 20,
    }
    server = Server(body=body)
    result = await GeminiAdapter().generate(server.context(), REQUEST)
    assert result.text == "Because."
    assert result.finish_reason is FinishReason.STOP
    assert result.usage == TokenUsage(10, 10)  # thinking tokens are billed as output
    assert server.request is not None
    assert server.request.url == "https://llm.test/v1/models/model-a:generateContent"
    assert server.request.headers["x-goog-api-key"] == KEY
    assert server.sent == {
        "contents": [
            {"role": "user", "parts": [{"text": "Hi"}]},
            {"role": "model", "parts": [{"text": "Hello"}]},
            {"role": "user", "parts": [{"text": "Why?"}]},
        ],
        "generationConfig": {"maxOutputTokens": 50},
        "systemInstruction": {"parts": [{"text": "Be brief."}]},
    }


async def test_gemini_stream() -> None:
    usage = {"promptTokenCount": 10, "candidatesTokenCount": 3}
    server = Server(raw=sse(candidate("One\u2028"), candidate("தமிழ்", "STOP", usageMetadata=usage)))
    chunks = await collect(GeminiAdapter(), server)
    assert "".join(c.text for c in chunks) == "One\u2028தமிழ்"
    assert (chunks[-1].finish_reason, chunks[-1].usage) == (FinishReason.STOP, TokenUsage(10, 3))
    assert server.request is not None and server.request.url.query == b"alt=sse"


async def test_gemini_reports_a_blocked_prompt() -> None:
    error = await failure(GeminiAdapter(), Server(body={"promptFeedback": {"blockReason": "SAFETY"}}))
    assert error.category is ErrorCategory.CONTENT_BLOCKED


async def test_gemini_model_discovery_follows_pages() -> None:
    pages = [
        {
            "models": [
                {
                    "name": "models/chat-a",
                    "displayName": "Chat A",
                    "inputTokenLimit": 1000,
                    "outputTokenLimit": 100,
                    "supportedGenerationMethods": ["generateContent"],
                }
            ],
            "nextPageToken": "next",
        },
        {"models": [{"name": "models/embed-a", "supportedGenerationMethods": ["embedContent"]}]},
    ]
    seen: list[str | None] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.params.get("pageToken"))
        return httpx.Response(200, json=pages[len(seen) - 1])

    http = httpx.AsyncClient(transport=httpx.MockTransport(handle))
    models = await GeminiAdapter().list_models(
        ProviderContext(http, KEY, "https://llm.test/v1", httpx.Timeout(5))
    )
    assert seen == [None, "next"]
    assert [(m.identifier, m.supports_generation) for m in models] == [("chat-a", True), ("embed-a", False)]
    assert (models[0].context_window, models[0].max_output_tokens) == (1000, 100)


async def test_gemini_find_model_distinguishes_missing_from_broken() -> None:
    adapter = GeminiAdapter()
    assert await adapter.find_model(Server(404, {"error": {"code": 404}}).context(), "nope") is None
    with pytest.raises(ProviderError) as caught:
        await adapter.find_model(Server(400, GEMINI_INVALID_KEY).context(), "model-a")
    assert caught.value.category is ErrorCategory.INVALID_CREDENTIAL


async def test_model_identifiers_cannot_change_the_request_path() -> None:
    server = Server(body={"name": "models/x"})
    await GeminiAdapter().find_model(server.context(), "../files/x?y")
    assert server.request is not None
    assert server.request.url.raw_path == b"/v1/models/..%2Ffiles%2Fx%3Fy"


# --- OpenAI ----------------------------------------------------------------------------------


async def test_openai_generate() -> None:
    usage = {"prompt_tokens": 12, "completion_tokens": 9, "total_tokens": 21}
    choice = {"message": {"role": "assistant", "content": "Because."}, "finish_reason": "length"}
    server = Server(body={"choices": [choice], "usage": usage})
    result = await OpenAIAdapter().generate(server.context(), REQUEST)
    assert (result.text, result.finish_reason) == ("Because.", FinishReason.LENGTH)
    assert result.usage == TokenUsage(12, 9)
    assert server.request is not None
    assert server.request.headers["authorization"] == f"Bearer {KEY}"
    assert [m["role"] for m in server.sent["messages"]] == ["system", "user", "assistant", "user"]
    assert server.sent["max_completion_tokens"] == 50
    assert server.sent["store"] is False


WITH_IMAGE = GenerationRequest(
    model="model-a",
    max_output_tokens=50,
    messages=[ChatMessage(MessageRole.USER, "What is it?", (ImageData("image/png", b"png"),))],
)


async def test_images_in_the_format_of_each_provider() -> None:
    choice = {"message": {"content": "A box."}, "finish_reason": "stop"}
    for adapter in (OpenAIAdapter(), OpenAICompatibleAdapter()):
        server = Server(body={"choices": [choice]})
        await adapter.generate(server.context(), WITH_IMAGE)
        assert server.sent["messages"][0]["content"] == [
            {"type": "image_url", "image_url": {"url": "data:image/png;base64,cG5n"}},
            {"type": "text", "text": "What is it?"},
        ]
    server = Server(body=candidate("A box.", "STOP"))
    await GeminiAdapter().generate(server.context(), WITH_IMAGE)
    assert server.sent["contents"][0]["parts"] == [
        {"inlineData": {"mimeType": "image/png", "data": "cG5n"}},
        {"text": "What is it?"},
    ]


async def test_compatible_servers_get_only_common_fields() -> None:
    server = Server(body={"choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}]})
    result = await OpenAICompatibleAdapter().generate(server.context(), REQUEST)
    assert result.usage is None  # not reported, so not invented
    assert set(server.sent) == {"model", "messages", "max_tokens"}


async def test_openai_stream() -> None:
    server = Server(
        raw=sse(
            {"choices": [{"delta": {"role": "assistant", "content": ""}, "finish_reason": None}]},
            {"choices": [{"delta": {"content": "Be"}}]},
            {"choices": [{"delta": {"content": "cause"}}]},
            {"choices": [{"delta": {}, "finish_reason": "stop"}]},
            {"choices": [], "usage": {"prompt_tokens": 5, "completion_tokens": 2}},
            "[DONE]",
        )
    )
    chunks = await collect(OpenAIAdapter(), server)
    assert "".join(c.text for c in chunks) == "Because"
    assert [c.finish_reason for c in chunks if c.finish_reason] == [FinishReason.STOP]
    assert chunks[-1].usage == TokenUsage(5, 2)
    assert server.sent["stream_options"] == {"include_usage": True}


async def test_error_inside_an_openai_stream() -> None:
    server = Server(raw=sse({"choices": [{"delta": {"content": "Be"}}]}, {"error": {"code": "server_error"}}))
    with pytest.raises(ProviderError) as caught:
        await collect(OpenAIAdapter(), server)
    assert caught.value.category is ErrorCategory.PROVIDER_UNAVAILABLE and caught.value.may_be_billed


# --- Errors ----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("adapter", "status", "body", "expected"),
    [
        (GeminiAdapter(), 400, GEMINI_INVALID_KEY, ErrorCategory.INVALID_CREDENTIAL),
        (GeminiAdapter(), 400, {"error": {"status": "INVALID_ARGUMENT"}}, ErrorCategory.INVALID_REQUEST),
        (GeminiAdapter(), 401, {"error": {"code": "authentication"}}, ErrorCategory.INVALID_CREDENTIAL),
        (GeminiAdapter(), 403, {"error": {"status": "PERMISSION_DENIED"}}, ErrorCategory.UNAUTHORIZED),
        (GeminiAdapter(), 404, {"error": {"status": "NOT_FOUND"}}, ErrorCategory.UNSUPPORTED_MODEL),
        (GeminiAdapter(), 429, {"error": {"status": "RESOURCE_EXHAUSTED"}}, ErrorCategory.RATE_LIMITED),
        (GeminiAdapter(), 503, None, ErrorCategory.PROVIDER_UNAVAILABLE),
        (OpenAIAdapter(), 401, OPENAI_INVALID_KEY, ErrorCategory.INVALID_CREDENTIAL),
        (OpenAIAdapter(), 403, {}, ErrorCategory.UNAUTHORIZED),
        (OpenAIAdapter(), 404, {"error": {"code": "model_not_found"}}, ErrorCategory.UNSUPPORTED_MODEL),
        (OpenAIAdapter(), 429, {"error": {"code": "rate_limit_exceeded"}}, ErrorCategory.RATE_LIMITED),
        (OpenAIAdapter(), 429, {"error": {"type": "insufficient_quota"}}, ErrorCategory.QUOTA_EXHAUSTED),
        (OpenAIAdapter(), 500, "not an object", ErrorCategory.PROVIDER_UNAVAILABLE),
        (OpenAIAdapter(), 302, None, ErrorCategory.UNKNOWN),
    ],
)
async def test_errors_are_normalized(
    adapter: ProviderAdapter, status: int, body: Any, expected: ErrorCategory
) -> None:
    error = await failure(adapter, Server(status, body))
    assert error.category is expected
    assert not error.may_be_billed
    with pytest.raises(ProviderError) as streamed:
        await collect(adapter, Server(status, body))
    assert streamed.value.category is expected


async def test_retry_hints() -> None:
    assert (await failure(OpenAIAdapter(), Server(429, {}, retry_after="7"))).retry_after == 7
    assert (await failure(OpenAIAdapter(), Server(503, {}, retry_after_ms="250"))).retry_after == 0.25
    past = await failure(OpenAIAdapter(), Server(503, {}, retry_after="Wed, 21 Oct 2015 07:28:00 GMT"))
    assert past.retry_after == 0
    assert (await failure(OpenAIAdapter(), Server(429, {}, retry_after="soon"))).retry_after is None
    detail = {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "31.5s"}
    gemini = await failure(GeminiAdapter(), Server(429, {"error": {"details": [detail]}}))
    assert gemini.retry_after == 31.5


@pytest.mark.parametrize(
    ("raised", "expected", "may_be_billed"),
    [
        (httpx.ConnectError("x"), ErrorCategory.NETWORK, False),
        (httpx.ConnectTimeout("x"), ErrorCategory.NETWORK, False),
        (httpx.ReadTimeout("x"), ErrorCategory.TIMEOUT, True),
        (httpx.RemoteProtocolError("x"), ErrorCategory.NETWORK, True),
    ],
)
async def test_transport_failures(raised: Exception, expected: ErrorCategory, may_be_billed: bool) -> None:
    def explode(_: httpx.Request) -> httpx.Response:
        raise raised

    http = httpx.AsyncClient(transport=httpx.MockTransport(explode))
    context = ProviderContext(http, KEY, "https://llm.test/v1", httpx.Timeout(5))
    with pytest.raises(ProviderError) as caught:
        await OpenAIAdapter().generate(context, REQUEST)
    assert (caught.value.category, caught.value.may_be_billed) == (expected, may_be_billed)
    assert KEY not in repr(context)


async def test_a_success_that_is_not_json_is_an_error() -> None:
    error = await failure(OpenAIAdapter(), Server(raw=b"<html>proxy</html>"))
    assert error.category is ErrorCategory.UNKNOWN
