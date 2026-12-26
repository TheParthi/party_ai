"""The speech model in memory. One copy serves everybody who is being listened to."""

import logging
import threading
import time
from array import array
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Protocol

from app.core.config import Settings
from app.speech.models import VAD_FILE, SpeechModel, installed_model

logger = logging.getLogger("app.speech")

RATE = 16_000
"""Samples a second. Clients send this rate."""


UNSURE = -0.3
UNSURE_LONG = -0.5
LONG_TOKENS = 8
"""Real sentences score near 0. Noise, other languages and scraps of words score far below."""


def is_guess(scores: Sequence[float]) -> bool:
    """The model always writes something. From sound it did not understand, it writes words nobody said.

    A long sentence with one bad patch is still worth reading, so it may score lower.
    """
    if not scores:
        return False
    return sum(scores) / len(scores) < (UNSURE_LONG if len(scores) > LONG_TOKENS else UNSURE)


class Detector(Protocol):
    """Finds where somebody speaks. Gives finished pieces of speech."""

    def feed(self, samples: Sequence[float]) -> None: ...
    def finish(self) -> None: ...
    def take(self) -> list[tuple[int, Sequence[float]]]:
        """Finished pieces: the sample at which each begins, and its samples."""
        ...

    def current(self) -> Sequence[float] | None:
        """What has been said so far of a piece that is not finished."""
        ...

    @property
    def is_quiet(self) -> bool:
        """Whoever speaks has paused. The piece is not finished and may go on."""
        ...

    def resting(self) -> tuple[int, Sequence[float]] | None:
        """In a pause: the piece as ``take`` will give it if nothing more is said."""
        ...


class Engine(Protocol):
    @property
    def model(self) -> SpeechModel | None: ...
    def detector(self) -> Detector: ...
    def recognize(self, samples: Sequence[float]) -> str: ...


class _SileroDetector:
    WINDOW = 512
    LEAD = int(0.3 * RATE)
    """Sound given from before the speech. A soft beginning, as in "Tell" or "How", is found too late."""
    TRAIL = int(0.3 * RATE)
    """Sound given from after it. Soft endings were lost."""
    KEPT = 30 * RATE

    def __init__(self, vad: Any, scout: Any) -> None:
        self._vad = vad
        self._scout = scout
        """Hears the same sound and calls a much shorter silence the end, so a pause is known early."""
        self._quiet_from = 0
        """Where the last pause began."""
        self._rest = array("f")
        self._heard = array("f")
        self._heard_from = 0
        """Position of the first sample in `_heard`."""
        self._given = 0
        """Where the last finished piece ended. Its words must not come twice."""

    def feed(self, samples: Sequence[float]) -> None:
        self._rest.extend(samples)
        self._heard.extend(samples)
        old = len(self._heard) - self.KEPT
        if old > 0:
            del self._heard[:old]
            self._heard_from += old
        whole = len(self._rest) - len(self._rest) % self.WINDOW
        for start in range(0, whole, self.WINDOW):
            window = self._rest[start : start + self.WINDOW].tolist()
            self._vad.accept_waveform(window)
            self._scout.accept_waveform(window)
        del self._rest[:whole]
        while not self._scout.empty():
            said = self._scout.front
            self._quiet_from = said.start + len(said.samples)
            self._scout.pop()

    def finish(self) -> None:
        self._vad.flush()

    def take(self) -> list[tuple[int, Sequence[float]]]:
        pieces: list[tuple[int, Sequence[float]]] = []
        while not self._vad.empty():
            pieces.append((self._vad.front.start, self._vad.front.samples))
            self._vad.pop()
        heard = self._heard_from + len(self._heard)
        # The trail must not take the beginning of what is said next.
        following = self._vad.current_segment.start if self._vad.is_speech_detected() else heard
        found: list[tuple[int, Sequence[float]]] = []
        for index, (position, said) in enumerate(pieces):
            begin, samples = self._with_lead(position, said)
            end = position + len(said)
            limit = pieces[index + 1][0] if index + 1 < len(pieces) else following
            self._given = max(end, min(end + self.TRAIL, limit, heard))
            trail = self._heard[max(0, end - self._heard_from) : max(0, self._given - self._heard_from)]
            found.append((begin, [*samples, *trail]))
        return found

    @property
    def is_quiet(self) -> bool:
        return (
            self._vad.is_speech_detected()
            and not self._scout.is_speech_detected()
            and self._quiet_from > self._vad.current_segment.start
        )

    def resting(self) -> tuple[int, Sequence[float]] | None:
        end = self._quiet_from + self.TRAIL
        if not self.is_quiet or self._heard_from + len(self._heard) < end:
            return None
        begin = self._lead_of(self._vad.current_segment.start)
        return begin, self._heard[begin - self._heard_from : end - self._heard_from]

    def _lead_of(self, start: int) -> int:
        return min(start, max(start - self.LEAD, self._given, self._heard_from))

    def _with_lead(self, start: int, samples: Sequence[float]) -> tuple[int, Sequence[float]]:
        begin = self._lead_of(start)
        if begin == start:
            return start, samples
        lead = self._heard[begin - self._heard_from : start - self._heard_from]
        return begin, [*lead, *samples]

    def current(self) -> Sequence[float] | None:
        if not self._vad.is_speech_detected():
            return None
        piece = self._vad.current_segment
        return self._with_lead(piece.start, piece.samples)[1]


