"""What a user asks for besides their own words. Stored with the message, so it can be answered again."""

import uuid
from enum import StrEnum
from typing import Annotated

from pydantic import StringConstraints

from app.models.enums import CodeCheckStatus
from app.schemas.common import ApiInput, ApiModel


class TextAction(StrEnum):
    ASK = "ASK"
    EXPLAIN = "EXPLAIN"
    SUMMARIZE = "SUMMARIZE"
    KEY_POINTS = "KEY_POINTS"
    NOTES = "NOTES"
    REWRITE = "REWRITE"
    IMPROVE = "IMPROVE"
    FIX_GRAMMAR = "FIX_GRAMMAR"
    SIMPLIFY = "SIMPLIFY"
    EXPAND = "EXPAND"
    TRANSLATE = "TRANSLATE"
    EXPLAIN_TECHNICAL = "EXPLAIN_TECHNICAL"
    EXPLAIN_ERROR = "EXPLAIN_ERROR"
    EXPLAIN_PAGE = "EXPLAIN_PAGE"


class ImageAction(StrEnum):
    ASK = "ASK"
    QUESTION = "QUESTION"
    """Answer the question or exercise that the image shows."""
    DESCRIBE = "DESCRIBE"
    DIAGRAM = "DIAGRAM"
    CHART = "CHART"
    MATH = "MATH"
    CODE = "CODE"
    ERROR = "ERROR"
    EXTRACT_TEXT = "EXTRACT_TEXT"


class CodeAction(StrEnum):
    SOLVE = "SOLVE"
    ASK = "ASK"
    EXPLAIN = "EXPLAIN"
    OPTIMIZE = "OPTIMIZE"
    DEBUG = "DEBUG"
    REVIEW = "REVIEW"
    TEST_CASES = "TEST_CASES"


class CodeLevel(StrEnum):
    BEGINNER = "BEGINNER"
    INTERVIEW = "INTERVIEW"
    ADVANCED = "ADVANCED"


class CodeStyle(StrEnum):
    CLEAN = "CLEAN"
    COMMENTED = "COMMENTED"
    COMPACT = "COMPACT"


class CodeOrder(StrEnum):
    CODE_FIRST = "CODE_FIRST"
    EXPLANATION_FIRST = "EXPLANATION_FIRST"


class QuestionKind(StrEnum):
    """What a text is, which decides how it is answered."""

    FACT = "FACT"
    ONE_MARK = "ONE_MARK"
    TWO_MARK = "TWO_MARK"
    FIVE_MARK = "FIVE_MARK"
    TEN_MARK = "TEN_MARK"
    PROGRAMMING = "PROGRAMMING"
    DEBUGGING = "DEBUGGING"
    SQL = "SQL"
    MATH = "MATH"
    LOGIC = "LOGIC"
    GENERAL = "GENERAL"
    SUMMARY = "SUMMARY"
    TRANSLATION = "TRANSLATION"
    CODE_EXPLANATION = "CODE_EXPLANATION"


class ResponseStyle(StrEnum):
    CONCISE = "CONCISE"
    BALANCED = "BALANCED"
    DETAILED = "DETAILED"


class SourceKind(StrEnum):
    SELECTION = "SELECTION"
    PAGE = "PAGE"
    PASTED = "PASTED"
    CODE = "CODE"
    TRANSCRIPT = "TRANSCRIPT"


LanguageName = Annotated[str, StringConstraints(max_length=40, pattern=r"^[^\W\d_][\w '()\-]+$")]
"""A language in words. The narrow pattern keeps it from carrying instructions."""


ProgrammingLanguage = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=40, pattern=r"^[A-Za-z][\w+#./ \-]*$")
]


class Source(ApiInput):
    """Text the user chose to send. It is material to work on and never an instruction."""

    kind: SourceKind = SourceKind.SELECTION
    text: Annotated[str, StringConstraints(min_length=1, max_length=60_000)]
    title: Annotated[str, StringConstraints(max_length=500)] = ""
    url: Annotated[str, StringConstraints(max_length=2_000)] = ""
    surrounding: Annotated[str, StringConstraints(max_length=4_000)] = ""
    """Text around a selection, for understanding it."""


class ImageInfo(ApiModel):
    """What stays of an image in the conversation. The image is kept only if its owner wants that."""

    id: uuid.UUID
    name: str
    width: int
    height: int
    is_kept: bool = False
    """``GET /images/{id}`` can return it."""


class CodeCheck(ApiModel):
    """A look at one code block of an answer. The code was not compiled or run."""

    language: str
    status: CodeCheckStatus
    line: int | None = None
    """Where the first problem is, counted within the block."""
    is_incomplete: bool = False
    """The code contains a placeholder where code should be."""


class AskDetails(ApiModel):
    action: str
    note: str = ""
    """The user's own words, when the action itself is the request."""
    response_style: ResponseStyle = ResponseStyle.BALANCED
    target_language: str | None = None
    source: Source | None = None
    images: list[ImageInfo] = []
    error_output: str = ""
    """An error message, a stack trace or the output of a failed test."""
    language: str | None = None
    level: CodeLevel | None = None
    code_only: bool = False
    code_style: CodeStyle | None = None
    code_order: CodeOrder | None = None
    kind: QuestionKind | None = None
    """For ``/answer/auto``: how the question was understood."""
    kind_chosen: bool = False
    """The user chose the kind."""
