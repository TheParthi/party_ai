"""Values passed between the parts of the orchestration engine."""

import uuid
from dataclasses import dataclass, field
from decimal import Decimal

from app.models import ProviderCredential
from app.models.enums import Capability, Currency, TaskType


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


@dataclass(frozen=True)
class TextRequest:
    """A validated request for text."""

    user_id: uuid.UUID
    message: str
    conversation_id: uuid.UUID | None
    streamed: bool
    task_type: TaskType = TaskType.GENERAL_TEXT
    replace_last: bool = False
    """Answer the conversation's last question again and replace its answer. ``message`` is not used."""

    @property
    def required_capabilities(self) -> frozenset[Capability]:
        needed = {Capability.TEXT_INPUT, Capability.TEXT_OUTPUT}
        return frozenset(needed | {Capability.STREAMING} if self.streamed else needed)
