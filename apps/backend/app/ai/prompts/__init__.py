"""Turns what a user asked for into what a model is told.

Templates live here and nowhere else: clients send the name of an action, never a prompt.
"""

import uuid
from dataclasses import dataclass

from app.ai.adapters.base import ImageData
from app.ai.prompts.base import (
    FORMAT_RULE,
    IMAGE_RULE,
    MATERIAL_RULE,
    STYLES,
    Template,
    wrap_material,
    wrap_source,
)
from app.ai.prompts.image import IMAGE_TEMPLATES
from app.ai.prompts.text import HISTORY_SUMMARY, TEXT_TEMPLATES
from app.models.enums import TaskType
from app.schemas.asks import AskDetails, ImageInfo, Source

__all__ = [
    "HISTORY_CATEGORY",
    "Ask",
    "Brief",
    "PreparedImage",
    "Turn",
    "request_line",
    "wrap_material",
    "write_brief",
]

HISTORY_CATEGORY = "HISTORY_SUMMARY"
"""Not something a user can ask for. The orchestrator uses it to shorten long conversations."""

_TEMPLATES: dict[TaskType, dict[str, Template]] = {
    TaskType.GENERAL_TEXT: {**TEXT_TEMPLATES, HISTORY_CATEGORY: HISTORY_SUMMARY},
    TaskType.IMAGE: IMAGE_TEMPLATES,
}


@dataclass(frozen=True)
class PreparedImage:
    """An image that has been checked. It lives in memory for the length of one request."""

    id: uuid.UUID
    name: str
    width: int
    height: int
    data: ImageData
    is_new: bool = True
    """False for one that is already kept."""

    @property
    def info(self) -> ImageInfo:
        return ImageInfo(id=self.id, name=self.name, width=self.width, height=self.height)


@dataclass(frozen=True)
class Ask:
    """One question. ``message`` holds the user's words and is empty when a button said it all."""

    task_type: TaskType
    message: str
    details: AskDetails
    images: tuple[PreparedImage, ...] = ()


@dataclass(frozen=True)
class Turn:
    """What one message says to the model. The source is kept apart because it may be shortened to fit."""

    text: str
    source: Source | None = None
    images: tuple[PreparedImage, ...] = ()

    def render(self, source_text: str | None = None) -> str:
        source = self.source
        if source is None:
            return self.text
        if source_text is not None:
            source = source.model_copy(update={"text": source_text, "surrounding": ""})
        return f"{self.text}\n\n{wrap_source(source)}"


@dataclass(frozen=True)
class Brief:
    template: Template
    system: str
    turn: Turn


def _template(ask: Ask) -> Template:
    return _TEMPLATES[ask.task_type][ask.details.action]


def request_line(ask: Ask) -> str:
    """How the question reads in the conversation and to the model."""
    request = _template(ask).request.format(target_language=ask.details.target_language or "English")
    return "\n\n".join(part for part in (request, ask.message) if part)


def write_brief(ask: Ask) -> Brief:
    template = _template(ask)
    safety = IMAGE_RULE if ask.task_type is TaskType.IMAGE else MATERIAL_RULE
    rules = [template.instruction, STYLES[ask.details.response_style], FORMAT_RULE, safety]
    return Brief(template, "\n\n".join(rules), Turn(request_line(ask), ask.details.source, ask.images))
