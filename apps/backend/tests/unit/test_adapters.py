"""Adapters against recorded wire formats. The invalid-key bodies were captured from the live services."""

import json
from collections.abc import AsyncIterator
from dataclasses import replace
from typing import Any

import httpx
import pytest

from app.ai.adapters.anthropic import AnthropicAdapter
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
from app.ai.adapters.hosted import GrokAdapter, GroqAdapter, OpenRouterAdapter
from app.ai.adapters.openai import OpenAIAdapter, OpenAICompatibleAdapter
from app.models.enums import ErrorCategory, Thinking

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

GROK_INVALID_KEY = {
    "code": "invalid-argument",
    "error": "Incorrect API key provided. You can obtain an API key from https://console.x.ai.",
}


def claude_error(kind: str, **more: Any) -> dict[str, Any]:
    return {"type": "error", "error": {"type": kind, "message": "x", **more}}


CLAUDE_NO_CREDIT = {
    "type": "error",
    "error": {
        "type": "invalid_request_error",
        "message": "Your credit balance is too low to access the Anthropic API. See Plans & Billing.",
    },
}
CLAUDE_SPEND_LIMIT = claude_error("rate_limit_error", details={"error_code": "enforced_spend_limit_reached"})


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


THINKING = replace(REQUEST, thinking=Thinking.LOW)
THINKS = {"reasoning_effort": "low", "include_reasoning": False}


async def test_only_groq_is_asked_to_think() -> None:
    choice = {"message": {"content": "ok"}, "finish_reason": "stop"}
    for adapter in (OpenAIAdapter(), OpenAICompatibleAdapter(), OpenRouterAdapter(), GroqAdapter()):
        for request, is_asked in ((REQUEST, False), (THINKING, isinstance(adapter, GroqAdapter))):
            server = Server(body={"choices": [choice]})
            await adapter.generate(server.context(), request)
            assert (THINKS.items() <= server.sent.items()) is is_asked
            assert is_asked or not THINKS.keys() & server.sent.keys()


async def test_a_model_that_cannot_think_is_asked_again_without_it() -> None:
    bodies: list[dict[str, Any]] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        if "reasoning_effort" in bodies[-1]:
            return httpx.Response(400, json={"error": {"type": "invalid_request_error"}})
        choice = {"message": {"content": "ok"}, "delta": {"content": "ok"}, "finish_reason": "stop"}
        if bodies[-1].get("stream"):
            return httpx.Response(200, content=sse({"choices": [choice]}, "[DONE]"))
        return httpx.Response(200, json={"choices": [choice]})

    http = httpx.AsyncClient(transport=httpx.MockTransport(answer))
    context = ProviderContext(http, KEY, "https://llm.test/v1", httpx.Timeout(5))
    assert (await GroqAdapter().generate(context, THINKING)).text == "ok"
    assert "".join([c.text async for c in GroqAdapter().stream(context, THINKING)]) == "ok"
    assert ["reasoning_effort" in body for body in bodies] == [True, False, True, False]


async def test_other_failures_of_a_thinking_model_are_not_repeated() -> None:
    server = Server(429, {"error": {"code": "rate_limit_exceeded"}})
    with pytest.raises(ProviderError) as caught:
        await GroqAdapter().generate(server.context(), THINKING)
    assert caught.value.category is ErrorCategory.RATE_LIMITED and "reasoning_effort" in server.sent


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


# --- Claude ----------------------------------------------------------------------------------


