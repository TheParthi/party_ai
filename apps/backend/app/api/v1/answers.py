"""AI answers. Any signed-in user may ask."""

import uuid
from functools import partial
from typing import Any

from fastapi import APIRouter
from starlette.responses import Response

from app.ai.classify import classify, language_to_write, offered_language, revise, shape
from app.ai.prompts import Ask
from app.ai.streaming import EventStreamResponse
from app.ai.types import AiRequest
from app.api.asking import limit, respond
from app.api.deps import CurrentPrincipal, DbDep, OrchestratorDep, SessionsDep
from app.models.enums import AllowanceKind, TaskType
from app.schemas.answers import (
    Answer,
    AutoQuestion,
    CodeInput,
    CodeQuestion,
    CodeToWorkOn,
    DebugInput,
    ImageQuestion,
    RegenerateInput,
    StreamEvents,
    TextQuestion,
)
from app.schemas.asks import AskDetails, CodeAction, ImageAction, Source, SourceKind, TextAction
from app.schemas.identity import Preferences
from app.services import conversations, images

router = APIRouter(tags=["answers"])

_STREAM_EXAMPLE = (
    'event: start\ndata: {"request_id": "…", "conversation_id": "…", "provider": "…", "model": "…", '
    '"used_fallback": false}\n\nevent: delta\ndata: {"text": "Dependency "}\n\n'
    'event: done\ndata: {"finish_reason": "stop", "tokens": {…}, "cost": {…}, …}\n\n'
)
_STREAM_RESPONSE: dict[str, Any] = {
    "model": StreamEvents,
    "description": "Events `start`, `delta` (repeated), then `done` or `error`.",
    "content": {"text/event-stream": {"example": _STREAM_EXAMPLE}},
}


async def _streamed(
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
    request: AiRequest,
    kind: AllowanceKind = AllowanceKind.TEXT,
) -> Response:
    found = await respond(principal, db, sessions, orchestrator, request, kind)
    assert isinstance(found, Response)  # noqa: S101  (a streamed request always gives one)
    return found


def _text(principal: CurrentPrincipal, body: TextQuestion, streamed: bool) -> AiRequest:
    preferences = Preferences.model_validate(principal.user.preferences)
    source, message = body.source, body.message
    if body.action is not TextAction.ASK and source is None:
        # The message is the text to work on, so it is material like any other.
        source, message = Source(kind=SourceKind.PASTED, text=message), ""
    details = AskDetails(
        action=body.action,
        note="" if body.action is TextAction.ASK else message,
        response_style=body.response_style or preferences.response_style,
        source=source,
    )
    if body.action is TextAction.TRANSLATE:
        details.target_language = body.target_language or preferences.target_language
    ask = Ask(TaskType.GENERAL_TEXT, message, details)
    return AiRequest(principal.user.id, ask, body.conversation_id, streamed, preferences=preferences)


