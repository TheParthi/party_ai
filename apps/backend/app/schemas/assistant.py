from pydantic import Field

from app.models.enums import TaskType
from app.schemas.common import ApiModel


class AssistantConfig(ApiModel):
    """What a client needs to know before it asks: what works and what the limits are."""

    version: str
    ai_enabled: bool
    ready: list[TaskType] = Field(description="Task types with a usable model right now")
    max_message_chars: int
    max_context_chars: int
    """Characters of selected or page text with one message."""
    coding_languages: list[str]
    max_image_megabytes: int
    max_images_per_message: int
    image_retention_days: int
