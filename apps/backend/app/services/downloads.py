"""The packages that signed-in people may download. Only names that match a pattern here are ever sent."""

import hashlib
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.models.enums import Product
from app.schemas.plans import DownloadOut, DownloadPlatform

_VERSION = re.compile(r"\d+\.\d+\.\d+")
_FILES = {
    DownloadPlatform.WINDOWS: (Product.DESKTOP, "Party_{version}_x64-setup.exe"),
    DownloadPlatform.CHROME: (Product.EXTENSION, "party-extension-chrome-{version}.zip"),
    DownloadPlatform.EDGE: (Product.EXTENSION, "party-extension-edge-{version}.zip"),
}


@dataclass(frozen=True)
class Package:
    path: Path
    about: DownloadOut


@lru_cache(maxsize=64)
def _digest(path: Path, size: int, changed: int) -> str:
    """Kept while the file stays the same."""
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def packages(folder: Path) -> dict[DownloadPlatform, Package]:
    """The newest one for each platform. Reads files, so call it from a thread."""
    versions = [entry.name for entry in folder.iterdir()] if folder.is_dir() else []
    newest = sorted(
        (name for name in versions if _VERSION.fullmatch(name)),
        key=lambda name: tuple(map(int, name.split("."))),
        reverse=True,
    )
    found = {}
    for platform, (product, pattern) in _FILES.items():
        for version in newest:
            path = folder / version / pattern.format(version=version)
            if path.is_file():
                state = path.stat()
                about = DownloadOut(
                    product=product,
                    platform=platform,
                    version=version,
                    file_name=path.name,
                    size=state.st_size,
                    sha256=_digest(path, state.st_size, state.st_mtime_ns),
                )
                found[platform] = Package(path, about)
                break
    return found