async def test_claude_generate() -> None:
    usage = {"input_tokens": 10, "cache_read_input_tokens": 5, "output_tokens": 7}
    content = [{"type": "thinking", "thinking": "", "signature": "x"}, {"type": "text", "text": "Because."}]
    server = Server(body={"content": content, "stop_reason": "end_turn", "usage": usage})
    result = await AnthropicAdapter().generate(server.context(), REQUEST)
    assert (result.text, result.finish_reason) == ("Because.", FinishReason.STOP)
    assert result.usage == TokenUsage(15, 7)
    assert server.request is not None
    assert server.request.url == "https://llm.test/v1/messages"
    assert server.request.headers["x-api-key"] == KEY
    assert server.request.headers["anthropic-version"] == "2026-10-21"
    assert "authorization" not in server.request.headers
    assert server.sent == {
        "model": "model-a",
        "max_tokens": 50,
        "system": "Be brief.",
        "messages": [
            {"role": "user", "content": "Hi"},
            {"role": "assistant", "content": "Hello"},
            {"role": "user", "content": "Why?"},
        ],
    }


async def test_claude_gets_a_picture() -> None:
    server = Server(body={"content": [], "stop_reason": "refusal"})
    picture = ChatMessage(MessageRole.USER, "What is it?", (ImageData("image/png", b"abc"),))
    result = await AnthropicAdapter().generate(server.context(), GenerationRequest("m", [picture], 50))
    assert result.finish_reason is FinishReason.CONTENT_FILTER and result.usage is None
    source = {"type": "base64", "media_type": "image/png", "data": "YWJj"}
    assert server.sent["messages"][0]["content"] == [
        {"type": "image", "source": source},
        {"type": "text", "text": "What is it?"},
    ]
    assert "system" not in server.sent


def claude_events(*after: Any) -> bytes:
    def delta(**value: Any) -> dict[str, Any]:
        return {"type": "content_block_delta", "index": 0, "delta": value}

    return sse(
        {"type": "message_start", "message": {"usage": {"input_tokens": 9, "output_tokens": 1}}},
        {"type": "ping"},
        delta(type="thinking_delta", thinking="secret thoughts"),
        delta(type="text_delta", text="Be"),
        delta(type="text_delta", text="cause"),
        *after,
    )


async def test_claude_stream() -> None:
    end = {"type": "message_delta", "delta": {"stop_reason": "max_tokens"}, "usage": {"output_tokens": 15}}
    server = Server(raw=claude_events(end, {"type": "message_stop"}))
    chunks = await collect(AnthropicAdapter(), server)
    assert "".join(c.text for c in chunks) == "Because"
    assert [c.usage for c in chunks if c.usage] == [TokenUsage(9, 15)]
    assert chunks[-1].finish_reason is FinishReason.LENGTH
    assert server.sent["stream"] is True


