"""Finds out what kind of question a text is, and turns it into the request that answers it best.

First ``question_form`` reads the form of the text, which costs nothing. When that does not decide, a model is
asked. The user can always change the kind.
"""

import asyncio
import logging
import re
import uuid
from dataclasses import replace

from app.ai.orchestrator import Orchestrator
from app.ai.prompts import ANSWER, CLASSIFY_CATEGORY, Ask
from app.ai.question_form import READ_CHARS, look, programming_language
from app.ai.types import AiRequest
from app.core.errors import AppError, InvalidInputError
from app.models.enums import TaskType
from app.schemas.asks import (
    AskDetails,
    CodeAction,
    QuestionKind,
    ResponseStyle,
    Source,
    SourceKind,
    TextAction,
)
from app.schemas.identity import Preferences
from app.services.settings import RuntimeSettings

logger = logging.getLogger("app.ai")

MAX_WAIT_SECONDS = 8
"""How long a model may take to classify. After that the best guess is used."""


async def classify(
    orchestrator: Orchestrator, user_id: uuid.UUID, text: str, reads: str, settings: RuntimeSettings
) -> QuestionKind:
    guess = look(text, reads)
    if guess.is_sure or not settings.classify_with_ai:
        return guess.kind
    details = AskDetails(
        action=CLASSIFY_CATEGORY,
        response_style=ResponseStyle.CONCISE,
        target_language=reads,
        source=Source(kind=SourceKind.PASTED, text=text[:READ_CHARS]),
    )
    request = AiRequest(user_id, Ask(TaskType.GENERAL_TEXT, "", details), None, streamed=False, save=False)
    try:
        async with asyncio.timeout(MAX_WAIT_SECONDS):
            reply = (await orchestrator.answer(request)).answer
    except (AppError, TimeoutError) as exc:
        # The usage record has the details. The question itself may still be answered.
        logger.info("classified_by_form", extra={"error": getattr(exc, "code", "timeout")})
        return guess.kind
    named = [kind for kind in QuestionKind if re.search(rf"\b{kind}\b", reply)]
    return named[0] if len(named) == 1 else guess.kind


def offered_language(name: str | None, settings: RuntimeSettings) -> str | None:
    """The language as the administrator writes it."""
    if name is None:
        return None
    known = {language.casefold(): language for language in settings.coding_languages}
    if name.casefold() not in known:
        raise InvalidInputError(f"Choose one of these languages: {', '.join(settings.coding_languages)}.")
    return known[name.casefold()]


def language_to_write(text: str, preferences: Preferences, settings: RuntimeSettings) -> str:
    """The language a problem asks for, else the preferred one, else the first."""
    known = {language.casefold(): language for language in settings.coding_languages}
    asked = programming_language(text) if preferences.detect_programming_language else None
    for name in (asked, preferences.programming_language):
        if name and name.casefold() in known:
            return known[name.casefold()]
    return settings.coding_languages[0]


def shape(
    kind: QuestionKind,
    words: str,
    source: Source | None,
    *,
    chosen: bool,
    language: str | None,
    style: ResponseStyle | None,
    preferences: Preferences,
    settings: RuntimeSettings,
) -> Ask:
    """The request that answers this kind of question, among those the assistant already has."""
    details = AskDetails(
        action=ANSWER,
        response_style=style or preferences.response_style,
        source=source,
        kind=kind,
        kind_chosen=chosen,
    )
    coding = {
        QuestionKind.PROGRAMMING: CodeAction.SOLVE,
        QuestionKind.SQL: CodeAction.SOLVE,
        QuestionKind.DEBUGGING: CodeAction.DEBUG,
        QuestionKind.CODE_EXPLANATION: CodeAction.EXPLAIN,
    }.get(kind)
    text = {QuestionKind.SUMMARY: TextAction.SUMMARIZE, QuestionKind.TRANSLATION: TextAction.TRANSLATE}.get(
        kind
    )
    if text or coding in {CodeAction.DEBUG, CodeAction.EXPLAIN}:
        if source is None:
            # What was typed is the text to work on, so it is material like any other.
            source, words = Source(kind=SourceKind.PASTED, text=words), ""
        details.source = source.model_copy(update={"kind": SourceKind.CODE}) if coding else source
    if text:
        details.action, details.note = text, words
        if text is TextAction.TRANSLATE:
            details.target_language = preferences.target_language
        return Ask(TaskType.GENERAL_TEXT, words, details)
    if coding is None:
        details.note = words if source else ""
        return Ask(TaskType.GENERAL_TEXT, words, details)
    details.action, details.note = coding, words
    details.level, details.code_style = preferences.code_level, preferences.code_style
    if coding is CodeAction.SOLVE:
        details.code_order = preferences.code_order
        wants_sql = kind is QuestionKind.SQL and "SQL" in settings.coding_languages
        whole = f"{words}\n{source.text if source else ''}"
        details.language = language or (
            "SQL" if wants_sql else language_to_write(whole, preferences, settings)
        )
    else:
        details.language = language
    return Ask(TaskType.CODING, words, details)


def revise(
    ask: Ask,
    *,
    kind: QuestionKind | None,
    language: str | None,
    style: ResponseStyle | None,
    preferences: Preferences,
    settings: RuntimeSettings,
) -> Ask:
    """The same question, to be answered as another kind, in another language or at another length."""
    name = offered_language(language, settings)
    if kind is None:
        changes = {"language": name, "response_style": style}
        found = {key: value for key, value in changes.items() if value is not None}
        return replace(ask, details=ask.details.model_copy(update=found))
    if ask.task_type is TaskType.IMAGE:
        raise InvalidInputError("A question about pictures cannot be answered as another kind.")
    return shape(
        kind,
        ask.message or ask.details.note,
        ask.details.source,
        chosen=True,
        language=name,
        style=style or ask.details.response_style,
        preferences=preferences,
        settings=settings,
    )
