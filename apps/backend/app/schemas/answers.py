import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import Field, StringConstraints, model_validator

from app.ai.adapters.base import FinishReason
from app.models.enums import CostStatus, Currency, MessageAuthor, MessageStatus, TaskType, TokenSource
from app.schemas.asks import (
    AskDetails,
    CodeAction,
    CodeCheck,
    CodeLevel,
    ImageAction,
    LanguageName,
    ProgrammingLanguage,
    QuestionKind,
    ResponseStyle,
    Source,
    TextAction,
)
from app.schemas.common import ApiInput, ApiModel


class Question(ApiInput):
    message: Annotated[str, StringConstraints(max_length=50_000)] = ""
    conversation_id: uuid.UUID | None = None
    """Leave out to start a new conversation."""
    response_style: ResponseStyle | None = None
    """Null uses the user's preference."""
    stream: bool = False
    """True sends the answer as Server-Sent Events."""


class ImageInput(ApiInput):
    """A new image, or one that is kept with a conversation."""

    data: Annotated[str, StringConstraints(max_length=9_400_000)] | None = Field(default=None, repr=False)
    """Base64, with or without a ``data:`` prefix. PNG, JPEG or WebP."""
    id: uuid.UUID | None = None
    name: Annotated[str, StringConstraints(max_length=200)] = "Image"

    @model_validator(mode="after")
    def check_one_is_given(self) -> Self:
        if bool(self.data) == (self.id is not None):
            raise ValueError("Send either the data of an image or the id of a kept one")
        return self


class ImageQuestion(Question):
    action: ImageAction | None = None
    """Null means ASK when there is a message and DESCRIBE when there is none."""
    images: Annotated[list[ImageInput], Field(min_length=1, max_length=4)]
    save: bool = True
    """False leaves no trace in a conversation. For reading an image before the real question."""

    @model_validator(mode="after")
    def check_question(self) -> Self:
        if self.action is ImageAction.ASK and not self.message:
            raise ValueError("Write a message")
        return self


class CodeQuestion(Question):
    """Code, a problem statement or both. The subclasses fix the action."""

    source: Source | None = None
    """The code (kind CODE), or a problem statement taken from a page or an image."""
    language: ProgrammingLanguage | None = None
    """One of the languages in ``GET /assistant/config``."""
    level: CodeLevel | None = None
    """Null uses the user's preference."""
    error_output: Annotated[str, StringConstraints(max_length=20_000)] = ""
    """The compiler or runtime error, stack trace or failed test that goes with it."""


class CodeInput(CodeQuestion):
    action: Literal[CodeAction.SOLVE, CodeAction.ASK, CodeAction.EXPLAIN, CodeAction.OPTIMIZE] = (
        CodeAction.SOLVE
    )
    code_only: bool = False
    """Only the program, without explanation. For SOLVE and OPTIMIZE."""

    @model_validator(mode="after")
    def check_there_is_something_to_do(self) -> Self:
        if self.action is CodeAction.ASK and not self.message:
            raise ValueError("Write a message")
        if not self.message and self.source is None and not self.error_output:
            raise ValueError("Send a problem or code")
        return self


class CodeToWorkOn(CodeQuestion):
    @model_validator(mode="after")
    def check_there_is_code(self) -> Self:
        if not self.message and self.source is None:
            raise ValueError("Send the code")
        return self


class DebugInput(CodeQuestion):
    @model_validator(mode="after")
    def check_there_is_a_clue(self) -> Self:
        if not self.message and self.source is None and not self.error_output:
            raise ValueError("Send code, an error message or a description")
        return self


class AutoQuestion(Question):
    """Something to answer without saying what it is: a question, an exercise, code, an error or a text."""

    source: Source | None = None
    """The text that was selected. ``message`` then holds what the user adds to it."""
    kind: QuestionKind | None = None
    """Null lets the server find out."""
    language: ProgrammingLanguage | None = None
    """For programming. Null uses the language the text asks for, or the user's preference."""

    @model_validator(mode="after")
    def check_there_is_something_to_do(self) -> Self:
        if not self.message and self.source is None:
            raise ValueError("Send a text")
        return self


class RegenerateInput(ApiInput):
    images: Annotated[list[ImageInput], Field(max_length=4)] = []
    """The images of the question, because the server does not keep them unless the user has chosen that."""
    kind: QuestionKind | None = None
    """Answer it as something else than before."""
    language: ProgrammingLanguage | None = None
    """Write the program in another language."""
    response_style: ResponseStyle | None = None


class TextQuestion(Question):
    action: TextAction = TextAction.ASK
    source: Source | None = None
    """The text the action works on. Without it the action works on ``message``."""
    target_language: LanguageName | None = None
    """For TRANSLATE. Null uses the user's preference."""

    @model_validator(mode="after")
    def check_there_is_something_to_do(self) -> Self:
        if not self.message and (self.action is TextAction.ASK or self.source is None):
            raise ValueError("Write a message")
        return self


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
    """Null when nothing was saved: on request, or because the conversation was deleted meanwhile."""
    message_id: uuid.UUID | None
    provider: str
    model: str
    used_fallback: bool
    finish_reason: FinishReason
    tokens: TokenCounts
    cost: Cost
    latency_ms: int
    source_shortened: bool
    """Only the first part of the attached text fitted into the request."""
    kind: QuestionKind | None = None
    """For ``/answer/auto``: how the question was understood."""
    language: str | None = None
    """The programming language of the answer."""
    code_checks: list[CodeCheck]
    """For CODING: what a parser says about each code block. Nothing was compiled or run."""


class Answer(AnswerMeta):
    answer: str


class StreamStart(ApiModel):
    """Event `start`: a model has begun to answer."""

    request_id: uuid.UUID
    conversation_id: uuid.UUID | None
    """Null when the request asked not to be saved."""
    provider: str
    model: str
    used_fallback: bool
    kind: QuestionKind | None = None
    language: str | None = None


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
    task_type: TaskType | None
    details: AskDetails | None
    """For questions: the action, its options and the text it was about."""
    code_checks: list[CodeCheck]
    """For answers to CODING questions."""
    created_at: datetime


class ConversationDetail(ConversationOut):
    messages: list[MessageOut]
    total_messages: Annotated[int, Field(ge=0)]


StreamEventName = Literal["start", "delta", "done", "error"]
