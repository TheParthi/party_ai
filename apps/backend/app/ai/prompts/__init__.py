"""Turns what a user asked for into what a model is told.

Templates live here and nowhere else: clients send the name of an action, never a prompt.
"""

from dataclasses import dataclass

from app.ai.prompts.base import FORMAT_RULE, MATERIAL_RULE, STYLES, Template, wrap_material, wrap_source
from app.ai.prompts.text import HISTORY_SUMMARY, TEXT_TEMPLATES
from app.models.enums import TaskType
from app.schemas.asks import AskDetails, Source

__all__ = ["HISTORY_CATEGORY", "Ask", "Brief", "Turn", "request_line", "wrap_material", "write_brief"]

HISTORY_CATEGORY = "HISTORY_SUMMARY"
"""Not something a user can ask for. The orchestrator uses it to shorten long conversations."""

_TEMPLATES: dict[TaskType, dict[str, Template]] = {
    TaskType.GENERAL_TEXT: {**TEXT_TEMPLATES, HISTORY_CATEGORY: HISTORY_SUMMARY},
}


@dataclass(frozen=True)
class Ask:
    """One question. ``message`` holds the user's words and is empty when a button said it all."""

    task_type: TaskType
    message: str
    details: AskDetails


@dataclass(frozen=True)
class Turn:
    """What one message says to the model. The source is kept apart because it may be shortened to fit."""

    text: str
    source: Source | None = None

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
    rules = [template.instruction, STYLES[ask.details.response_style], FORMAT_RULE, MATERIAL_RULE]
    return Brief(template, "\n\n".join(rules), Turn(request_line(ask), ask.details.source))
