"""Server-Sent Events: the wire format, and a response that always finishes its work."""

import asyncio
import contextlib
from collections.abc import AsyncGenerator, AsyncIterator, Coroutine
from typing import Any

from pydantic import BaseModel
from starlette.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.schemas.answers import StreamDelta, StreamDone, StreamError, StreamStart

StreamEvent = StreamStart | StreamDelta | StreamDone | StreamError
_NAMES: dict[type[BaseModel], str] = {
    StreamStart: "start",
    StreamDelta: "delta",
    StreamDone: "done",
    StreamError: "error",
}


def encode_event(event: StreamEvent) -> str:
    return f"event: {_NAMES[type(event)]}\ndata: {event.model_dump_json()}\n\n"


class EventStreamResponse(StreamingResponse):
    """Closes the event source when the client goes away, instead of leaving it to garbage collection.

    Closing it stops the provider call and settles the budget reservation.
    """

    media_type = "text/event-stream"

    def __init__(self, first: StreamEvent, rest: AsyncGenerator[StreamEvent]) -> None:
        self._events = rest

        async def body() -> AsyncIterator[str]:
            yield encode_event(first)
            async for event in rest:
                yield encode_event(event)

        super().__init__(body(), headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            with contextlib.suppress(asyncio.CancelledError):
                await run_to_completion(self._events.aclose())


_running: set[asyncio.Task[Any]] = set()


async def run_to_completion[T](work: Coroutine[Any, Any, T]) -> T:
    """Await ``work`` in a task of its own, so cancelling the caller does not stop it half way."""
    task = asyncio.create_task(work)
    _running.add(task)
    task.add_done_callback(_running.discard)
    return await asyncio.shield(task)


async def wait_for_unfinished_work(timeout: float = 10) -> None:
    """At shutdown, let usage records and settlements that have started be written."""
    if _running:
        await asyncio.wait(set(_running), timeout=timeout)
