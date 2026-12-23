"""Checks that depend on settings. The shape of the request is already checked by its schema."""

from app.ai.errors import MessageTooLongError
from app.ai.prompts import Ask
from app.services.settings import RuntimeSettings


def check_ask(ask: Ask, settings: RuntimeSettings) -> None:
    if len(ask.message) > settings.max_message_chars:
        raise MessageTooLongError(
            f"The message is too long. The limit is {settings.max_message_chars:,} characters."
        )
    source = ask.details.source
    if source and len(source.text) > settings.max_context_chars:
        raise MessageTooLongError(
            f"The attached text is too long. The limit is {settings.max_context_chars:,} characters."
        )
