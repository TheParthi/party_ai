"""Finding questions in speech, and following a source of sound. The speech model is replaced by a script."""

import hashlib
import io
import tarfile
from array import array
from collections.abc import Sequence
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.schemas.meeting import QuestionCategory as C
from app.speech import models
from app.speech.engine import RATE, _SileroDetector, is_guess
from app.speech.listener import Listener, to_samples
from app.speech.models import ENGLISH, SpeechModel, installed_model
from app.speech.questions import QuestionFinder, categorize, is_question

QUESTIONS = [
    ("Can you explain the difference between a process and a thread", C.TECHNICAL),
    ("What is polymorphism", C.TECHNICAL),
    ("So how does the garbage collector in Java work", C.TECHNICAL),
    ("Okay, now tell me about the time you had a conflict with a colleague", C.GENERAL),
    ("Tell me about the most difficult part of your project", C.PROJECT),
    ("What was your role in the team", C.PROJECT),
    ("Could you walk us through your resume", C.PROJECT),
    ("Write a function that reverses a linked list", C.CODING),
    ("How would you find duplicates in an array", C.CODING),
    ("What do you mean by eventual consistency", C.CLARIFICATION),
    ("Could you clarify the second point", C.CLARIFICATION),
    ("When is the next holiday", C.GENERAL),
    ("Priya, can you give us an update on sales", C.GENERAL),
    ("Do you think we can finish by Friday", C.GENERAL),
    ("I'm wondering how many people will come", C.GENERAL),
    ("Which database would you choose here", C.TECHNICAL),
    ("Is there a reason you left the cache out?", C.TECHNICAL),
    ("Please describe how you test your code", C.GENERAL),
    ("Have the servers been restarted", C.TECHNICAL),
    ("What is a race condition", C.TECHNICAL),
    ("canan you explain about the DSA", C.GENERAL),
    ("Can you explain what polymorphism is", C.TECHNICAL),
    ("Can uh you tell me what a mutex is", C.TECHNICAL),
    # Two words, or one that goes on from the question before it.
    ("Explain closures.", C.GENERAL),
    ("What's polymorphism?", C.TECHNICAL),
    ("Introduce yourself.", C.PROJECT),
    ("Why Docker?", C.TECHNICAL),
    ("Worst case?", C.GENERAL),
    ("Your strengths?", C.PROJECT),
    ("Okay, and abstraction?", C.TECHNICAL),
    ("And space complexity?", C.CODING),
    ("Then what", C.GENERAL),
    ("Elaborate.", C.CLARIFICATION),
    ("TCP or UDP", C.TECHNICAL),
    # Tasks and requests without a question word.
    ("Reverse a linked list.", C.CODING),
    ("Check whether a string is a palindrome.", C.CODING),
    ("Swap two numbers without a third variable.", C.CODING),
    ("Now do it without recursion.", C.CODING),
    ("Differentiate between an abstract class and an interface", C.TECHNICAL),
    ("Difference between a list and a tuple", C.GENERAL),
    ("State the ACID properties", C.TECHNICAL),
    ("Give an example of polymorphism", C.TECHNICAL),
    ("Kindly explain the life cycle of a thread", C.TECHNICAL),
    ("Take me through your resume", C.PROJECT),
    ("Tell something about yourself", C.PROJECT),
    ("Share one challenge you faced there", C.PROJECT),
    ("Can you walk me through a project you are proud of", C.PROJECT),
    # The question comes after something else.
    ("Given an array of integers, return the two that add up to ten", C.CODING),
    ("You have two tables, employee and department, write a query for the highest salary", C.CODING),
    ("In Java, how do you start a thread", C.TECHNICAL),
    ("How you will test this service", C.GENERAL),
    ("What I want to understand is how your cache works", C.TECHNICAL),
]
NOT_QUESTIONS = [
    "Good morning everyone",
    "Thanks for joining the call today",
    "We looked at the release plan yesterday, and the database migration is almost finished",
    "Can everyone hear me",
    "Can you see my screen",
    "How are you doing",
    "Is everybody here",
    "Shall we start",
    "Yes",
    "Right?",
    "When we deployed it the server crashed",
    "What a great idea",
    "I will send the notes after the meeting",
    "Let me share my screen",
    "That is why we changed the design",
    "Any questions",
    "Have a nice weekend everybody",
    "Will be done by tomorrow",
    "Because you explain it so well",
    "I can give you the report",
    "Okay thank you",
    "Sounds good",
    "Let us start",
    # Two words with a question mark.
    "What's up?",
    "All good?",
    "You there?",
    "Next slide?",
    # Cut before it says what is asked about.
    "Tell me",
    "Explain the",
    "What's your",
    "Can you tell me the name of",
    "I was wondering whether the, um,",
    # The answer is in the sentence.
    "What we usually do is deploy on Tuesday nights",
    "How the system works is that every order goes into a queue first",
    "Why it failed is already documented",
    "So what happened was, the certificate expired",
    "Where the logs are stored depends on the configuration",
    "The difference between them is small",
    # Something to do, not something to say.
    "Could you please mute your mic?",
    "Can you share your screen now?",
    "Give me a second to check",
    "Find the link in the chat",
    "Create a ticket for that",
    "Implement it tomorrow",
    "Write me an email",
    "Do the needful and revert",
    # They only begin like questions.
    "Will send you the invite after this",
    "Would love to see that in production",
    "Don't worry, take your own time",
    "Which reminds me, the licence expires next week",
    "Tell me about it, same here",
    "Who knows, it might just work",
    "Design review got moved to Thursday",
    "List of items is in the chat",
]


