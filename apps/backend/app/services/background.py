"""Reads a résumé, so that answers fit the field of the person who asks.

Only its text is used, once. The file is never stored. Contact details are taken out before a model
sees it.
"""

import asyncio
import io
import re
import zipfile
from xml.etree import ElementTree

from app.core.errors import InvalidInputError
from app.schemas.identity import MAX_BACKGROUND

MAX_BYTES = 5_000_000
MAX_PAGES = 12
MAX_CHARS = 20_000
_MAX_XML = 8_000_000
_READ_SECONDS = 20
_WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

_CONTACT = re.compile(
    r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?://|www\.)\S+|\b(?:linkedin|github)\.com/\S+|(?<![\w.])\+?\d(?:[\s().-]*\d){8,14}(?!\w)",
    re.IGNORECASE,
)


def _pdf(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted and not reader.decrypt(""):
        raise InvalidInputError("This PDF is protected with a password. Save it without one and try again.")
    return "\n".join(page.extract_text() or "" for page in reader.pages[:MAX_PAGES])


def _word(data: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        part = archive.getinfo("word/document.xml")
        if part.file_size > _MAX_XML:
            raise InvalidInputError("This document is too large to read.")
        xml = archive.read(part)
    # A document of Word never declares entities. One that does is an attempt to fill the memory.
    if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
        raise InvalidInputError("This document could not be read.")
    lines = []
    for paragraph in ElementTree.fromstring(xml).iter(f"{_WORD}p"):  # noqa: S314
        pieces = [
            (node.text or "") if node.tag == f"{_WORD}t" else " "
            for node in paragraph.iter()
            if node.tag in {f"{_WORD}t", f"{_WORD}tab", f"{_WORD}br"}
        ]
        lines.append("".join(pieces))
    return "\n".join(lines)


def _text_of(data: bytes) -> str:
    if data.startswith(b"%PDF-"):
        return _pdf(data)
    if data.startswith(b"PK\x03\x04"):
        return _word(data)
    if b"\x00" in data:
        raise InvalidInputError("Choose a PDF, a Word document (.docx) or a text file.")
    return data.decode("utf-8-sig")


async def read_resume(data: bytes) -> str:
    """The text without contact details. The kind of file comes from its content, never from its name."""
    try:
        async with asyncio.timeout(_READ_SECONDS):
            text = await asyncio.to_thread(_text_of, data)
    except InvalidInputError:
        raise
    except Exception:  # noqa: BLE001
        # Readers raise many kinds of errors for damaged files.
        raise InvalidInputError(
            "This file could not be read. Save it as a PDF or a Word document (.docx) and try again."
        ) from None
    text = re.sub(r"[ \t\xa0]+", " ", _CONTACT.sub(" ", text))
    text = re.sub(r"\s*\n\s*", "\n", text).strip()[:MAX_CHARS]
    if len(text) < 80:
        raise InvalidInputError(
            "There is almost no text in this file. It may be a picture of a page. "
            "Choose one whose text can be selected."
        )
    return text


def split_reply(reply: str) -> tuple[str, str] | None:
    """The field and the background, from the form that the model was asked to fill in."""
    found = re.search(r"FIELD:\W*(.+?)[ *]*\n+\W*BACKGROUND:\**\s*(.+)", reply, re.DOTALL)
    if not found or "\n" in found[1].strip():
        return None
    return found[1].strip(" .*")[:120], found[2].strip()[:MAX_BACKGROUND]
