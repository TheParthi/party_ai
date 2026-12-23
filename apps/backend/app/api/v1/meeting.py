"""Listening, and suggesting answers.

Speech becomes text on this server. Only a question goes to an AI provider.
"""

import asyncio
import contextlib
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from starlette.responses import Response

from app.ai.prompts import MEETING, Ask
from app.ai.router import ready_tasks
from app.ai.types import AiRequest
from app.api.asking import limit, respond
from app.api.deps import CurrentPrincipal, DbDep, OrchestratorDep, ProvidersDep, SessionsDep
from app.core.errors import AppError, UnauthenticatedError
from app.core.security import AccessClaims, read_access_token
from app.models.enums import TaskType
from app.schemas.answers import Answer
from app.schemas.asks import AskDetails, Source, SourceKind
from app.schemas.identity import Preferences
from app.schemas.meeting import (
    MeetingQuestion,
    QuestionCategory,
    SoundSource,
    SpeechCommand,
    SpeechEvents,
    SpeechProblem,
    SpeechReady,
    SpeechStart,
)
from app.services import auth
from app.services.settings import RuntimeSettings
from app.speech.sessions import SpeechService, SpeechSession

router = APIRouter(tags=["meeting"])
logger = logging.getLogger("app.speech")

START_SECONDS = 10
SILENT_MINUTES = 30
"""Without any sound for this long, somebody has forgotten to stop."""
RECHECK_SECONDS = 30
MAX_MESSAGE_BYTES = 64_000
"""Two seconds of sound."""
MAX_TRANSCRIPT_CHARS = 8_000
_NAMES = {SoundSource.MICROPHONE: "User", SoundSource.MEETING: "Others"}


@router.get(
    "/speech/stream",
    status_code=426,
    responses={200: {"model": SpeechEvents, "description": "The events of the WebSocket"}},
)
async def describe_stream() -> Response:
    """A WebSocket that turns speech into text.

    Send `SpeechStart` as text first. Then send sound as binary messages: one byte with the position of its
    source in `sources`, followed by 16-bit little-endian samples, one channel, 16,000 a second.
    `SpeechCommand` pauses, resumes or stops. The events are listed under 200. A plain request gets 426.
    """
    return Response(status_code=426, headers={"Upgrade": "websocket"})


async def _who(socket: WebSocket, token: str) -> tuple[AccessClaims, RuntimeSettings]:
    claims = read_access_token(socket.app.state.settings, token)
    async with socket.app.state.sessions() as db:
        await auth.authenticate(db, claims)
        return claims, await RuntimeSettings.load(db)


async def _refuse(socket: WebSocket, code: str, message: str) -> None:
    """The reason goes ahead as an event, because a browser shows little of why a connection was closed."""
    with contextlib.suppress(RuntimeError, WebSocketDisconnect):
        await socket.send_json(SpeechProblem(code=code, message=message).model_dump())
        await socket.close(1008)


@router.websocket("/speech/stream")
async def speech_stream(socket: WebSocket) -> None:
    await socket.accept()
    service: SpeechService = socket.app.state.speech
    try:
        async with asyncio.timeout(START_SECONDS):
            start = SpeechStart.model_validate_json(await socket.receive_text())
        claims, settings = await _who(socket, start.token)
    except AppError as exc:
        return await _refuse(socket, exc.code, exc.message)
    except (ValidationError, TimeoutError, KeyError):
        return await _refuse(socket, "invalid_input", "Say who you are and what to listen to first.")
    except WebSocketDisconnect:
        return None
    model = service.engine.model
    if model is None or not settings.speech_enabled:
        return await _refuse(socket, "speech_unavailable", "Listening is not set up on this server.")
    if service.is_full(claims.user_id):
        return await _refuse(
            socket, "speech_busy", "The server is listening for others and has no room. Try again later."
        )

    async def replaced() -> None:
        await _refuse(socket, "replaced", "You started listening somewhere else.")

    ticket = await service.enter(claims.user_id, replaced)
    session = SpeechSession(service.engine, service.workers, list(dict.fromkeys(start.sources)))
    try:
        try:
            await session.prepare()
        except Exception:
            logger.exception("speech_model_failed")
            return await _refuse(
                socket, "speech_unavailable", "The speech model could not be started on this server."
            )
        ready = SpeechReady(
            model=model.name, languages=list(model.languages), max_minutes=settings.speech_max_minutes
        )
        await socket.send_json(ready.model_dump())
        await _listen(socket, session, start.token, settings.speech_max_minutes)
    finally:
        service.leave(claims.user_id, ticket)
        logger.info("speech_ended", extra={"duration_ms": round(session.seconds * 1000)})