@pytest.mark.parametrize(("sentence", "category"), QUESTIONS)
def test_questions_are_found_and_sorted(sentence: str, category: C) -> None:
    assert is_question(sentence)
    assert categorize(sentence) is category


@pytest.mark.parametrize("sentence", NOT_QUESTIONS)
def test_small_talk_and_statements_are_not_questions(sentence: str) -> None:
    assert not is_question(sentence)


def test_a_question_soon_after_another_is_a_follow_up() -> None:
    finder = QuestionFinder()
    assert [found.category for found in finder.read("What is a thread", 0, 2)] == [C.TECHNICAL]
    follow = "And what happens when two of them write to the same variable"
    assert [found.category for found in finder.read(follow, 5, 9)] == [C.FOLLOW_UP]
    assert finder.read("Alright, thank you", 12, 13) == []


def test_what_only_adds_to_a_question_belongs_to_it() -> None:
    said = "What is a closure? Explain with an example. In Python."
    [found] = QuestionFinder().read(said, 0, 5)
    assert found.text == said
    two = QuestionFinder().read("What is a closure? What is your notice period?", 0, 5)
    assert [found.text for found in two] == ["What is a closure?", "What is your notice period?"]


def test_a_question_cut_by_a_breath_is_put_together() -> None:
    finder = QuestionFinder()
    assert finder.read("What I would like to hear from you is", 0, 2) == []
    [found] = finder.read("how the login works", 3, 5) or [None]
    assert found is not None and "how the login works" in found.text
    # Too long ago to belong together.
    assert finder.read("Could you", 20, 21) == []
    assert finder.read("the report from Monday", 40, 42) == []
    finder.read("Could you", 50, 51)
    [found] = finder.read("send the report to the client today", 51.5, 53)
    assert found.text == "Could you send the report to the client today"


class Script:
    """Speech is any sound that is not zero. Its text is how long it was."""

    model = ENGLISH

    def __init__(self) -> None:
        self.asked = 0

    def recognize(self, samples: Sequence[float]) -> str:
        self.asked += 1
        return f"{len(samples) / RATE:.1f} seconds"

    def detector(self) -> "ScriptDetector":
        return ScriptDetector()


class ScriptDetector:
    QUIET = RATE // 2
    PAUSE = RATE // 5

    def __init__(self) -> None:
        self.count = self.start = self.quiet = 0
        self.said: list[float] = []
        self.ready: list[tuple[int, Sequence[float]]] = []

    def feed(self, samples: Sequence[float]) -> None:
        for sample in samples:
            if sample:
                if not self.said:
                    self.start = self.count
                self.said.append(sample)
                self.quiet = 0
            elif self.said:
                self.quiet += 1
                if self.quiet >= self.QUIET:
                    self.finish()
            self.count += 1

    def finish(self) -> None:
        if self.said:
            self.ready.append((self.start, self.said))
        self.said, self.quiet = [], 0

    def take(self) -> list[tuple[int, Sequence[float]]]:
        ready, self.ready = self.ready, []
        return ready

    def current(self) -> Sequence[float] | None:
        return self.said or None

    @property
    def is_quiet(self) -> bool:
        return bool(self.said) and self.quiet > 0

    def resting(self) -> tuple[int, Sequence[float]] | None:
        return (self.start, self.said) if self.said and self.quiet >= self.PAUSE else None


