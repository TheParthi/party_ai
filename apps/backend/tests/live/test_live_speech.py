"""The real speech model, with the voice that comes with Windows. Costs nothing and sends nothing anywhere.

    python -m pytest -m live tests/live/test_live_speech.py -s

It needs an installed model (`npm run speech:install`), and prints how long everything took on this computer.
"""

import asyncio
import random
import re
import subprocess
import sys
import time
import wave
from array import array
from pathlib import Path

import pytest

from app.core.config import Settings
from app.schemas.meeting import SoundSource, SpeechQuestion, SpeechText
from app.speech.engine import RATE, SpeechEngine, Workers
from app.speech.sessions import Event, SpeechSession

pytestmark = pytest.mark.live

SPEAK = Path(__file__).parents[4] / "infrastructure/scripts/speak.ps1"
SAID = [
    "Good morning everyone.",
    "Thanks for joining the call today.",
    "We looked at the release plan yesterday, and the database migration is almost finished.",
    "Can you explain the difference between a process and a thread?",
    "And what happens when two threads write to the same variable?",
    "Tell me about the most difficult part of your project.",
]
STEP = RATE // 10


@pytest.fixture(scope="module")
def engine() -> SpeechEngine:
    engine = SpeechEngine(Settings())
    if engine.model is None:
        pytest.skip("no speech model is installed")
    return engine


@pytest.fixture(scope="module")
def voice(tmp_path_factory: pytest.TempPathFactory) -> "array[int]":
    if sys.platform != "win32":
        pytest.skip("the voice comes with Windows")
    file = tmp_path_factory.mktemp("voice") / "meeting.wav"
    subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(SPEAK), str(file)], check=True
    )
    with wave.open(str(file)) as sound:
        return array("h", sound.readframes(sound.getnframes()))


def with_noise(voice: "array[int]", decibels: float) -> "array[int]":
    """White noise that is this much quieter than the voice."""
    loud = [value for value in voice if abs(value) > 300]
    level = (sum(value * value for value in loud) / len(loud)) ** 0.5 / 10 ** (decibels / 20)
    source = random.Random(7)
    return array("h", (max(-32768, min(32767, round(value + source.gauss(0, level)))) for value in voice))


def words(text: str) -> list[str]:
    return re.findall(r"[a-z']+", text.lower())


def word_errors(expected: list[str], heard: list[str]) -> float:
    row = list(range(len(heard) + 1))
    for i, word in enumerate(expected, 1):
        before, row[0] = row[0], i
        for j, other in enumerate(heard, 1):
            before, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, before + (word != other))
    return row[-1] / len(expected)


async def listen(engine: SpeechEngine, voice: "array[int]", speed: float = 1) -> list[tuple[float, Event]]:
    """Every event with the second at which it came. The sound arrives as from a client, a tenth of a second at a time."""
    workers = Workers(2)
    session = SpeechSession(engine, workers, [SoundSource.MEETING])
    await session.prepare()
    began = time.monotonic()

    async def send() -> None:
        for number, start in enumerate(range(0, len(voice), STEP), 1):
            await asyncio.sleep(max(0, began + number * 0.1 / speed - time.monotonic()))
            session.add(SoundSource.MEETING, voice[start : start + STEP].tobytes())
        session.end()

    sending = asyncio.create_task(send())
    events = [(time.monotonic() - began, event) async for event in session.events()]
    await sending
    workers.stop()
    return events


def finals(events: list[tuple[float, Event]]) -> list[tuple[float, SpeechText]]:
    return [(at, one) for at, one in events if isinstance(one, SpeechText) and one.type == "final"]


async def test_speech_is_recognized_while_it_goes_on(engine: SpeechEngine, voice: "array[int]") -> None:
    events = await listen(engine, voice)
    text = finals(events)
    assert word_errors(words(" ".join(SAID)), words(" ".join(one.text for _, one in text))) <= 0.05
    questions = [one.category.value for _, one in events if isinstance(one, SpeechQuestion)]
    assert questions == ["TECHNICAL", "FOLLOW_UP", "PROJECT"]

    first = {}
    for at, one in events:
        if isinstance(one, SpeechText):
            first.setdefault(one.number, at - one.start)
    ends = sorted(at - one.end for at, one in text)
    asked = [at for at, one in events if isinstance(one, SpeechQuestion)]
    detecting = [at - max(done for done, _ in text if done <= at) for at in asked]
    print(
        f"\nfirst words    {min(first.values()):.2f} to {max(first.values()):.2f} s after somebody begins to speak"
    )
    print(
        f"final text     {ends[0]:.2f} to {ends[-1]:.2f} s after the sentence ends, of which 0.65 s is the wait for silence"
    )
    print(
        f"recognizing    {min(one.work_ms for _, one in text)} to {max(one.work_ms for _, one in text)} ms a sentence"
    )
    print(f"question found {max(detecting) * 1000:.1f} ms after the text")
    print(f"first question {asked[0]:.1f} s after the voice began")
    assert max(ends) < 3


@pytest.mark.parametrize(("decibels", "allowed"), [(20, 0.05), (10, 0.15), (5, 1)])
async def test_noise(engine: SpeechEngine, voice: "array[int]", decibels: float, allowed: float) -> None:
    text = " ".join(one.text for _, one in finals(await listen(engine, with_noise(voice, decibels), speed=4)))
    errors = word_errors(words(" ".join(SAID)), words(text))
    print(f"\nnoise {decibels} dB below the voice: {errors:.0%} of the words wrong")
    assert errors <= allowed


async def test_noise_alone_is_not_speech(engine: SpeechEngine, voice: "array[int]") -> None:
    noise = with_noise(voice, 10)
    only = array(
        "h", (heard - said for heard, said in zip(noise, voice, strict=True) if abs(heard - said) < 30_000)
    )
    assert finals(await listen(engine, only, speed=4)) == []