class SpeechEngine:
    """NVIDIA Parakeet through sherpa-onnx, on the processor. Loaded when the first person starts."""

    def __init__(self, settings: Settings) -> None:
        self._folder = settings.speech_model_dir
        self._wanted = settings.speech_model
        self._threads = settings.speech_threads
        self._recognizer: Any = None
        self._loading = threading.Lock()

    @property
    def model(self) -> SpeechModel | None:
        return installed_model(self._folder, self._wanted)

    def _load(self) -> Any:
        with self._loading:
            if self._recognizer is None:
                import sherpa_onnx

                model = self.model
                if model is None:
                    raise RuntimeError("no speech model is installed")
                started = time.perf_counter()
                paths = [str(self._folder / model.id / name) for name in model.files]
                if len(paths) == 2:
                    self._recognizer = sherpa_onnx.OfflineRecognizer.from_nemo_ctc(
                        model=paths[0], tokens=paths[1], num_threads=self._threads
                    )
                else:
                    self._recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
                        *paths, num_threads=self._threads, model_type="nemo_transducer"
                    )
                took = round((time.perf_counter() - started) * 1000)
                logger.info("speech_model_loaded", extra={"model": model.id, "latency_ms": took})
        return self._recognizer

    def detector(self) -> Detector:
        import sherpa_onnx

        self._load()

        def after(silence: float) -> Any:
            config = sherpa_onnx.VadModelConfig()
            config.silero_vad.model = str(self._folder / VAD_FILE)
            config.silero_vad.threshold = 0.35
            config.silero_vad.min_silence_duration = silence
            config.silero_vad.min_speech_duration = 0.25
            config.silero_vad.max_speech_duration = 15
            config.sample_rate = RATE
            return sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=60)

        # Shorter cuts sentences at a breath, and words are lost there; longer makes everybody wait.
        return _SileroDetector(after(0.65), after(0.1))

    def recognize(self, samples: Sequence[float]) -> str:
        recognizer = self._load()
        stream = recognizer.create_stream()
        stream.accept_waveform(RATE, samples)
        recognizer.decode_stream(stream)
        result = stream.result
        # The small model gives no scores.
        if is_guess(result.ys_log_probs):
            return ""
        text: str = result.text
        return text.strip()


class Workers:
    """Threads for recognition, so the server keeps answering meanwhile."""

    def __init__(self, count: int) -> None:
        self.pool = ThreadPoolExecutor(max_workers=count, thread_name_prefix="speech")

    def stop(self) -> None:
        self.pool.shutdown(wait=False, cancel_futures=True)


EngineFactory = Callable[[Settings], Engine]