def sound(seconds: float, loud: bool) -> bytes:
    return array("h", [8000 if loud else 0] * int(seconds * RATE)).tobytes()


def test_samples_are_numbers_from_minus_one_to_one() -> None:
    assert list(to_samples(array("h", [0, 16384, -32768]).tobytes() + b"\x01")) == [0, 0.5, -1]


def test_partial_texts_grow_into_a_final_one_with_its_time() -> None:
    listener = Listener(Script())
    heard = []
    now = 0.0
    for loud, seconds in [(False, 1), (True, 2), (False, 1)]:
        for _ in range(int(seconds / 0.1)):
            now += 0.1
            heard += listener.hear(sound(0.1, loud), now)
    partial, final = [one for one in heard if not one.is_final], [one for one in heard if one.is_final]
    assert len(partial) >= 3 and {one.number for one in partial} == {0}
    assert [one.end for one in partial] == sorted(one.end for one in partial)
    [only] = final
    assert (only.text, only.start, only.end) == ("2.0 seconds", 1.0, 3.0)


def test_the_text_of_a_sentence_is_ready_when_its_silence_ends() -> None:
    engine = Script()
    listener = Listener(engine)
    for step in range(1, 24):  # two seconds of speech, and silence that is not yet long enough
        assert not any(one.is_final for one in listener.hear(sound(0.1, step <= 20), step / 10))
    asked = engine.asked
    heard = [one for step in range(24, 31) for one in listener.hear(sound(0.1, False), step / 10)]
    assert [(one.text, one.is_final) for one in heard] == [("2.0 seconds", True)]
    assert engine.asked == asked, "nothing was left to recognize"


def test_a_sentence_goes_on_after_a_pause() -> None:
    listener = Listener(Script())
    loud = [True] * 10 + [False] * 4 + [True] * 10 + [False] * 6
    heard = [
        one for step, is_loud in enumerate(loud, 1) for one in listener.hear(sound(0.1, is_loud), step / 10)
    ]
    # The scripted detector leaves silence out of a piece.
    assert [one.text for one in heard if one.is_final] == ["2.0 seconds"]


def test_a_source_that_sends_nothing_more_ends_the_sentence() -> None:
    """Before 0.18.2 the Windows application sent no sound at all while nothing played."""
    listener = Listener(Script())
    assert not any(one.is_final for one in listener.hear(sound(1, True), 1.0))
    assert listener.check(3.5) == []
    [final] = listener.check(4.0)
    assert final.is_final and final.text == "1.0 seconds"
    # The time goes on, although no sound arrived.
    listener.hear(sound(1, True), 11.0)
    [later] = listener.finish()
    assert (later.start, later.end, later.number) == (10.0, 11.0, 1)


def test_a_sentence_is_not_cut_when_the_connection_stalls() -> None:
    """Over the internet nothing arrives for a while, and then all that was said meanwhile at once."""
    listener = Listener(Script())
    heard = listener.hear(sound(1, True), 1.0)
    for tenths in range(13, 37, 3):
        heard += listener.check(tenths / 10)
    for seconds in (1, 1, 0.7):
        heard += listener.hear(sound(seconds, True), 3.7)
    heard += listener.hear(sound(1, False), 4.7)
    [final] = [one for one in heard if one.is_final]
    assert (final.text, final.start, final.end) == ("3.7 seconds", 0.0, 3.7)


def test_sound_that_arrives_slowly_is_not_cut() -> None:
    """The lag adds up, but nothing is missing."""
    listener = Listener(Script())
    heard = [one for n in range(1, 31) for one in listener.hear(sound(0.5, True), n * 0.56)]
    assert not any(one.is_final for one in heard)
    listener.finish()
    listener.hear(sound(0.5, False), 17.36)
    listener.hear(sound(1, True), 18.42)
    [later] = listener.finish()
    assert later.end > 18


@pytest.mark.parametrize(
    "rest", ["is almost finished", "are still waiting for the review", "was finished last week"]
)
def test_the_rest_of_a_cut_sentence_is_no_question(rest: str) -> None:
    assert not is_question(rest)


def test_no_partial_texts_while_behind() -> None:
    listener = Listener(Script())
    assert listener.hear(sound(2, True), 2.0, behind=True) == []


