"""Builds the prompt and keeps it inside the configured and the model's own limits."""

import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.ai.adapters.base import ChatMessage, GenerationRequest, MessageRole
from app.ai.types import Target
from app.services.settings import RuntimeSettings

_TOKENS_PER_MESSAGE = 4
_MIN_OUTPUT_TOKENS = 16


def estimate_tokens(text: str) -> int:
    """A cautious guess that needs no provider-specific tokenizer.

    One token per three UTF-8 bytes overestimates English (about four letters per token) and treats each
    Tamil or Hindi letter as a whole token.
    """
    return math.ceil(len(text.encode()) / 3)


@dataclass(frozen=True)
class Prompt:
    request: GenerationRequest
    input_tokens: int
    """Estimated."""


def build_prompt(
    target: Target, settings: RuntimeSettings, history: Sequence[ChatMessage], message: str
) -> Prompt | None:
    """Keep the newest history that fits. Return ``None`` when even the message alone does not fit."""
    output = min(settings.max_output_tokens, target.max_output_tokens or settings.max_output_tokens)
    room = settings.max_context_tokens
    if target.context_window is not None:
        output = min(output, max(target.context_window // 2, _MIN_OUTPUT_TOKENS))
        room = min(room, target.context_window - output)

    used = estimate_tokens(settings.system_instruction) + estimate_tokens(message) + 2 * _TOKENS_PER_MESSAGE
    if used > room:
        return None
    kept: list[ChatMessage] = []
    for earlier in reversed(
        history[-settings.max_history_messages :] if settings.max_history_messages else []
    ):
        cost = estimate_tokens(earlier.content) + _TOKENS_PER_MESSAGE
        if used + cost > room:
            break
        kept.append(earlier)
        used += cost
    # Providers expect a conversation to open with the user.
    while kept and kept[-1].role is not MessageRole.USER:
        used -= estimate_tokens(kept.pop().content) + _TOKENS_PER_MESSAGE
    request = GenerationRequest(
        model=target.model_identifier,
        messages=[*reversed(kept), ChatMessage(MessageRole.USER, message)],
        max_output_tokens=output,
        system_instruction=settings.system_instruction or None,
    )
    return Prompt(request, used)
