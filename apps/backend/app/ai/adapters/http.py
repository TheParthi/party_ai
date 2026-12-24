"""HTTP plumbing shared by adapters: transport errors, retry hints and Server-Sent Events."""

import json
import re
from collections.abc import AsyncGenerator, AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

from app.ai.adapters.base import ProviderContext, ProviderError, Quota
from app.models.enums import ErrorCategory

ErrorParser = Callable[[int, Any, httpx.Headers], ProviderError]
_MAX_ERROR_BYTES = 65_536


def category_for_status(status: int) -> ErrorCategory:
    known = {
        400: ErrorCategory.INVALID_REQUEST,
        401: ErrorCategory.INVALID_CREDENTIAL,
        402: ErrorCategory.QUOTA_EXHAUSTED,
        403: ErrorCategory.UNAUTHORIZED,
        408: ErrorCategory.TIMEOUT,
        413: ErrorCategory.INVALID_REQUEST,
        422: ErrorCategory.INVALID_REQUEST,
        429: ErrorCategory.RATE_LIMITED,
    }
    if status in known:
        return known[status]
    return ErrorCategory.PROVIDER_UNAVAILABLE if status >= 500 else ErrorCategory.UNKNOWN


def retry_after_seconds(headers: httpx.Headers) -> float | None:
    """Read ``Retry-After-Ms`` or ``Retry-After``, which is a number of seconds or a date."""
    try:
        if value := headers.get("retry-after-ms"):
            return max(0.0, float(value) / 1000)
        if not (value := headers.get("retry-after")):
            return None
        try:
            return max(0.0, float(value))
        except ValueError:
            when = parsedate_to_datetime(value)
            return max(0.0, (when - datetime.now(UTC)).total_seconds())
    except (ValueError, TypeError):
        return None


_SPAN = re.compile(r"(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?")


def _moment(value: str | None, now: datetime) -> datetime | None:
    """``2h24m0s``, ``7.66s``, ``120ms`` or a number of seconds from now, or a date."""
    if not value:
        return None
    try:
        if (found := _SPAN.fullmatch(value)) and any(found.groups()):
            days, hours, minutes, seconds, thousandths = (float(part or 0) for part in found.groups())
            span = timedelta(
                days=days, hours=hours, minutes=minutes, seconds=seconds, milliseconds=thousandths
            )
            return now + span
        if value.replace(".", "", 1).isdigit():
            return now + timedelta(seconds=float(value))
        when = datetime.fromisoformat(value)
        return when if when.tzinfo else None
    except (ValueError, OverflowError):
        return None


def read_quota(headers: httpx.Headers) -> Quota | None:
    """The limits that OpenAI, Groq and others put into ``x-ratelimit-…``, and Anthropic into names of its
    own. Google does not send any.
    """
    now = datetime.now(UTC)
    values: dict[str, int | datetime | None] = {}
    for kind in ("requests", "tokens"):

        def read(what: str, kind: str = kind) -> str | None:
            other = f"anthropic-ratelimit-{kind}-{what}"
            found: str | None = headers.get(f"x-ratelimit-{what}-{kind}") or headers.get(other)
            return found

        for name, what in (("limit", "limit"), ("left", "remaining")):
            number = read(what)
            is_number = number is not None and number.isdigit() and len(number) < 10
            values[f"{kind}_{name}"] = int(number) if number and is_number else None
        values[f"{kind}_reset_at"] = _moment(read("reset"), now)
    known = any(values[f"{kind}_left"] is not None for kind in ("requests", "tokens"))
    return Quota(**values) if known else None  # type: ignore[arg-type]


def _note(context: ProviderContext, headers: httpx.Headers) -> None:
    if quota := read_quota(headers):
        context.noted.quota = quota


def _transport_error(exc: httpx.TransportError) -> ProviderError:
    if isinstance(exc, httpx.ConnectError | httpx.ConnectTimeout | httpx.PoolTimeout):
        return ProviderError(ErrorCategory.NETWORK)
    if isinstance(exc, httpx.TimeoutException):
        return ProviderError(ErrorCategory.TIMEOUT, may_be_billed=True)
    return ProviderError(ErrorCategory.NETWORK, may_be_billed=True)


def _decode(body: bytes) -> Any:
    try:
        return json.loads(body)
    except ValueError:
        return None


async def request_json(
    context: ProviderContext,
    method: str,
    url: str,
    *,
    headers: dict[str, str],
    parse_error: ErrorParser,
    body: dict[str, Any] | None = None,
    params: dict[str, str] | None = None,
) -> dict[str, Any]:
    try:
        response = await context.http.request(
            method, url, headers=headers, json=body, params=params, timeout=context.timeout
        )
    except httpx.TransportError as exc:
        raise _transport_error(exc) from None
    _note(context, response.headers)
    data = _decode(response.content)
    if not response.is_success:
        raise parse_error(response.status_code, data, response.headers)
    if not isinstance(data, dict):
        raise ProviderError(ErrorCategory.UNKNOWN, http_status=response.status_code, may_be_billed=True)
    return data


@asynccontextmanager
async def open_event_stream(
    context: ProviderContext,
    url: str,
    *,
    headers: dict[str, str],
    parse_error: ErrorParser,
    body: dict[str, Any],
    params: dict[str, str] | None = None,
) -> AsyncIterator[AsyncIterator[str]]:
    """POST and yield the ``data`` of each Server-Sent Event."""
    try:
        async with context.http.stream(
            "POST", url, headers=headers, json=body, params=params, timeout=context.timeout
        ) as response:
            _note(context, response.headers)
            if not response.is_success:
                content = b""
                async for part in response.aiter_bytes():
                    content += part
                    if len(content) > _MAX_ERROR_BYTES:
                        break
                raise parse_error(response.status_code, _decode(content), response.headers)
            yield _event_data(response)
    except httpx.TransportError as exc:
        raise _transport_error(exc) from None


async def _event_data(response: httpx.Response) -> AsyncGenerator[str]:
    """Split on newlines only. ``aiter_lines`` also splits on characters that are legal inside JSON."""
    buffer = b""
    data: list[str] = []
    async for part in response.aiter_bytes():
        buffer += part
        *lines, buffer = buffer.split(b"\n")
        for raw in lines:
            line = raw.rstrip(b"\r").decode("utf-8", errors="replace")
            if line.startswith("data:"):
                data.append(line[5:].removeprefix(" "))
            elif not line and data:
                yield "\n".join(data)
                data = []
    tail = buffer.decode("utf-8", errors="replace").strip()
    if tail.startswith("data:"):
        data.append(tail[5:].strip())
    if data:
        yield "\n".join(data)


def decode_event(data: str) -> dict[str, Any]:
    event = _decode(data.encode())
    if not isinstance(event, dict):
        raise ProviderError(ErrorCategory.UNKNOWN, may_be_billed=True)
    return event