async def _listen(socket: WebSocket, session: SpeechSession, token: str, max_minutes: int) -> None:
    claims = read_access_token(socket.app.state.settings, token)

    async def receive() -> None:
        while True:
            async with asyncio.timeout(SILENT_MINUTES * 60):
                message = await socket.receive()
            if message["type"] == "websocket.disconnect":
                raise WebSocketDisconnect(message.get("code", 1005))
            if sound := message.get("bytes"):
                if len(sound) > MAX_MESSAGE_BYTES or sound[0] >= len(session.sources):
                    raise ValueError("sound")
                session.add(session.sources[sound[0]], sound[1:])
            elif text := message.get("text"):
                command = SpeechCommand.model_validate_json(text).command
                if command == "stop":
                    session.end()
                    return
                (session.pause if command == "pause" else session.resume)()

    async def send() -> None:
        async for event in session.events():
            await socket.send_json(event.model_dump(mode="json"))

    async def watch() -> None:
        """The token only opened the connection. Whether the session still stands is asked again and again."""
        while session.seconds < max_minutes * 60:
            await asyncio.sleep(RECHECK_SECONDS)
            async with socket.app.state.sessions() as db:
                await auth.authenticate(db, claims)
        raise TimeoutError

    sending = asyncio.create_task(send())
    others = [asyncio.create_task(receive()), asyncio.create_task(watch())]
    try:
        while not sending.done():
            done, _ = await asyncio.wait(
                {sending, *(task for task in others if not task.done())}, return_when=asyncio.FIRST_COMPLETED
            )
            for task in done:
                task.result()
        await socket.close(1000)
    except WebSocketDisconnect:
        pass
    except UnauthenticatedError as exc:
        await _refuse(socket, exc.code, exc.message)
    except TimeoutError:
        await _refuse(
            socket,
            "time_is_up",
            "Listening has ended because it went on for very long. Start again if you need it.",
        )
    except (ValueError, ValidationError):
        await _refuse(socket, "invalid_input", "The server did not understand what it received.")
    finally:
        for task in (sending, *others):
            task.cancel()
        await asyncio.gather(sending, *others, return_exceptions=True)


@router.post(
    "/answer/meeting", response_model=Answer, responses={200: {"content": {"text/event-stream": {}}}}
)
async def answer_meeting(
    body: MeetingQuestion,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
    providers: ProvidersDep,
) -> Answer | Response:
    """Suggest an answer to a question from a meeting. The user reads it and decides.

    No conversation is stored.
    """
    settings = await limit(principal, db, sessions)
    preferences = Preferences.model_validate(principal.user.preferences)
    lines, room = [], min(settings.max_context_chars, MAX_TRANSCRIPT_CHARS)
    for line in reversed(body.transcript):
        said = f"{_NAMES[line.source]}: {line.text}"
        if (room := room - len(said)) < 0:
            break
        lines.append(said)
    text = f"The question to answer:\n{body.question}"
    if lines:
        text += "\n\nWhat was said before it, oldest first:\n" + "\n".join(reversed(lines))
    details = AskDetails(
        action=MEETING,
        note=body.notes,
        response_style=body.response_style or preferences.response_style,
        source=Source(kind=SourceKind.TRANSCRIPT, text=text),
    )
    task = TaskType.GENERAL_TEXT
    if body.category is QuestionCategory.CODING and TaskType.CODING in await ready_tasks(
        db, providers.registry
    ):
        task = TaskType.CODING
        details.language = preferences.programming_language
    await db.commit()
    message = f"What I wrote about myself and this meeting:\n{body.notes}" if body.notes else ""
    request = AiRequest(
        principal.user.id, Ask(task, message, details), None, body.stream, save=False, preferences=preferences
    )
    return await respond(orchestrator, request)
