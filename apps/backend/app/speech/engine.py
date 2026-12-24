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


class Engine(Protocol):
    @property
    def model(self) -> SpeechModel | None: ...
    def detector(self) -> Detector: ...
    def recognize(self, samples: Sequence[float]) -> str: ...


class _SileroDetector:
    WINDOW = 512

    def __init__(self, vad: Any) -> None:
        self._vad = vad
        self._rest = array("f")

    def feed(self, samples: Sequence[float]) -> None:
        self._rest.extend(samples)
        whole = len(self._rest) - len(self._rest) % self.WINDOW
        for start in range(0, whole, self.WINDOW):
            self._vad.accept_waveform(self._rest[start : start + self.WINDOW].tolist())
        del self._rest[:whole]

    def finish(self) -> None:
        self._vad.flush()

    def take(self) -> list[tuple[int, Sequence[float]]]:
        found = []
        while not self._vad.empty():
            piece = self._vad.front
            found.append((piece.start, piece.samples))
            self._vad.pop()
        return found

    def current(self) -> Sequence[float] | None:
        if not self._vad.is_speech_detected():
            return None
        samples: Sequence[float] = self._vad.current_segment.samples
        return samples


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
        config = sherpa_onnx.VadModelConfig()
        config.silero_vad.model = str(self._folder / VAD_FILE)
        config.silero_vad.threshold = 0.5
        # Shorter cuts sentences at a breath; longer makes everybody wait.
        config.silero_vad.min_silence_duration = 0.5
        config.silero_vad.min_speech_duration = 0.25
        config.silero_vad.max_speech_duration = 15
        config.sample_rate = RATE
        return _SileroDetector(sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=60))

    def recognize(self, samples: Sequence[float]) -> str:
        recognizer = self._load()
        stream = recognizer.create_stream()
        stream.accept_waveform(RATE, samples)
        recognizer.decode_stream(stream)
        text: str = stream.result.text
        return text.strip()


class Workers:
    """Threads for recognition, so the server keeps answering meanwhile."""

    def __init__(self, count: int) -> None:
        self.pool = ThreadPoolExecutor(max_workers=count, thread_name_prefix="speech")

    def stop(self) -> None:
        self.pool.shutdown(wait=False, cancel_futures=True)


EngineFactory = Callable[[Settings], Engine]
