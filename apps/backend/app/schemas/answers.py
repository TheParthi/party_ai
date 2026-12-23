import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.ai.adapters.base import FinishReason
from app.models.enums import CostStatus, Currency, MessageAuthor, MessageStatus, TokenSource
from app.schemas.common import ApiInput, ApiModel


class TextQuestion(ApiInput):
    message: Annotated[str, StringConstraints(min_length=1, max_length=50_000)]
    conversation_id: uuid.UUID | None = None
    """Leave out to start a new conversation."""
    stream: bool = False
    """True makes POST /answer/text behave like POST /answer/text/stream."""


class TokenCounts(ApiModel):
    """Null when the provider did not report them and they cannot be estimated."""

    input: int | None
    output: int | None
    total: int | None
    source: TokenSource


class Cost(ApiModel):
    amount: Decimal | None
    currency: Currency
    status: CostStatus


class AnswerMeta(ApiModel):
    request_id: uuid.UUID
    conversation_id: uuid.UUID | None
    """Null only when the conversation was deleted while the answer was being written."""
    message_id: uuid.UUID | None
    provider: str
    model: str
    used_fallback: bool
    finish_reason: FinishReason
    tokens: TokenCounts
    cost: Cost
    latency_ms: int


class Answer(AnswerMeta):
    answer: str


class StreamStart(ApiModel):
    """Event `start`: a model has begun to answer."""

    request_id: uuid.UUID
    conversation_id: uuid.UUID
    provider: str
    model: str
    used_fallback: bool


class StreamDelta(ApiModel):
    """Event `delta`: the next piece of the answer."""

    text: str


class StreamDone(AnswerMeta):
    """Event `done`: the answer is complete and saved."""


class StreamError(ApiModel):
    """Event `error`: the answer stopped. No further events follow."""

    code: str
    message: str
    request_id: uuid.UUID
    retryable: bool


class StreamEvents(ApiModel):
    """The stream is a sequence of Server-Sent Events. This lists the JSON data of each event by its name."""

    start: StreamStart
    delta: StreamDelta
    done: StreamDone
    error: StreamError


class ConversationCreate(ApiInput):
    title: Annotated[str, StringConstraints(min_length=1, max_length=120)] = "New conversation"


class ConversationUpdate(ApiInput):
    title: Annotated[str, StringConstraints(min_length=1, max_length=120)]


class ConversationOut(ApiModel):
    id: uuid.UUID
    title: str
    created_at: datetime
    updated_at: datetime


class MessageOut(ApiModel):
    id: uuid.UUID
    sequence: int
    author: MessageAuthor
    content: str
    status: MessageStatus
    model_name: str | None
    created_at: datetime


class ConversationDetail(ConversationOut):
    messages: list[MessageOut]
    total_messages: Annotated[int, Field(ge=0)]


StreamEventName = Literal["start", "delta", "done", "error"]