@router.post("/answer/text", response_model=Answer, responses={200: {"content": {"text/event-stream": {}}}})
async def answer_text(
    body: TextQuestion,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Answer | Response:
    """Answer a message. With `"stream": true` the answer arrives as events, as in `/answer/text/stream`."""
    await limit(principal, db, sessions)
    return await respond(principal, db, sessions, orchestrator, _text(principal, body, body.stream))


@router.post(
    "/answer/text/stream",
    status_code=200,
    response_class=EventStreamResponse,
    responses={200: _STREAM_RESPONSE},
)
async def stream_text(
    body: TextQuestion,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Response:
    """Answer a message piece by piece.

    A refusal, or a failure before the first piece, is an ordinary HTTP error. Disconnecting stops the
    provider call.
    """
    await limit(principal, db, sessions)
    return await _streamed(principal, db, sessions, orchestrator, _text(principal, body, True))


@router.post("/answer/image", response_model=Answer, responses={200: {"content": {"text/event-stream": {}}}})
async def answer_image(
    body: ImageQuestion,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Answer | Response:
    """Answer a question about up to four images, or explain them when there is no question.

    Only models that accept images are used. The images are dropped after the answer unless the user has
    chosen to keep them. With `"stream": true` the answer arrives as events, as in `/answer/text/stream`.
    """
    settings = await limit(principal, db, sessions, AllowanceKind.IMAGE)
    preferences = Preferences.model_validate(principal.user.preferences)
    prepared = await images.prepare(db, principal.user.id, body.images, settings)
    await db.commit()
    action = body.action or (ImageAction.ASK if body.message else ImageAction.DESCRIBE)
    details = AskDetails(
        action=action,
        note="" if action is ImageAction.ASK else body.message,
        response_style=body.response_style or preferences.response_style,
        images=[image.info for image in prepared],
    )
    ask = Ask(TaskType.IMAGE, body.message, details, prepared)
    request = AiRequest(
        principal.user.id,
        ask,
        body.conversation_id,
        body.stream,
        save=body.save,
        keep_images=preferences.keep_images,
        preferences=preferences,
    )
    return await respond(principal, db, sessions, orchestrator, request, AllowanceKind.IMAGE)


async def _code(
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
    body: CodeQuestion,
    action: CodeAction,
    code_only: bool = False,
) -> Answer | Response:
    settings = await limit(principal, db, sessions)
    preferences = Preferences.model_validate(principal.user.preferences)
    language = offered_language(body.language, settings)
    if language is None and action is CodeAction.SOLVE:
        text = f"{body.message}\n{body.source.text if body.source else ''}"
        language = language_to_write(text, preferences, settings)
    details = AskDetails(
        action=action,
        note="" if action is CodeAction.ASK else body.message,
        response_style=body.response_style or preferences.response_style,
        source=body.source,
        language=language,
        level=body.level or preferences.code_level,
        error_output=body.error_output,
        code_only=code_only,
        code_style=preferences.code_style,
        code_order=preferences.code_order if action is CodeAction.SOLVE and not code_only else None,
    )
    ask = Ask(TaskType.CODING, body.message, details)
    request = AiRequest(
        principal.user.id, ask, body.conversation_id, streamed=body.stream, preferences=preferences
    )
    return await respond(principal, db, sessions, orchestrator, request)


@router.post("/answer/auto", response_model=Answer, responses={200: {"content": {"text/event-stream": {}}}})
async def answer_auto(
    body: AutoQuestion,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Answer | Response:
    """Find out what a text is, then answer it in the way that suits it.

    The kind is in the answer. To change it, use `kind` here or in `/conversations/{id}/regenerate`.
    """
    settings = await limit(principal, db, sessions)
    preferences = Preferences.model_validate(principal.user.preferences)
    language = offered_language(body.language, settings)
    kind = body.kind or preferences.question_type
    if kind is None:
        text = body.source.text if body.source else body.message
        kind = await classify(orchestrator, principal.user.id, text, preferences.target_language, settings)
    ask = shape(
        kind,
        body.message,
        body.source,
        chosen=body.kind is not None,
        language=language,
        style=body.response_style,
        preferences=preferences,
        settings=settings,
    )
    request = AiRequest(principal.user.id, ask, body.conversation_id, body.stream, preferences=preferences)
    return await respond(principal, db, sessions, orchestrator, request)


_CODE: dict[str, Any] = {"response_model": Answer, "responses": {200: {"content": {"text/event-stream": {}}}}}


@router.post("/answer/code", **_CODE)
async def answer_code(
    body: CodeInput,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Answer | Response:
    """Solve a problem, answer a programming question, or explain or optimize code.

    Code in answers is checked for syntax errors and gaps, and is never compiled or run.
    """
    code_only = body.code_only and body.action in {CodeAction.SOLVE, CodeAction.OPTIMIZE}
    return await _code(principal, db, sessions, orchestrator, body, body.action, code_only=code_only)


@router.post("/answer/code/review", **_CODE)
async def review_code(
    body: CodeToWorkOn,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Answer | Response:
    """Review code, with defects apart from optional improvements."""
    return await _code(principal, db, sessions, orchestrator, body, CodeAction.REVIEW)


@router.post("/answer/code/debug", **_CODE)
async def debug_code(
    body: DebugInput,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Answer | Response:
    """Find the cause of a failure from code, messages or a description."""
    return await _code(principal, db, sessions, orchestrator, body, CodeAction.DEBUG)


@router.post("/answer/code/test-cases", **_CODE)
async def write_test_cases(
    body: CodeToWorkOn,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Answer | Response:
    """Write test cases. They are not executed, and the answer says so."""
    return await _code(principal, db, sessions, orchestrator, body, CodeAction.TEST_CASES)


@router.post(
    "/conversations/{conversation_id}/regenerate",
    status_code=200,
    response_class=EventStreamResponse,
    responses={200: _STREAM_RESPONSE},
)
async def regenerate(
    conversation_id: uuid.UUID,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
    body: RegenerateInput | None = None,
) -> Response:
    """Answer the last question again. The new answer replaces the old one, which stays if this fails.

    With `kind`, `language` or `response_style` it is answered in another way than before.
    """
    seen = await conversations.is_about_images(db, principal.user.id, conversation_id)
    kind = AllowanceKind.IMAGE if seen else AllowanceKind.TEXT
    settings = await limit(principal, db, sessions, kind)
    prepared = await images.prepare(db, principal.user.id, body.images if body else [], settings)
    await db.commit()
    preferences = Preferences.model_validate(principal.user.preferences)
    change = None
    if body and (body.kind or body.language or body.response_style):
        change = partial(
            revise,
            kind=body.kind,
            language=body.language,
            style=body.response_style,
            preferences=preferences,
        )
    request = AiRequest(
        principal.user.id,
        None,
        conversation_id,
        streamed=True,
        images=prepared,
        change=(lambda ask, now: change(ask, settings=now)) if change else None,
        preferences=preferences,
    )
    return await _streamed(principal, db, sessions, orchestrator, request, kind)
