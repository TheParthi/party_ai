"""The speech models that can be installed, and installing them. They are no part of the program."""

import hashlib
import tarfile
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

import httpx

_RELEASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"


@dataclass(frozen=True)
class SpeechModel:
    id: str
    name: str
    languages: tuple[str, ...]
    licence: str
    archive: str
    size: int
    """Bytes to download."""
    sha256: str
    files: tuple[str, ...]
    """What is needed of the archive. The first is the network, or the encoder of a transducer."""


ENGLISH = SpeechModel(
    id="parakeet-110m-en",
    name="NVIDIA Parakeet TDT-CTC 110M",
    languages=("English",),
    licence="CC-BY-4.0",
    archive="sherpa-onnx-nemo-parakeet_tdt_ctc_110m-en-36000-int8.tar.bz2",
    size=104_337_827,
    sha256="17f945007b52ccd8b7200ffc7c5652e9e8e961dfdf479cefcabd06cf5703630b",
    files=("model.int8.onnx", "tokens.txt"),
)
ENGLISH_LARGE = SpeechModel(
    id="parakeet-600m-en",
    name="NVIDIA Parakeet TDT 0.6B v2",
    languages=("English",),
    licence="CC-BY-4.0",
    archive="sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2",
    size=482_440_461,
    sha256="6fc4426b54aa549a0019b8a75b8dea59164e71790a37ac56a045ad57f915f714",
    files=("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"),
)
EUROPEAN = SpeechModel(
    id="parakeet-600m-v3",
    name="NVIDIA Parakeet TDT 0.6B v3",
    languages=(
        "English", "German", "French", "Spanish", "Italian", "Portuguese", "Dutch", "Polish", "Russian",
        "Ukrainian", "Czech", "Slovak", "Slovenian", "Croatian", "Bulgarian", "Romanian", "Hungarian",
        "Greek", "Danish", "Swedish", "Finnish", "Estonian", "Latvian", "Lithuanian", "Maltese",
    ),
    licence="CC-BY-4.0",
    archive="sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2",
    size=488_251_891,
    sha256="a2bc508667e1016024d4a335627c1f3d866a0b9e70a2279fed299b18e756e3d1",
    files=("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"),
)  # fmt: skip
MODELS = {model.id: model for model in (ENGLISH_LARGE, ENGLISH, EUROPEAN)}
"""The best for English comes first."""

VAD_FILE = "silero_vad.onnx"
_VAD_SHA256 = "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6"


class InstallError(Exception):
    """The message can be shown."""


def is_installed(folder: Path, model: SpeechModel) -> bool:
    return (folder / VAD_FILE).is_file() and all((folder / model.id / name).is_file() for name in model.files)


def installed_model(folder: Path, wanted: str = "") -> SpeechModel | None:
    """The chosen model, or the first that is there."""
    candidates = [MODELS[wanted]] if wanted in MODELS else ([] if wanted else list(MODELS.values()))
    return next((model for model in candidates if is_installed(folder, model)), None)


def _download(
    client: httpx.Client, name: str, sha256: str, target: Path, report: Callable[[int], None]
) -> None:
    digest, received = hashlib.sha256(), 0
    try:
        with client.stream("GET", _RELEASE + name) as response, target.open("wb") as file:
            response.raise_for_status()
            for piece in response.iter_bytes(1 << 20):
                digest.update(piece)
                file.write(piece)
                received += len(piece)
                report(received)
    except httpx.HTTPError as exc:
        raise InstallError(f"{name} could not be downloaded: {type(exc).__name__}. Try again.") from None
    if digest.hexdigest() != sha256:
        raise InstallError(
            f"{name} is not the file that was checked for this version. Nothing was installed."
        )


def install(folder: Path, model: SpeechModel, report: Callable[[int], None] = lambda _: None) -> None:
    """Download, check and unpack. Files appear in ``folder`` only when they are complete."""
    folder.mkdir(parents=True, exist_ok=True)
    with (
        tempfile.TemporaryDirectory(dir=folder, prefix=".part-") as temporary,
        httpx.Client(follow_redirects=True, timeout=60) as client,
    ):
        parts = Path(temporary)
        if not (folder / VAD_FILE).is_file():
            _download(client, VAD_FILE, _VAD_SHA256, parts / VAD_FILE, lambda _: None)
            (parts / VAD_FILE).replace(folder / VAD_FILE)
        _download(client, model.archive, model.sha256, parts / "archive", report)
        unpacked = parts / model.id
        unpacked.mkdir()
        with tarfile.open(parts / "archive", "r:bz2") as archive:
            # Only the files we know, written under names of our own. Paths in the archive are not used.
            for member in archive:
                name = PurePosixPath(member.name).name
                if member.isfile() and name in model.files and (source := archive.extractfile(member)):
                    with (unpacked / name).open("wb") as file:
                        while piece := source.read(1 << 20):
                            file.write(piece)
        if missing := [name for name in model.files if not (unpacked / name).is_file()]:
            raise InstallError(f"The download does not contain {', '.join(missing)}.")
        if not (folder / model.id).exists():
            unpacked.replace(folder / model.id)
