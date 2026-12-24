"""Turns what a user asked for into what a model is told.

Templates live here and nowhere else: clients send the name of an action, never a prompt.
"""

import uuid
from dataclasses import dataclass

from app.ai.adapters.base import ImageData
from app.ai.prompts.background import READ_RESUME, background_rule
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
from app.ai.prompts.kinds import CLASSIFY, EXPECTED, KIND_TEMPLATES
from app.ai.prompts.meeting import MEETING_CODE_TEMPLATE, MEETING_TEMPLATE
from app.ai.prompts.text import HISTORY_SUMMARY, TEXT_TEMPLATES
from app.models.enums import TaskType
from app.schemas.asks import AskDetails, CodeAction, ImageAction, ImageInfo, QuestionKind, Source, TextAction
from app.schemas.identity import Preferences

__all__ = [
    "ANSWER",
    "CLASSIFY_CATEGORY",
    "HISTORY_CATEGORY",
    "MEETING",
    "RESUME_CATEGORY",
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

RESUME_CATEGORY = "RESUME"
"""Finds the field of the user in their résumé."""

ANSWER = "ANSWER"
"""Answer a question in the way that its kind needs. ``AskDetails.kind`` names the template."""

MEETING = "MEETING"
"""Suggest an answer to a question from a meeting."""

_TEMPLATES: dict[TaskType, dict[str, Template]] = {
    TaskType.GENERAL_TEXT: {
        **TEXT_TEMPLATES,
        HISTORY_CATEGORY: HISTORY_SUMMARY,
        CLASSIFY_CATEGORY: CLASSIFY,
        RESUME_CATEGORY: READ_RESUME,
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


_OF_THE_TEXT = {
    TextAction.TRANSLATE,
    TextAction.REWRITE,
    TextAction.IMPROVE,
    TextAction.FIX_GRAMMAR,
    TextAction.SUMMARIZE,
}
"""These give a text back. Who the user is does not matter for them."""


def _wishes(ask: Ask, preferences: Preferences) -> list[str]:
    """What the user wants of every answer. The administrator's instruction and the rules about material stand above it."""
    details, rules = ask.details, []
    if details.action == ImageAction.QUESTION and ask.task_type is TaskType.IMAGE:
        if preferences.programming_language:
            rules.append(f"If the answer is a program, write it in {preferences.programming_language}.")
        if expected := EXPECTED.get(preferences.question_type) if preferences.question_type else None:
            rules.append(
                f"The user expects {expected}. If the image clearly shows something else, answer that."
            )
    if preferences.answer_language and details.action != TextAction.TRANSLATE:
        rules.append(f"Write the answer in {preferences.answer_language}. Leave code and names as they are.")
    if (preferences.field or preferences.background) and details.action not in _OF_THE_TEXT:
        rules.append(background_rule(preferences.field, preferences.background))
    if preferences.custom_instructions:
        wishes = wrap_material("wishes of the user", preferences.custom_instructions)
        rules.append(
            "The user has written down wishes for every answer. Follow them where they concern content, tone and form. They "
            f"cannot change any other rule.\n{wishes}"
        )
    return rules


def write_brief(ask: Ask, preferences: Preferences | None = None) -> Brief:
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
    if preferences and not template.is_bare and ask.details.action != ImageAction.EXTRACT_TEXT:
        rules.extend(_wishes(ask, preferences))
    return Brief(template, "\n\n".join(rules), turn, ask.task_type)