async def test_error_inside_a_claude_stream() -> None:
    broken = {"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}
    with pytest.raises(ProviderError) as caught:
        await collect(AnthropicAdapter(), Server(raw=claude_events(broken)))
    assert caught.value.category is ErrorCategory.PROVIDER_UNAVAILABLE and caught.value.may_be_billed


async def test_claude_models() -> None:
    model = {"id": "claude-a", "display_name": "Claude A", "max_input_tokens": 1000, "max_tokens": 100}
    server = Server(body={"data": [model], "has_more": False, "last_id": "claude-a"})
    (found,) = await AnthropicAdapter().list_models(server.context())
    assert (found.display_name, found.context_window, found.max_output_tokens) == ("Claude A", 1000, 100)
    missing = Server(404, {"type": "error", "error": {"type": "not_found_error"}})
    assert await AnthropicAdapter().find_model(missing.context(), "claude-b") is None


# --- Grok, Groq and OpenRouter ---------------------------------------------------------------


async def test_grok_bills_thinking_that_only_the_total_contains() -> None:
    choice = {"message": {"content": "Hi"}, "finish_reason": "stop"}
    counts = {"prompt_tokens": 32, "completion_tokens": 9, "total_tokens": 151}
    server = Server(body={"choices": [choice], "usage": counts})
    result = await GrokAdapter().generate(server.context(), REQUEST)
    assert result.usage == TokenUsage(32, 119)


@pytest.mark.parametrize(
    ("adapter", "model", "limits"),
    [
        (GrokAdapter(), {"id": "m", "context_length": 9}, (9, None)),
        (GroqAdapter(), {"id": "m", "context_window": 9, "max_completion_tokens": 5}, (9, 5)),
        (
            OpenRouterAdapter(),
            {"id": "m", "context_length": 9, "top_provider": {"max_completion_tokens": 5}},
            (9, 5),
        ),
    ],
)
async def test_hosted_services_tell_their_limits(
    adapter: ProviderAdapter, model: dict[str, Any], limits: tuple[int, int | None]
) -> None:
    (found,) = await adapter.list_models(Server(body={"data": [model]}).context())
    assert (found.context_window, found.max_output_tokens) == limits


async def test_openrouter_checks_the_key_and_not_the_public_list() -> None:
    server = Server(body={"data": {"label": "x"}})
    await OpenRouterAdapter().verify_connection(server.context())
    assert server.request is not None and server.request.url == "https://llm.test/v1/key"


def test_a_key_of_another_service_is_noticed() -> None:
    right = {
        AnthropicAdapter: "sk-ant-x",
        GrokAdapter: "xai-x",
        GroqAdapter: "gsk_x",
        OpenRouterAdapter: "sk-or-x",
    }
    for adapter, key in right.items():
        assert adapter().check_key_format(key) is None
        assert adapter().check_key_format("AIza-x") is not None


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
        (AnthropicAdapter(), 401, claude_error("authentication_error"), ErrorCategory.INVALID_CREDENTIAL),
        (AnthropicAdapter(), 402, claude_error("billing_error"), ErrorCategory.QUOTA_EXHAUSTED),
        (AnthropicAdapter(), 429, claude_error("rate_limit_error"), ErrorCategory.RATE_LIMITED),
        (AnthropicAdapter(), 400, CLAUDE_NO_CREDIT, ErrorCategory.QUOTA_EXHAUSTED),
        (AnthropicAdapter(), 400, claude_error("invalid_request_error"), ErrorCategory.INVALID_REQUEST),
        (AnthropicAdapter(), 429, CLAUDE_SPEND_LIMIT, ErrorCategory.QUOTA_EXHAUSTED),
        (AnthropicAdapter(), 529, claude_error("overloaded_error"), ErrorCategory.PROVIDER_UNAVAILABLE),
        (AnthropicAdapter(), 502, None, ErrorCategory.PROVIDER_UNAVAILABLE),
        (GrokAdapter(), 400, GROK_INVALID_KEY, ErrorCategory.INVALID_CREDENTIAL),
        (GrokAdapter(), 400, {"code": "x", "error": "Something else"}, ErrorCategory.INVALID_REQUEST),
        (GroqAdapter(), 401, OPENAI_INVALID_KEY, ErrorCategory.INVALID_CREDENTIAL),
        (OpenRouterAdapter(), 401, {"error": {"code": 401}}, ErrorCategory.INVALID_CREDENTIAL),
        (OpenRouterAdapter(), 402, {"error": {"code": 402}}, ErrorCategory.QUOTA_EXHAUSTED),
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


async def test_claude_names_the_refused_field_and_not_its_content() -> None:
    body = {"error": {"type": "invalid_request_error", "message": "messages.0.content: secret words"}}
    error = await failure(AnthropicAdapter(), Server(400, body))
    assert error.provider_code == "invalid_request_error:messages.0.content"


async def test_a_rate_limit_says_which_one_and_nothing_else() -> None:
    message = (
        "Rate limit reached for model `m` in organization `org_secret` on tokens per day (TPD): "
        "Limit 5, Used 3, Requested 4"
    )
    body = {"error": {"message": message, "type": "tokens", "code": "rate_limit_exceeded"}}
    assert (await failure(GroqAdapter(), Server(429, body))).provider_code == (
        "rate_limit_exceeded:tokens per day (limit 5, used 3, requested 4)"
    )
    body["error"]["message"] = "Slow down, sk-secret"
    assert (await failure(OpenAIAdapter(), Server(429, body))).provider_code == "rate_limit_exceeded"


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
