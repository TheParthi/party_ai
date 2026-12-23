"""What a user asks for besides their own words. Stored with the message, so it can be answered again."""

import uuid
from enum import StrEnum
from typing import Annotated

from pydantic import StringConstraints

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
    DESCRIBE = "DESCRIBE"
    DIAGRAM = "DIAGRAM"
    CHART = "CHART"
    MATH = "MATH"
    CODE = "CODE"
    ERROR = "ERROR"
    EXTRACT_TEXT = "EXTRACT_TEXT"


class ResponseStyle(StrEnum):
    CONCISE = "CONCISE"
    BALANCED = "BALANCED"
    DETAILED = "DETAILED"


class SourceKind(StrEnum):
    SELECTION = "SELECTION"
    PAGE = "PAGE"
    PASTED = "PASTED"


LanguageName = Annotated[str, StringConstraints(max_length=40, pattern=r"^[^\W\d_][\w '()\-]+$")]
"""A language in words. The narrow pattern keeps it from carrying instructions."""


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


class AskDetails(ApiModel):
    action: str
    note: str = ""
    """The user's own words, when the action itself is the request."""
    response_style: ResponseStyle = ResponseStyle.BALANCED
    target_language: str | None = None
    source: Source | None = None
    images: list[ImageInfo] = []
