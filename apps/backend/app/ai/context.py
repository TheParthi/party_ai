"""Builds the prompt and keeps it inside the configured and the model's own limits."""

import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.ai.adapters.base import ChatMessage, GenerationRequest, MessageRole
from app.ai.prompts import Brief, PreparedImage, Turn, material_rule, wrap_material
from app.ai.types import Target
from app.models.enums import TaskType, Thinking
from app.services.settings import RuntimeSettings

_TOKENS_PER_MESSAGE = 4
_MIN_OUTPUT_TOKENS = 16
_MIN_SOURCE_TOKENS = 200
"""A shorter piece of a source is not worth sending."""
_BYTES_PER_TOKEN = 3


def estimate_tokens(text: str) -> int:
    """A cautious guess that needs no provider-specific tokenizer.

    One token per three UTF-8 bytes overestimates English (about four letters per token) and treats each
    Tamil or Hindi letter as a whole token.
    """
    return math.ceil(len(text.encode()) / _BYTES_PER_TOKEN)


def estimate_image_tokens(image: PreparedImage) -> int:
    """Providers count images differently, so take the highest of their published methods."""
    tiles = {side: math.ceil(image.width / side) * math.ceil(image.height / side) for side in (512, 768)}
    return max(tiles[512] * 170 + 85, tiles[768] * 258, math.ceil(image.width * image.height / 750))


@dataclass(frozen=True)
class HistoryMessage:
    role: MessageRole
    turn: Turn


@dataclass(frozen=True)
class Prompt:
    request: GenerationRequest
    input_tokens: int
    """Estimated."""
    source_shortened: bool = False
    """Only the first part of the user's material fitted."""
    history_kept: int = 0


def _fit(turn: Turn, room: int) -> tuple[str, bool] | None:
    """The turn's text, with its source shortened if that is what it takes. ``None`` when it cannot fit."""
    whole = turn.render()
    if estimate_tokens(whole) <= room:
        return whole, False
    if turn.source is None:
        return None
    left = room - estimate_tokens(turn.render(""))
    if left < _MIN_SOURCE_TOKENS:
        return None
    start = turn.source.text.encode()[: left * _BYTES_PER_TOKEN - 3].decode(errors="ignore")
    return turn.render(start), True


def build_prompt(
    target: Target,
    settings: RuntimeSettings,
    history: Sequence[HistoryMessage],
    brief: Brief,
    summary: str = "",
) -> Prompt | None:
    """Keep the newest history that fits. Return ``None`` when even the question alone does not fit."""
    coding = brief.task_type is TaskType.CODING
    long = coding or brief.template.long_answer
    output = settings.coding_max_output_tokens if long else settings.max_output_tokens
    output = min(output, target.max_output_tokens or output)
    # Images come on top of the limit for text. A large one alone could otherwise use it up.
    image_tokens = sum(estimate_image_tokens(image) for image in brief.turn.images)
    room = settings.max_context_tokens + image_tokens
    if target.context_window is not None:
        output = min(output, max(target.context_window // 2, _MIN_OUTPUT_TOKENS))
        room = min(room, target.context_window - output)

    # The rules of the template come last, so that they win over what an administrator adds.
    own = settings.coding_instruction if coding else ""
    instructions = (settings.system_instruction, own, brief.system)
    system = "\n\n".join(part for part in instructions if part)
    if summary:
        system += "\n\nNotes about the earlier part of this conversation:\n" + wrap_material("notes", summary)
    rule = material_rule(system, brief.turn.render(), *(earlier.turn.render() for earlier in history))
    used = estimate_tokens(system + rule) + image_tokens + 2 * _TOKENS_PER_MESSAGE
    fitted = _fit(brief.turn, room - used)
    if fitted is None:
        return None
    question, shortened = fitted
    used += estimate_tokens(question)
    kept: list[ChatMessage] = []
    for earlier in reversed(
        history[-settings.max_history_messages :] if settings.max_history_messages else []
    ):
        piece = _fit(earlier.turn, room - used - _TOKENS_PER_MESSAGE)
        if piece is None:
            break
        kept.append(ChatMessage(earlier.role, piece[0]))
        used += estimate_tokens(piece[0]) + _TOKENS_PER_MESSAGE
    # Providers expect a conversation to open with the user.
    while kept and kept[-1].role is not MessageRole.USER:
        used -= estimate_tokens(kept.pop().content) + _TOKENS_PER_MESSAGE
    system += material_rule(system, question, *(message.content for message in kept))
    ask = ChatMessage(MessageRole.USER, question, tuple(image.data for image in brief.turn.images))
    request = GenerationRequest(
        model=target.model_identifier,
        messages=[*reversed(kept), ask],
        max_output_tokens=output,
        system_instruction=system,
        thinking=settings.image_thinking if brief.template.is_solved else Thinking.AUTOMATIC,
    )
    return Prompt(request, used, shortened, len(kept))
