"""What every endpoint that asks a model does."""

from collections.abc import AsyncGenerator
from dataclasses import replace

from starlette.responses import Response

from app.ai.streaming import EventStreamResponse, StreamEvent, run_to_completion
from app.ai.types import AiRequest
from app.api.deps import CurrentPrincipal, DbDep, OrchestratorDep, SessionsDep
from app.core import rate_limit
from app.models.enums import AllowanceKind
from app.schemas.answers import Answer, StreamError
from app.services import access
from app.services.access import Access
from app.services.settings import RuntimeSettings


async def limit(
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    kind: AllowanceKind = AllowanceKind.TEXT,
) -> RuntimeSettings:
    """Refuse people who ask too quickly, or whose allowance is used up, before any work is done."""
    settings = await RuntimeSettings.load(db)
    await access.check(db, principal.user, principal.product, kind)
    await db.commit()  # give the connection back before waiting for the provider
    await rate_limit.hit(
        sessions,
        rate_limit.Limit("ai-user", settings.requests_per_minute, 60),
        str(principal.user.id),
        "You are sending messages too quickly. Wait a moment and try again.",
    )
    return settings


async def respond(
    principal: CurrentPrincipal,
    db: DbDep,
    sessions: SessionsDep,
    orchestrator: OrchestratorDep,
    request: AiRequest,
    kind: AllowanceKind = AllowanceKind.TEXT,
) -> Answer | Response:
    """Count one answer and give it. When it fails, it is not counted."""
    allowed = await access.access_of(db, principal.user, principal.product)
    await db.commit()
    request = replace(request, product=principal.product)
    await access.spend(sessions, allowed, kind)
    try:
        if request.streamed:
            first, rest = await orchestrator.stream(request)
            return EventStreamResponse(first, _give_back_failures(sessions, allowed, kind, rest))
        return await orchestrator.answer(request)
    except BaseException:
        await run_to_completion(access.give_back(sessions, allowed, kind))
        raise


async def _give_back_failures(
    sessions: SessionsDep, allowed: Access, kind: AllowanceKind, events: AsyncGenerator[StreamEvent]
) -> AsyncGenerator[StreamEvent]:
    """An answer that somebody stopped still counts, because the provider was paid for it."""
    try:
        async for event in events:
            if isinstance(event, StreamError):
                await run_to_completion(access.give_back(sessions, allowed, kind))
            yield event
    finally:
        await run_to_completion(events.aclose())
