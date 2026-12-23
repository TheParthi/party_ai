"""Turns what a user asked for into what a model is told.

Templates live here and nowhere else: clients send the name of an action, never a prompt.
"""

import uuid
from dataclasses import dataclass

from app.ai.adapters.base import ImageData
from app.ai.prompts.base import (
    FORMAT_RULE,
    IMAGE_RULE,
    STYLES,
    Template,
    material_rule,
    wrap_material,
    wrap_source,
)
from app.ai.prompts.code import CODE_ONLY, CODE_STYLES, CODE_TEMPLATES, LEVELS, ORDERS
from app.ai.prompts.image import IMAGE_TEMPLATES
from app.ai.prompts.kinds import CLASSIFY, KIND_TEMPLATES
from app.ai.prompts.meeting import MEETING_CODE_TEMPLATE, MEETING_TEMPLATE
from app.ai.prompts.text import HISTORY_SUMMARY, TEXT_TEMPLATES
from app.models.enums import TaskType
from app.schemas.asks import AskDetails, CodeAction, ImageInfo, QuestionKind, Source

__all__ = [
    "ANSWER",
    "CLASSIFY_CATEGORY",
    "HISTORY_CATEGORY",
    "MEETING",
    "Ask",
    "Brief",
    "PreparedImage",
    "Turn",
    "material_rule",
    "request_line",
    "wrap_material",
    "write_brief",
]

HISTORY_CATEGORY = "HISTORY_SUMMARY"
"""Not something a user can ask for. The orchestrator uses it to shorten long conversations."""

CLASSIFY_CATEGORY = "CLASSIFY"
"""Not something a user can ask for either. It finds out what kind of question a text is."""

ANSWER = "ANSWER"
"""Answer a question in the way that its kind needs. ``AskDetails.kind`` names the template."""

MEETING = "MEETING"
"""Suggest an answer to a question from a meeting."""

_TEMPLATES: dict[TaskType, dict[str, Template]] = {
    TaskType.GENERAL_TEXT: {
        **TEXT_TEMPLATES,
        HISTORY_CATEGORY: HISTORY_SUMMARY,
        CLASSIFY_CATEGORY: CLASSIFY,
        MEETING: MEETING_TEMPLATE,
    },
    TaskType.IMAGE: IMAGE_TEMPLATES,
    TaskType.CODING: {**CODE_TEMPLATES, MEETING: MEETING_CODE_TEMPLATE},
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
    task_type: TaskType = TaskType.GENERAL_TEXT


def _template(ask: Ask) -> Template:
    if ask.details.action == ANSWER:
        return KIND_TEMPLATES[ask.details.kind or QuestionKind.GENERAL]
    return _TEMPLATES[ask.task_type][ask.details.action]


def request_line(ask: Ask) -> str:
    """How the question reads in the conversation and to the model."""
    details = ask.details
    request = _template(ask).request.format(
        target_language=details.target_language or "English",
        language=details.language or "a suitable language",
    )
    return "\n\n".join(part for part in (request, ask.message) if part)


def write_brief(ask: Ask) -> Brief:
    template, details = _template(ask), ask.details
    if template.is_bare:
        rules = [template.instruction]
    elif details.code_only:
        rules = [CODE_ONLY]
    else:
        rules = [template.instruction, FORMAT_RULE]
        if not template.has_own_format:
            rules.append(STYLES[details.response_style])
        if details.level:
            rules.append(LEVELS[details.level])
        if details.code_order and details.action == CodeAction.SOLVE:
            rules.append(ORDERS[details.code_order])
    if details.code_style:
        rules.append(CODE_STYLES[details.code_style])
    if details.language:
        rules.append(f"The programming language is {details.language}.")
    text = request_line(ask)
    if details.error_output:
        text += "\n\n" + wrap_material("error message or program output", details.error_output)
    turn = Turn(text, details.source, ask.images)
    if ask.task_type is TaskType.IMAGE:
        rules.append(IMAGE_RULE)
    return Brief(template, "\n\n".join(rules), turn, ask.task_type)
