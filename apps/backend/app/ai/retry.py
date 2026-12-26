"""Decides between trying again, moving to the fallback model and giving up."""

import secrets
import time
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from app.ai.adapters.base import ProviderError
from app.ai.types import Target
from app.models.enums import ErrorCategory

_TEMPORARY = {ErrorCategory.NETWORK, ErrorCategory.PROVIDER_UNAVAILABLE, ErrorCategory.RATE_LIMITED}
_WHOLE_PROVIDER = {ErrorCategory.INVALID_CREDENTIAL, ErrorCategory.QUOTA_EXHAUSTED}
_REST_SECONDS = {
    ErrorCategory.NETWORK: 30.0,
    ErrorCategory.PROVIDER_UNAVAILABLE: 30.0,
    ErrorCategory.RATE_LIMITED: 30.0,
    ErrorCategory.TIMEOUT: 60.0,
}
_LONGEST_REST = 600.0


@dataclass(frozen=True)
class RetryManager:
    max_retries: int
    another_model_left: bool = False
    base_delay: float = 0.5
    max_delay: float = 8.0

    def delay_before_retry(self, error: ProviderError, retries_done: int) -> float | None:
        """Seconds to wait, or ``None`` when the same model must not be tried again."""
        if retries_done >= self.max_retries or error.category not in _TEMPORARY or error.may_be_billed:
            return None
        if self.another_model_left and error.category is ErrorCategory.RATE_LIMITED:
            return None  # the next model answers sooner than this one recovers
        if error.retry_after is not None:
            return error.retry_after if error.retry_after <= self.max_delay else None
        ceiling = min(self.base_delay * 2**retries_done, self.max_delay)
        return ceiling * (0.5 + secrets.randbelow(501) / 1000)

    @staticmethod
    def may_fall_back(error: ProviderError) -> bool:
        """Another model would block the same content, so do not pay to find out.

        A request that one provider does not accept is different: it may be too long for a free limit there,
        or have a picture that this model cannot read.
        """
        return error.category is not ErrorCategory.CONTENT_BLOCKED

    @staticmethod
    def affects_whole_provider(error: ProviderError) -> bool:
        return error.category in _WHOLE_PROVIDER


class RestingModels:
    """Models that just failed for a passing reason. They go behind the others for a while, so that the next
    question does not wait for them again. Kept in memory: after a restart every model has its place again."""

    def __init__(self) -> None:
        self._until: dict[uuid.UUID, float] = {}

    def in_order(self, targets: Sequence[Target]) -> list[Target]:
        now = time.monotonic()
        self._until = {model: until for model, until in self._until.items() if until > now}
        return sorted(targets, key=lambda target: target.model_id in self._until)

    def failed(self, target: Target, error: ProviderError) -> None:
        if error.category not in _REST_SECONDS:
            return
        seconds = min(error.retry_after or _REST_SECONDS[error.category], _LONGEST_REST)
        self._until[target.model_id] = time.monotonic() + seconds

    def answered(self, target: Target) -> None:
        self._until.pop(target.model_id, None)
