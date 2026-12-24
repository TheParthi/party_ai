"""What providers say about their limits, and forecasts."""

from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.ai.adapters.http import read_quota
from app.core.periods import forecast


@pytest.mark.parametrize(
    ("value", "seconds"),
    [("2h24m0s", 8640), ("7.66s", 7.66), ("120ms", 0.12), ("1d", 86_400), ("6m0s", 360), ("30", 30)],
)
def test_resets_in_every_form(value: str, seconds: float) -> None:
    headers = {"x-ratelimit-remaining-requests": "1", "x-ratelimit-reset-requests": value}
    quota = read_quota(httpx.Headers(headers))
    assert quota and quota.requests_reset_at
    assert abs((quota.requests_reset_at - datetime.now(UTC)).total_seconds() - seconds) < 1


def test_anthropic_names() -> None:
    headers = {
        "anthropic-ratelimit-requests-limit": "50",
        "anthropic-ratelimit-requests-remaining": "49",
        "anthropic-ratelimit-requests-reset": "2030-01-01T00:00:00Z",
        "anthropic-ratelimit-tokens-remaining": "40000",
    }
    quota = read_quota(httpx.Headers(headers))
    assert quota and (quota.requests_limit, quota.requests_left, quota.tokens_left) == (50, 49, 40_000)
    assert quota.requests_reset_at == datetime(2030, 1, 1, tzinfo=UTC)


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"content-type": "application/json"},
        {"x-ratelimit-remaining-requests": "many"},
        {"x-ratelimit-remaining-requests": "-1"},
        {"x-ratelimit-remaining-requests": "9" * 40},
    ],
)
def test_nothing_useful(headers: dict[str, str]) -> None:
    assert read_quota(httpx.Headers(headers)) is None


@pytest.mark.parametrize("reset", ["soon", "", "ms", "9" * 400 + "s", "2030-01-01"])
def test_an_unknown_time_is_left_out(reset: str) -> None:
    headers = {"x-ratelimit-remaining-requests": "5", "x-ratelimit-reset-requests": reset}
    quota = read_quota(httpx.Headers(headers))
    assert quota and quota.requests_reset_at is None


def test_forecast() -> None:
    now, day = datetime.now(UTC), timedelta(days=1)
    assert forecast(10, 5, day, now) == now + 2 * day
    assert forecast(10, 0, day, now) is None
    assert forecast(10, 5, timedelta(0), now) is None
    assert forecast(1e9, 1, day, now) is None
