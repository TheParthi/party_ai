"""Listening to a meeting, and suggesting what to answer."""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.asks import ResponseStyle
from app.schemas.common import ApiInput, ApiModel


class QuestionCategory(StrEnum):
    TECHNICAL = "TECHNICAL"
    CODING = "CODING"
    PROJECT = "PROJECT"
    FOLLOW_UP = "FOLLOW_UP"
    CLARIFICATION = "CLARIFICATION"
    GENERAL = "GENERAL"


class SoundSource(StrEnum):
    MICROPHONE = "MICROPHONE"
    """What the user says."""
    MEETING = "MEETING"
    """What the others say: the sound of a browser tab or of the computer."""


class SpeechStart(ApiInput):
    """The first message on ``/speech/stream``. The token is here because an address can end up in logs."""

    token: Annotated[str, StringConstraints(max_length=4_000)] = Field(repr=False)
    sources: Annotated[list[SoundSource], Field(min_length=1, max_length=2)]
    """The first byte of every binary message is a position in this list."""


class SpeechCommand(ApiInput):
    command: Literal["pause", "resume", "stop"]


class SpeechReady(ApiModel):
    type: Literal["ready"] = "ready"
    model: str
    languages: list[str]
    max_minutes: int


class SpeechText(ApiModel):
    type: Literal["partial", "final"]
    source: SoundSource
    number: int
    """A partial text and the final text that replaces it have the same number and source."""
    text: str
    start: float
    """Seconds since listening began."""
    end: float
    work_ms: int
    """How long recognizing took."""


class SpeechQuestion(ApiModel):
    type: Literal["question"] = "question"
    source: SoundSource
    number: int
    """The final text it was found in."""
    text: str
    category: QuestionCategory
    start: float


class SpeechProblem(ApiModel):
    """Sent before the server closes the connection."""

    type: Literal["problem"] = "problem"
    code: str
    message: str


class SpeechBehind(ApiModel):
    """The server is too slow. This much sound was left out."""

    type: Literal["behind"] = "behind"
    seconds: float


class SpeechEvents(ApiModel):
    """The events of ``/speech/stream``, which OpenAPI cannot describe itself."""

    ready: SpeechReady
    text: SpeechText
    question: SpeechQuestion
    behind: SpeechBehind
    problem: SpeechProblem


class SpeechSupport(ApiModel):
    model: str
    languages: list[str]
    max_minutes: int


class TranscriptLine(ApiInput):
    source: SoundSource
    text: Annotated[str, StringConstraints(min_length=1, max_length=4_000)]


class MeetingQuestion(ApiInput):
    """A question that was asked in a meeting. Nothing of it is stored."""

    question: Annotated[str, StringConstraints(min_length=1, max_length=2_000)]
    category: QuestionCategory = QuestionCategory.GENERAL
    transcript: Annotated[list[TranscriptLine], Field(max_length=200)] = []
    """What was said before, oldest first. The newest lines count when it is too long."""
    notes: Annotated[str, StringConstraints(max_length=4_000)] = ""
    """What the user wrote about themselves or the meeting."""
    response_style: ResponseStyle | None = None
    stream: bool = False
