"""Values passed between the parts of the orchestration engine."""

import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from decimal import Decimal

from app.ai.prompts import Ask, PreparedImage
from app.models import ProviderCredential
from app.models.enums import Capability, Currency, Product, TaskType
from app.schemas.identity import Preferences
from app.services.settings import RuntimeSettings


@dataclass(frozen=True)
class Prices:
    """Per million tokens."""

    input: Decimal
    output: Decimal
    currency: Currency
    verified: bool


@dataclass(frozen=True)
class Target:
    """One model a request can be sent to, read once so later edits do not affect a running request."""

    priority: int
    model_id: uuid.UUID
    model_identifier: str
    model_name: str
    provider_id: uuid.UUID
    provider_name: str
    provider_type: str
    base_url: str | None
    credential: ProviderCredential = field(repr=False)
    capabilities: frozenset[Capability]
    context_window: int | None
    max_output_tokens: int | None
    prices: Prices | None

    @property
    def is_fallback(self) -> bool:
        return self.priority > 1


@dataclass(frozen=True)
class RoutePlan:
    task_type: TaskType
    targets: list[Target]
    timeout_seconds: int
    max_retries: int
    first_text_seconds: float
    """How long a model may stay silent while another one is left."""
    retries_before_fallback: int


@dataclass(frozen=True)
class AiRequest:
    """A validated request."""

    user_id: uuid.UUID
    ask: Ask | None
    """``None`` answers the conversation's last question again and replaces its answer."""
    conversation_id: uuid.UUID | None
    streamed: bool
    save: bool = True
    """False leaves the conversation as it is."""
    images: tuple[PreparedImage, ...] = ()
    """Only when answering again: the question's images, if the client still has them."""
    change: Callable[[Ask, RuntimeSettings], Ask] | None = None
    """Only when answering again: makes another request of the stored question."""
    keep_images: bool = False
    """The user wants images to stay with the conversation for a while."""
    product: Product | None = None
    """Where the person asked. ``None`` for requests that the program makes for itself."""
    preferences: Preferences | None = None
    """What the user wants of every answer. ``None`` for requests that the program makes for itself."""
