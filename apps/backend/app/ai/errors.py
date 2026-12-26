"""Failures of an AI request, worded for the person who made it.

Ordinary users learn what to do next, not which provider failed or why. Administrators find the
category in the usage record.
"""

import math

from app.ai.adapters.base import ProviderError
from app.core.errors import AppError
from app.models.enums import ErrorCategory


class RejectedError(AppError):
    """Refused by our own rules before any provider was called."""


class AiDisabledError(RejectedError):
    status_code = 503
    code = "ai_disabled"

    def __init__(self) -> None:
        super().__init__("AI requests are turned off by an administrator.")


class NoModelAvailableError(RejectedError):
    status_code = 503
    code = "no_model_available"

    def __init__(self) -> None:
        super().__init__("No AI model is available for this request. Ask an administrator to check it.")


class MessageTooLongError(RejectedError):
    status_code = 422
    code = "message_too_long"

    def __init__(self, message: str = "The message is too long for the available model.") -> None:
        super().__init__(message)


class ImageNeededError(RejectedError):
    status_code = 409
    code = "image_needed"

    def __init__(self) -> None:
        super().__init__("The image of this question is no longer kept. Send it again.")


class BudgetExceededError(RejectedError):
    status_code = 402
    code = "budget_exhausted"


class UnpricedModelError(RejectedError):
    status_code = 503
    code = "price_unknown"

    def __init__(self) -> None:
        super().__init__("The model's price is not configured. Ask an administrator to set it.")


class GenerationFailedError(AppError):
    """Every permitted attempt failed."""

    def __init__(self, cause: ProviderError) -> None:
        status, code, message = _PUBLIC.get(cause.category, _UNAVAILABLE)
        wait = cause.retry_after or 0
        if cause.category is ErrorCategory.RATE_LIMITED and wait > _A_MOMENT:
            message = f"The AI service has reached its limit. Try again in about {_span(wait)}."
        super().__init__(message, code=code, status_code=status)
        self.category = cause.category


_A_MOMENT = 60.0
"""Seconds. A limit for a whole day lasts longer, and then the person reads how long."""


def _span(seconds: float) -> str:
    minutes = math.ceil(seconds / 60)
    return f"{minutes} minutes" if minutes < 90 else f"{math.ceil(minutes / 60)} hours"


_UNAVAILABLE = (502, "ai_unavailable", "The AI service could not answer. Try again in a moment.")
_BUSY = (503, "ai_busy", "The AI service is busy. Try again in a moment.")
_NEEDS_ADMIN = (
    503,
    "ai_needs_attention",
    "The AI service needs an administrator. The reason is in the console, under Usage & Billing.",
)
"""Trying again does not help."""
_NO_CREDIT = (
    503,
    "ai_no_credit",
    "The account at the AI service has no credit or free allowance left. An administrator can add credit "
    "there, or add another model.",
)
_PUBLIC = {
    ErrorCategory.UNSUPPORTED_MODEL: _NEEDS_ADMIN,
    ErrorCategory.INVALID_CREDENTIAL: _NEEDS_ADMIN,
    ErrorCategory.UNAUTHORIZED: _NEEDS_ADMIN,
    ErrorCategory.QUOTA_EXHAUSTED: _NO_CREDIT,
    ErrorCategory.TIMEOUT: (504, "ai_timeout", "The AI service took too long to answer. Try again."),
    ErrorCategory.RATE_LIMITED: _BUSY,
    ErrorCategory.PROVIDER_UNAVAILABLE: _BUSY,
    ErrorCategory.CONTENT_BLOCKED: (
        422,
        "content_blocked",
        "The AI service declined to answer this message. Rephrase it and try again.",
    ),
    ErrorCategory.INVALID_REQUEST: (422, "request_refused", "The AI service could not accept this message."),
}

RETRYABLE_CODES = {"ai_unavailable", "ai_busy", "ai_timeout"}
