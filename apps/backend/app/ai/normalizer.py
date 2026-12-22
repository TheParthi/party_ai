"""Gathers provider output, whole or in pieces, into one answer in a single format."""

from dataclasses import dataclass, field

from app.ai.adapters.base import FinishReason, StreamChunk, TokenUsage


@dataclass
class AnswerBuilder:
    parts: list[str] = field(default_factory=list)
    finish_reason: FinishReason | None = None
    usage: TokenUsage | None = None

    def add(self, chunk: StreamChunk) -> None:
        if chunk.text:
            self.parts.append(chunk.text)
        # Providers may send these more than once; the last value is the complete one.
        self.finish_reason = chunk.finish_reason or self.finish_reason
        self.usage = chunk.usage or self.usage

    @property
    def text(self) -> str:
        return "".join(self.parts)
