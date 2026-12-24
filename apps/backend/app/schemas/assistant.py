from datetime import datetime

from pydantic import Field

from app.models.enums import BudgetScope, Currency, TaskType
from app.schemas.admin import BudgetStatus
from app.schemas.common import ApiModel
from app.schemas.meeting import SpeechSupport
from app.schemas.usage import UsageGroup, UsageTotals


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
    conversation_retention_days: int | None
    """Days after its last use. Null when conversations stay until their owner deletes them."""
    speech: SpeechSupport | None
    """Null when the server cannot turn speech into text."""
    website_url: str
    """Where plans are shown and packages can be downloaded."""


class TaskModel(ApiModel):
    """Which model answers a kind of question. Answers name the same model."""

    task_type: TaskType
    provider: str
    model: str
    is_fallback: bool


class OwnBudget(BudgetStatus):
    scope: BudgetScope
    """GLOBAL covers everyone and is shown to administrators only."""


class OwnUsage(ApiModel):
    """What the signed-in user has used since the start of the month."""

    since: datetime
    currency: Currency
    totals: UsageTotals
    by_model: list[UsageGroup]
    by_provider: list[UsageGroup]
    budgets: list[OwnBudget]
