"""Checks that depend on settings. The shape of the request is already checked by its schema."""

from app.ai.errors import MessageTooLongError
from app.services.settings import RuntimeSettings


def check_message(message: str, settings: RuntimeSettings) -> None:
    if len(message) > settings.max_message_chars:
        raise MessageTooLongError(
            f"The message is too long. The limit is {settings.max_message_chars:,} characters."
        )
