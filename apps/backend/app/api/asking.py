"""What every endpoint that asks a model does."""

from starlette.responses import Response

from app.ai.streaming import EventStreamResponse
from app.ai.types import AiRequest
from app.api.deps import CurrentPrincipal, DbDep, OrchestratorDep, SessionsDep
from app.core import rate_limit
from app.schemas.answers import Answer
from app.services.settings import RuntimeSettings


async def limit(principal: CurrentPrincipal, db: DbDep, sessions: SessionsDep) -> RuntimeSettings:
    settings = await RuntimeSettings.load(db)
    await db.commit()  # give the connection back before waiting for the provider
    await rate_limit.hit(
        sessions,
        rate_limit.Limit("ai-user", settings.requests_per_minute, 60),
        str(principal.user.id),
        "You are sending messages too quickly. Wait a moment and try again.",
    )
    return settings


async def respond(orchestrator: OrchestratorDep, request: AiRequest) -> Answer | Response:
    if request.streamed:
        return EventStreamResponse(*await orchestrator.stream(request))
    return await orchestrator.answer(request)
