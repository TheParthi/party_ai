"""The contract every provider adapter fulfils. Nothing here names a particular provider."""

from abc import ABC, abstractmethod
from base64 import b64encode
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from enum import StrEnum

import httpx

from app.models.enums import Capability, ErrorCategory


class MessageRole(StrEnum):
    USER = "user"
    ASSISTANT = "assistant"


class FinishReason(StrEnum):
    STOP = "stop"
    LENGTH = "length"
    CONTENT_FILTER = "content_filter"
    OTHER = "other"


@dataclass(frozen=True)
class ImageData:
    """The content is left out of ``repr`` so it cannot reach a log."""

    media_type: str
    content: bytes = field(repr=False)

    @property
    def base64(self) -> str:
        return b64encode(self.content).decode()


@dataclass(frozen=True)
class ChatMessage:
    role: MessageRole
    content: str
    images: tuple[ImageData, ...] = ()


@dataclass(frozen=True)
class GenerationRequest:
    model: str
    messages: list[ChatMessage]
    max_output_tokens: int
    system_instruction: str | None = None


@dataclass(frozen=True)
class TokenUsage:
    """As reported by the provider. Output includes reasoning tokens, because they are billed."""

    input_tokens: int
    output_tokens: int

    @property
    def total_tokens(self) -> int:
        return self.input_tokens + self.output_tokens


@dataclass(frozen=True)
class GenerationResult:
    text: str
    finish_reason: FinishReason
    usage: TokenUsage | None


@dataclass(frozen=True)
class StreamChunk:
    """Part of a streamed answer. Usage and the finish reason arrive on later chunks."""

    text: str = ""
    finish_reason: FinishReason | None = None
    usage: TokenUsage | None = None


@dataclass(frozen=True)
class SpeechRequest:
    """The sound is left out of ``repr`` so it cannot reach a log."""

    model: str
    sound: bytes = field(repr=False)
    """A WAV file."""
    language: str | None = None
    """Two letters, or ``None`` to let the model find out."""
    hint: str = ""
    """What the talk is about, so that its names and terms are written correctly."""


@dataclass(frozen=True)
class SpokenPart:
    text: str
    silence: float = 0.0
    """How likely it is that nobody spoke, from 0 to 1."""
    score: float = 0.0
    """How sure the model is of its words: 0 is certain, lower is less."""


@dataclass(frozen=True)
class DiscoveredModel:
    """What the provider's API says about a model. ``None`` means the provider does not say."""

    identifier: str
    display_name: str
    context_window: int | None = None
    max_output_tokens: int | None = None
    supports_generation: bool | None = None
    supports_streaming: bool | None = None


@dataclass(frozen=True)
class ProviderContext:
    """Everything one call needs. The key is left out of ``repr`` so it cannot reach a log."""

    http: httpx.AsyncClient
    api_key: str = field(repr=False)
    base_url: str
    timeout: httpx.Timeout


class ProviderError(Exception):
    """A provider failure in normalized form.

    The provider's own message is deliberately not kept: some providers repeat part of the key in it.
    """

    def __init__(
        self,
        category: ErrorCategory,
        *,
        http_status: int | None = None,
        provider_code: str | None = None,
        retry_after: float | None = None,
        may_be_billed: bool = False,
        usage: TokenUsage | None = None,
    ) -> None:
        super().__init__(category.value)
        self.category = category
        self.http_status = http_status
        self.provider_code = provider_code
        self.retry_after = retry_after
        self.may_be_billed = may_be_billed
        """The provider may have done the work although we did not get the answer."""
        self.usage = usage


TEXT_AND_IMAGE = frozenset(
    {Capability.TEXT_INPUT, Capability.TEXT_OUTPUT, Capability.STREAMING, Capability.IMAGE_INPUT}
)


@dataclass(frozen=True)
class AdapterInfo:
    """Describes a provider type to administrators."""

    type: str
    display_name: str
    description: str
    default_base_url: str | None
    """``None`` means the administrator must supply the address."""
    key_page_url: str | None
    setup_hint: str
    capabilities: frozenset[Capability]
    """What the adapter's code can do today. A model may support more."""
    transcribes: bool = False
    """It can send sound to a model that turns speech into text."""
    least_billed_seconds: int = 0
    """Shorter sound costs as much as this many seconds."""


class ProviderAdapter(ABC):
    info: AdapterInfo

    def check_key_format(self, api_key: str) -> str | None:
        """Return a reason when the key cannot be right. Formats change, so check very little."""
        return None

    @abstractmethod
    async def verify_connection(self, context: ProviderContext) -> None:
        """Make the cheapest authenticated request. Raise ``ProviderError`` when it fails."""

    @abstractmethod
    async def list_models(self, context: ProviderContext) -> list[DiscoveredModel]:
        """List models that the credential can see."""

    @abstractmethod
    async def find_model(self, context: ProviderContext, identifier: str) -> DiscoveredModel | None:
        """Look one model up, or return ``None`` when the provider does not have it."""

    @abstractmethod
    async def generate(self, context: ProviderContext, request: GenerationRequest) -> GenerationResult:
        """Generate a complete answer."""

    @abstractmethod
    def stream(self, context: ProviderContext, request: GenerationRequest) -> AsyncIterator[StreamChunk]:
        """Generate an answer piece by piece. Closing the iterator closes the provider connection."""

    async def transcribe(self, context: ProviderContext, request: SpeechRequest) -> list[SpokenPart]:
        """Turn speech into text. Only adapters whose ``info.transcribes`` is true can."""
        raise ProviderError(ErrorCategory.UNSUPPORTED_MODEL)
