"""Follows one source of sound and says what is spoken in it."""

import sys
import time
from array import array
from dataclasses import dataclass

from app.speech.engine import RATE, Engine

FIRST_PARTIAL_SECONDS = 0.5
"""Less speech than this is not worth a look."""
PARTIAL_EVERY_SECONDS = 0.6
QUIET_SECONDS = 3.0
"""When nothing arrives for this long while somebody speaks, the sentence ends here. Programs send silence
as well, so a shorter gap comes from the connection, and a sentence that is cut there loses words."""
SAME_SECONDS = 0.1
"""Two detectors find the end of the same words up to this far apart, because they listen in windows."""
GAP_SECONDS = 1.5
"""When the sound is further behind the clock than this, its times are corrected."""


@dataclass(frozen=True)
class Heard:
    number: int
    """Counts the pieces of speech of one source. A partial text and its final text share it."""
    text: str
    start: float
    """Seconds since listening began."""
    end: float
    is_final: bool
    work_ms: int
    """How long recognizing took."""


@dataclass(frozen=True)
class _Ready:
    """The text of a sentence that is probably over, made while the silence after it is waited for."""

    start: int
    length: int
    text: str
    took: int

    def is_of(self, start: int, length: int) -> bool:
        return start == self.start and abs(length - self.length) <= SAME_SECONDS * RATE


def to_samples(data: bytes) -> array[float]:
    """16-bit little-endian sound to numbers from -1 to 1."""
    whole = array("h", data[: len(data) - len(data) % 2])
    if sys.byteorder == "big":
        whole.byteswap()
    return array("f", (value / 32768 for value in whole))


class Listener:
    """Not safe for threads: its owner calls it from one thread at a time."""

    def __init__(self, engine: Engine) -> None:
        self._engine = engine
        self._detector = engine.detector()
        self._received = 0
        self._base = 0
        """Samples received before the detector's own count began."""
        self._offset: float | None = None
        """Seconds to add to the count of samples to get the time since listening began."""
        self._number = 0
        self._next_partial = 0.0
        self._last_arrival = 0.0
        self._shown = ""
        self._ready: _Ready | None = None

    def _seconds(self, sample: int) -> float:
        return round(sample / RATE + (self._offset or 0), 2)

    @property
    def is_waiting(self) -> bool:
        """Somebody was speaking when the sound stopped arriving."""
        return self._detector.current() is not None

    def hear(self, data: bytes, now: float, *, behind: bool = False) -> list[Heard]:
        """``now`` is the time since listening began. ``behind`` leaves partial texts out to catch up."""
        found = []
        samples = to_samples(data)
        length = len(samples) / RATE
        if self._offset is None:
            self._offset = max(0.0, now - length)
        elif now - length - self._seconds(self._received) > GAP_SECONDS:
            # After an interruption the sentence is over. Sound that only arrives a little slowly is
            # whole, and its times are corrected when nobody is speaking.
            interrupted = now - length - self._last_arrival >= QUIET_SECONDS
            if interrupted:
                found += self.finish()
            if interrupted or not self.is_waiting:
                self._offset = now - length - self._received / RATE
        self._received += len(samples)
        self._last_arrival = now
        self._detector.feed(samples)
        found += self._finals()
        if not behind and (partial := self._partial(now)):
            found.append(partial)
        return found

    def check(self, now: float) -> list[Heard]:
        """Called while nothing arrives. A source that is silent may send no sound at all."""
        if self.is_waiting and now - self._last_arrival >= QUIET_SECONDS:
            return self.finish()
        return []

    def finish(self) -> list[Heard]:
        """End the sentence here."""
        self._detector.finish()
        found = self._finals()
        # A detector that was ended starts to count from zero again.
        self._detector = self._engine.detector()
        self._base = self._received
        self._ready = None
        return found

    def _recognize(self, samples: object) -> tuple[str, int]:
        started = time.perf_counter()
        text = self._engine.recognize(samples)  # type: ignore[arg-type]
        return text, round((time.perf_counter() - started) * 1000)

    def _finals(self) -> list[Heard]:
        found = []
        for start, samples in self._detector.take():
            ready, self._ready = self._ready, None
            if ready and ready.is_of(start, len(samples)):
                text, took = ready.text, ready.took
            else:
                text, took = self._recognize(samples)
            if text or self._shown:
                first = self._base + start
                begin, end = self._seconds(first), self._seconds(first + len(samples))
                found.append(Heard(self._number, text, begin, end, True, took))
                self._number += 1
            self._next_partial, self._shown = 0.0, ""
        return found

    def _partial(self, now: float) -> Heard | None:
        if self._detector.is_quiet:
            rest = self._detector.resting()
            if rest is None or (self._ready and self._ready.is_of(rest[0], len(rest[1]))):
                return None
            samples = rest[1]
            text, took = self._recognize(samples)
            self._ready = _Ready(rest[0], len(samples), text, took)
        else:
            if now < self._next_partial:
                return None
            said = self._detector.current()
            if said is None or len(said) < FIRST_PARTIAL_SECONDS * RATE:
                return None
            samples = said
            text, took = self._recognize(samples)
        # Never spend more than a third of the time on texts that are about to change.
        self._next_partial = now + max(PARTIAL_EVERY_SECONDS, took / 1000 * 3)
        if not text or text == self._shown:
            return None
        self._shown = text
        start = self._seconds(self._received - len(samples))
        return Heard(self._number, text, start, self._seconds(self._received), False, took)