class FakeVad:
    """Finds two pieces of speech that touch, and a third far away."""

    def __init__(self) -> None:
        self.found = [SimpleNamespace(start=start, samples=[1.0] * 1_000) for start in (8_000, 9_100, 40_000)]

    def accept_waveform(self, samples: list[float]) -> None: ...
    def empty(self) -> bool:
        return not self.found

    @property
    def front(self) -> SimpleNamespace:
        return self.found[0]

    @property
    def current_segment(self) -> SimpleNamespace:
        return self.found[0] if self.found else SimpleNamespace(start=43_000, samples=[1.0] * 100)

    def is_speech_detected(self) -> bool:
        return True

    def pop(self) -> None:
        self.found.pop(0)


class FakePause:
    """One piece of speech from 8,000 to 20,000, as a detector sees it that waits for more, or not."""

    def __init__(self, is_over: bool) -> None:
        self.is_over = is_over
        self.current_segment = self.front = SimpleNamespace(start=8_000, samples=[1.0] * 12_000)

    def accept_waveform(self, samples: list[float]) -> None: ...
    def empty(self) -> bool:
        return not self.is_over

    def is_speech_detected(self) -> bool:
        return not self.is_over

    def pop(self) -> None:
        self.empty = lambda: True  # type: ignore[method-assign]


def test_a_pause_gives_the_sound_that_the_finished_sentence_will_have() -> None:
    vad = FakePause(is_over=False)
    detector = _SileroDetector(vad, FakePause(is_over=True))
    detector.feed([0.5] * 24_000)
    assert detector.is_quiet and detector.resting() is None, "the soft end has not been heard yet"
    detector.feed([0.5] * 6_000)
    resting = detector.resting()
    vad.is_over = True
    [finished] = detector.take()
    assert resting is not None and resting[0] == finished[0] == 8_000 - detector.LEAD
    assert len(resting[1]) == len(finished[1]) == detector.LEAD + 12_000 + detector.TRAIL


def test_the_soft_beginning_of_a_sentence_is_kept_and_no_sound_comes_twice() -> None:
    detector = _SileroDetector(FakeVad(), FakeVad())
    detector.feed([0.5] * 60_000)
    assert len(detector.current() or []) == 1_000 + detector.LEAD
    pieces = detector.take()
    assert [start for start, _ in pieces] == [8_000 - detector.LEAD, 9_100, 40_000 - detector.LEAD]
    # The ends are kept too, up to where the next piece begins.
    assert [len(samples) for _, samples in pieces] == [
        1_100 + detector.LEAD,
        1_000 + detector.TRAIL,
        3_000 + detector.LEAD,
    ]
    assert list(pieces[0][1][-101:]) == [1.0] + [0.5] * 100


@pytest.mark.parametrize(
    ("scores", "guess"),
    [
        ([-0.01] * 5, False),
        ([-0.2] * 5, False),
        ([-0.6] * 4, True),
        ([-0.4] * 20, False),
        ([-0.7] * 20, True),
        ([], False),
    ],
)
def test_words_the_model_only_guessed_are_left_out(scores: list[float], guess: bool) -> None:
    assert is_guess(scores) is guess


def test_the_best_installed_model_for_english_is_taken(tmp_path: Path) -> None:
    (tmp_path / models.VAD_FILE).touch()
    for model in (ENGLISH, models.ENGLISH_LARGE):
        (tmp_path / model.id).mkdir()
        for name in model.files:
            (tmp_path / model.id / name).touch()
        assert installed_model(tmp_path) is model
    assert installed_model(tmp_path, ENGLISH.id) is ENGLISH


def test_a_model_is_installed_only_when_its_archive_is_the_checked_one(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    content = io.BytesIO()
    with tarfile.open(fileobj=content, mode="w:bz2") as archive:
        for name in ("top/model.int8.onnx", "top/tokens.txt", "../../escaped.txt"):
            entry = tarfile.TarInfo(name)
            entry.size = 4
            archive.addfile(entry, io.BytesIO(b"data"))
    packed = content.getvalue()
    model = SpeechModel(
        "small",
        "Small",
        ("English",),
        "none",
        "small.tar.bz2",
        len(packed),
        hashlib.sha256(packed).hexdigest(),
        ENGLISH.files,
    )
    monkeypatch.setitem(models.MODELS, "small", model)

    def download(_client: object, name: str, _sha: str, target: Path, _report: object) -> None:
        target.write_bytes(packed if name == model.archive else b"vad")

    monkeypatch.setattr(models, "_download", download)
    assert installed_model(tmp_path, "small") is None
    models.install(tmp_path, model)
    assert installed_model(tmp_path, "small") is model
    assert installed_model(tmp_path, "unknown") is None
    assert not list(tmp_path.glob(".part-*")) and not (tmp_path.parent / "escaped.txt").exists()
