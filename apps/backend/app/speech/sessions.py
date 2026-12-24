"""One connection that listens: sound comes in, texts and questions go out.

Nothing is stored, and only numbers are logged.
"""

import asyncio
import logging
import time
import uuid
from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable

from app.schemas.meeting import (
    SoundSource,
    SpeechBehind,
    SpeechQuestion,
    SpeechText,
)
from app.speech.engine import RATE, Engine, Workers
from app.speech.listener import Heard, Listener
from app.speech.questions import QuestionFinder, is_same

logger = logging.getLogger("app.speech")

MAX_WAITING_SECONDS = 20
"""Sound that waits for recognition. When there is more, the oldest is left out and the user is told."""
CATCH_UP_SECONDS = 1.5
"""When more than this waits, partial texts are left out."""
CHECK_SECONDS = 0.3
ECHO_SECONDS = 4
BYTES_PER_SECOND = RATE * 2

Event = SpeechText | SpeechQuestion | SpeechBehind


class SpeechSession:
    def __init__(self, engine: Engine, workers: Workers, sources: list[SoundSource]) -> None:
        self._engine, self._workers = engine, workers
        self.sources = self._sources = sources
        self._waiting: deque[tuple[SoundSource, bytes]] = deque()
        self._size = 0
        self._left_out = 0
        self._arrived = asyncio.Event()
        self._ended = False
        self._paused = False
        self._started = time.monotonic()
        self._listeners: dict[SoundSource, Listener] = {}
        self._finders = {source: QuestionFinder() for source in sources}
        self._asked: deque[tuple[SoundSource, str, float]] = deque(maxlen=5)

    @property
    def seconds(self) -> float:
        return time.monotonic() - self._started

    def add(self, source: SoundSource, sound: bytes) -> None:
        if self._paused or self._ended or not sound:
            return
        self._waiting.append((source, sound))
        self._size += len(sound)
        while self._size > MAX_WAITING_SECONDS * BYTES_PER_SECOND * len(self._sources):
            _, dropped = self._waiting.popleft()
            self._size -= len(dropped)
            self._left_out += len(dropped)
        self._arrived.set()

    def pause(self) -> None:
        """What was said before still gets its text."""
        self._paused = True
        self._arrived.set()

    def resume(self) -> None:
        self._paused = False

    def end(self) -> None:
        self._ended = True
        self._arrived.set()

    async def _work[T](self, work: Callable[[], T]) -> T:
        return await asyncio.get_running_loop().run_in_executor(self._workers.pool, work)

    async def prepare(self) -> None:
        """Loads the model, which takes a second or two the first time."""

        def load() -> dict[SoundSource, Listener]:
            return {source: Listener(self._engine) for source in self._sources}

        self._listeners = await self._work(load)
        self._started = time.monotonic()

    async def events(self) -> AsyncIterator[Event]:
        """Ends after ``end``, when everything that arrived has been recognized."""
        while True:
            if self._left_out:
                yield SpeechBehind(seconds=round(self._left_out / BYTES_PER_SECOND, 1))
                self._left_out = 0
            if self._waiting:
                source = self._waiting[0][0]
                sound = bytearray()
                # Whatever has piled up from one source is taken at once, up to a second.
                while self._waiting and self._waiting[0][0] is source and len(sound) < BYTES_PER_SECOND:
                    sound += self._waiting.popleft()[1]
                self._size -= len(sound)
                behind = self._size > CATCH_UP_SECONDS * BYTES_PER_SECOND * len(self._sources)
                listener, now, data = self._listeners[source], self.seconds, bytes(sound)
                heard = await self._work(lambda: listener.hear(data, now, behind=behind))  # noqa: B023
                for event in self._events(source, heard):
                    yield event
                continue
            for source, listener in self._listeners.items():
                over = self._ended or self._paused
                if over and not listener.is_waiting:
                    continue
                now = self.seconds
                heard = await self._work(lambda: listener.finish() if over else listener.check(now))  # noqa: B023
                for event in self._events(source, heard):
                    yield event
            if self._ended and not self._waiting:
                return
            self._arrived.clear()
            if self._waiting:
                continue
            try:
                async with asyncio.timeout(CHECK_SECONDS):
                    await self._arrived.wait()
            except TimeoutError:
                pass

    def _events(self, source: SoundSource, heard: list[Heard]) -> list[Event]:
        events: list[Event] = []
        for one in heard:
            events.append(
                SpeechText(
                    type="final" if one.is_final else "partial",
                    source=source,
                    number=one.number,
                    text=one.text,
                    start=one.start,
                    end=one.end,
                    work_ms=one.work_ms,
                )
            )
            if one.is_final and one.text:
                events += [
                    SpeechQuestion(
                        source=source,
                        number=one.number,
                        text=found.text,
                        category=found.category,
                        start=one.start,
                    )
                    for found in self._finders[source].read(one.text, one.start, one.end)
                    if self._is_new(source, found.text, one.start)
                ]
        return events

    def _is_new(self, source: SoundSource, text: str, start: float) -> bool:
        """The same words from the computer and the microphone are one question that was heard twice."""
        for by, before, at in self._asked:
            if by is not source and abs(start - at) <= ECHO_SECONDS and is_same(before, text):
                return False
        self._asked.append((source, text, start))
        return True


class SpeechService:
    """Who is being listened to in this process."""

    def __init__(self, engine: Engine, max_sessions: int) -> None:
        self.engine = engine
        self.workers = Workers(2)
        self._max = max_sessions
        self._open: dict[uuid.UUID, tuple[object, Callable[[], Awaitable[None]]]] = {}

    def is_full(self, user_id: uuid.UUID) -> bool:
        return user_id not in self._open and len(self._open) >= self._max

    async def enter(self, user_id: uuid.UUID, close: Callable[[], Awaitable[None]]) -> object:
        """One at a time for each user. A new one ends the one before, which may be a lost connection."""
        ticket = object()
        before = self._open.get(user_id)
        self._open[user_id] = (ticket, close)
        if before:
            await before[1]()
        return ticket

    def leave(self, user_id: uuid.UUID, ticket: object) -> None:
        if (now := self._open.get(user_id)) and now[0] is ticket:
            del self._open[user_id]

    def stop(self) -> None:
        self.workers.stop()
