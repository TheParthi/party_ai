"""Images people send: checking them, and keeping them only when their owner has asked for that."""

import asyncio
import base64
import binascii
import io
import uuid
import warnings
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from PIL import Image, ImageOps
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.adapters.base import ImageData
from app.ai.prompts import PreparedImage
from app.core.errors import AppError, InvalidInputError, NotFoundError
from app.models import MessageImage
from app.schemas.answers import ImageInput
from app.schemas.asks import ImageInfo
from app.services.settings import RuntimeSettings

FORMATS = ("PNG", "JPEG", "WEBP")
MIN_SIDE = 8
_PNG_LIMIT = 4_000_000
"""A PNG larger than this is a photograph more often than text, so it is sent as a JPEG."""

# Decoding a large image takes over 100 MB for a moment, so only two are decoded at the same time.
_decoding = asyncio.Semaphore(2)


class ImageError(AppError):
    status_code = 422
    code = "invalid_image"


class ImageTooLargeError(AppError):
    status_code = 413
    code = "image_too_large"


def _decode(data: str, limit: int) -> bytes:
    encoded = data.partition(",")[2] if data.startswith("data:") else data
    if len(encoded) > limit * 4 // 3 + 4:
        raise ImageTooLargeError(f"The image is too large. The limit is {limit / 1_000_000:g} MB.")
    try:
        return base64.b64decode(encoded, validate=True)
    except binascii.Error:
        raise ImageError("The image could not be read.") from None


def normalize(raw: bytes, settings: RuntimeSettings) -> tuple[ImageData, int, int]:
    """Decode the image completely and write it again.

    What leaves here is a plain PNG or JPEG: no location or camera details, no second file hidden behind the
    image, no animation, and a format every provider accepts. The type comes from the content, never from
    what the client says.
    """
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw), formats=FORMATS) as opened:
                width, height = opened.size
                if width * height > settings.max_image_megapixels * 1_000_000:
                    raise ImageTooLargeError(
                        f"The image has too many pixels: the limit is {settings.max_image_megapixels} MP."
                    )
                if min(width, height) < MIN_SIDE:
                    raise ImageError("The image is too small to show anything.")
                source_format = opened.format
                opened.load()
                image = ImageOps.exif_transpose(opened)
    except AppError:
        raise
    except Exception:  # noqa: BLE001
        # Decoders raise many kinds of errors for damaged files.
        raise ImageError("This file is not a readable PNG, JPEG or WebP image.") from None

    transparent = image.has_transparency_data
    image = image.convert("RGBA" if transparent else "RGB")
    if transparent:
        # Models see transparency as black, which hides dark text.
        background = Image.new("RGB", image.size, "white")
        background.paste(image, mask=image.getchannel("A"))
        image = background
    if max(image.size) > settings.max_image_side:
        image.thumbnail((settings.max_image_side, settings.max_image_side), Image.Resampling.LANCZOS)

    output = io.BytesIO()
    if source_format != "JPEG":
        image.save(output, "PNG", compress_level=6)
    if source_format == "JPEG" or output.tell() > _PNG_LIMIT:
        output = io.BytesIO()
        image.save(output, "JPEG", quality=92, subsampling=0)
        return ImageData("image/jpeg", output.getvalue()), *image.size
    return ImageData("image/png", output.getvalue()), *image.size


async def prepare(
    session: AsyncSession, owner_id: uuid.UUID, inputs: Sequence[ImageInput], settings: RuntimeSettings
) -> tuple[PreparedImage, ...]:
    if len(inputs) > settings.max_images_per_message:
        raise InvalidInputError(f"Send at most {settings.max_images_per_message} images with one message.")
    prepared = []
    for item in inputs:
        if item.id is not None:
            stored = await find(session, owner_id, item.id)
            data = ImageData(stored.media_type, stored.data)
            prepared.append(
                PreparedImage(stored.id, stored.name, stored.width, stored.height, data, is_new=False)
            )
            continue
        async with _decoding:
            raw = _decode(item.data or "", settings.max_image_megabytes * 1_000_000)
            data, width, height = await asyncio.to_thread(normalize, raw, settings)
        prepared.append(PreparedImage(uuid.uuid4(), item.name, width, height, data))
    return tuple(prepared)


# --- Images that are kept ------------------------------------------------------------------------


async def find(session: AsyncSession, owner_id: uuid.UUID, image_id: uuid.UUID) -> MessageImage:
    query = select(MessageImage).where(
        MessageImage.id == image_id,
        MessageImage.user_id == owner_id,
        MessageImage.expires_at > datetime.now(UTC),
    )
    image = await session.scalar(query)
    if image is None:
        raise NotFoundError("This image is no longer kept. Send it again.")
    return image


async def mark_kept(session: AsyncSession, owner_id: uuid.UUID, found: Sequence[ImageInfo]) -> None:
    """Note on each image whether it can still be fetched."""
    if not found:
        return
    query = select(MessageImage.id).where(
        MessageImage.id.in_([image.id for image in found]),
        MessageImage.user_id == owner_id,
        MessageImage.expires_at > datetime.now(UTC),
    )
    kept = set((await session.scalars(query)).all())
    for image in found:
        image.is_kept = image.id in kept


def keep(
    session: AsyncSession,
    owner_id: uuid.UUID,
    message_id: uuid.UUID,
    images: Sequence[PreparedImage],
    settings: RuntimeSettings,
) -> None:
    """Add the images to the transaction that saves their message."""
    expires_at = datetime.now(UTC) + timedelta(days=settings.image_retention_days)
    session.add_all(
        MessageImage(
            id=image.id,
            user_id=owner_id,
            message_id=message_id,
            name=image.name,
            media_type=image.data.media_type,
            width=image.width,
            height=image.height,
            data=image.data.content,
            expires_at=expires_at,
        )
        for image in images
        if image.is_new
    )


async def remove(session: AsyncSession, owner_id: uuid.UUID, image_id: uuid.UUID | None = None) -> None:
    """Delete one image, or all images of this user, for good."""
    query = delete(MessageImage).where(MessageImage.user_id == owner_id)
    if image_id is not None:
        query = query.where(MessageImage.id == image_id)
        if await session.scalar(query.returning(MessageImage.id)) is None:
            raise NotFoundError("This image is no longer kept.")
    else:
        await session.execute(query)
    await session.commit()


async def remove_expired(session: AsyncSession) -> None:
    await session.execute(delete(MessageImage).where(MessageImage.expires_at <= datetime.now(UTC)))
    await session.commit()
