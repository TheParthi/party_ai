"""What answers know about the user."""

import base64
import binascii

from fastapi import APIRouter

from app.ai.prompts import RESUME_CATEGORY, Ask
from app.ai.types import AiRequest
from app.api.asking import limit, respond
from app.api.deps import CurrentPrincipal, DbDep, OrchestratorDep, SessionsDep
from app.core.errors import InvalidInputError
from app.models.enums import TaskType
from app.schemas.answers import Answer
from app.schemas.asks import AskDetails, ResponseStyle, Source, SourceKind
from app.schemas.identity import ResumeInput, UserOut
from app.services.background import MAX_BYTES, read_resume, split_reply

router = APIRouter(tags=["assistant"])


@router.post("/assistant/resume", response_model=UserOut)
async def read_my_resume(
    body: ResumeInput,
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
) -> UserOut:
    """Find the user's field in a résumé, and everything it says, and keep them as preferences.

    One AI request. A new résumé replaces the old one. The file and its full text are not stored.
    """
    await limit(principal, db, sessions)
    try:
        data = base64.b64decode(body.data, validate=True)
    except (binascii.Error, ValueError):
        raise InvalidInputError("The file did not arrive completely. Try again.") from None
    if len(data) > MAX_BYTES:
        raise InvalidInputError(f"This file is too large. The limit is {MAX_BYTES // 1_000_000} MB.")
    details = AskDetails(
        action=RESUME_CATEGORY,
        response_style=ResponseStyle.CONCISE,
        source=Source(kind=SourceKind.PASTED, text=await read_resume(data)),
    )
    request = AiRequest(
        principal.user.id, Ask(TaskType.GENERAL_TEXT, "", details), None, streamed=False, save=False
    )
    reply = await respond(principal, db, sessions, orchestrator, request)
    assert isinstance(reply, Answer)  # noqa: S101  (it was not asked for as a stream)
    found = split_reply(reply.answer)
    if found is None:
        raise InvalidInputError(
            "No profession was found in this file. Choose your résumé, or write your field yourself."
        )
    # Something else may have been saved while the model was reading.
    await db.refresh(principal.user)
    principal.user.preferences = principal.user.preferences | {"field": found[0], "background": found[1]}
    await db.commit()
    await db.refresh(principal.user)
    return UserOut.model_validate(principal.user)
