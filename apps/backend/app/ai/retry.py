"""Decides between trying again, moving to the fallback model and giving up."""

import secrets
from dataclasses import dataclass

from app.ai.adapters.base import ProviderError
from app.models.enums import ErrorCategory

_TEMPORARY = {ErrorCategory.NETWORK, ErrorCategory.PROVIDER_UNAVAILABLE, ErrorCategory.RATE_LIMITED}
_CALLERS_FAULT = {ErrorCategory.INVALID_REQUEST, ErrorCategory.CONTENT_BLOCKED}
_WHOLE_PROVIDER = {ErrorCategory.INVALID_CREDENTIAL, ErrorCategory.QUOTA_EXHAUSTED}


@dataclass(frozen=True)
class RetryManager:
    max_retries: int
    base_delay: float = 0.5
    max_delay: float = 8.0

    def delay_before_retry(self, error: ProviderError, retries_done: int) -> float | None:
        """Seconds to wait, or ``None`` when the same model must not be tried again."""
        if retries_done >= self.max_retries or error.category not in _TEMPORARY or error.may_be_billed:
            return None
        if error.retry_after is not None:
            return error.retry_after if error.retry_after <= self.max_delay else None
        ceiling = min(self.base_delay * 2**retries_done, self.max_delay)
        return ceiling * (0.5 + secrets.randbelow(501) / 1000)

    @staticmethod
    def may_fall_back(error: ProviderError) -> bool:
        """Another model would refuse the same content, so do not pay to find out."""
        return error.category not in _CALLERS_FAULT

    @staticmethod
    def affects_whole_provider(error: ProviderError) -> bool:
        return error.category in _WHOLE_PROVIDER
