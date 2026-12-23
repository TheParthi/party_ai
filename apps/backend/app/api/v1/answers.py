"""AI answers. Any signed-in user may ask."""

import uuid
from typing import Any

from fastapi import APIRouter
from starlette.responses import Response

from app.ai.prompts import Ask
from app.ai.streaming import EventStreamResponse
from app.ai.types import AiRequest
from app.api.deps import CurrentPrincipal, DbDep, OrchestratorDep, SessionsDep
from app.core import rate_limit
from app.models.enums import TaskType
from app.schemas.answers import Answer, StreamEvents, TextQuestion
from app.schemas.asks import AskDetails, Source, SourceKind, TextAction
from app.schemas.identity import Preferences
from app.services.settings import RuntimeSettings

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


async def _limit(principal: CurrentPrincipal, db: DbDep, sessions: SessionsDep) -> None:
    settings = await RuntimeSettings.load(db)
    await db.commit()  # give the connection back before waiting for the provider
    await rate_limit.hit(
        sessions,
        rate_limit.Limit("ai-user", settings.requests_per_minute, 60),
        str(principal.user.id),
        "You are sending messages too quickly. Wait a moment and try again.",
    )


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
    return AiRequest(principal.user.id, ask, body.conversation_id, streamed)


@router.post("/answer/text", response_model=Answer, responses={200: {"content": {"text/event-stream": {}}}})
async def answer_text(
    body: TextQuestion,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> Answer | Response:
    """Answer a message. With `"stream": true` the answer arrives as events, as in `/answer/text/stream`."""
    await _limit(principal, db, sessions)
    if body.stream:
        return EventStreamResponse(*await orchestrator.stream(_text(principal, body, True)))
    return await orchestrator.answer(_text(principal, body, False))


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
    await _limit(principal, db, sessions)
    return EventStreamResponse(*await orchestrator.stream(_text(principal, body, True)))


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
) -> Response:
    """Answer the last question again. The new answer replaces the old one, which stays if this fails."""
    await _limit(principal, db, sessions)
    request = AiRequest(principal.user.id, None, conversation_id, streamed=True)
    return EventStreamResponse(*await orchestrator.stream(request))
