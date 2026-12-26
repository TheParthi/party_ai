"""Values stored in the database as short strings, guarded by CHECK constraints."""

from enum import StrEnum


class RoleName(StrEnum):
    SUPER_ADMIN = "SUPER_ADMIN"
    ADMIN = "ADMIN"
    USER = "USER"


class UserStatus(StrEnum):
    ACTIVE = "ACTIVE"
    DISABLED = "DISABLED"
    DELETED = "DELETED"
    """Its owner left. Orders and usage still point here, but nothing says any more who it was."""


class Client(StrEnum):
    """The program somebody signed in with."""

    WEB = "web"
    """The admin panel."""
    WEBSITE = "website"
    EXTENSION = "extension"
    DESKTOP = "desktop"


class Product(StrEnum):
    """What people use and pay for. Each has plans and allowances of its own."""

    EXTENSION = "EXTENSION"
    DESKTOP = "DESKTOP"


class AllowanceKind(StrEnum):
    TEXT = "TEXT"
    IMAGE = "IMAGE"
    AUDIO = "AUDIO"


class OrderStatus(StrEnum):
    PENDING = "PENDING"
    PAID = "PAID"
    DECLINED = "DECLINED"
    CANCELLED = "CANCELLED"


class Theme(StrEnum):
    SYSTEM = "SYSTEM"
    LIGHT = "LIGHT"
    DARK = "DARK"


class ConnectionStatus(StrEnum):
    UNTESTED = "UNTESTED"
    HEALTHY = "HEALTHY"
    FAILING = "FAILING"


class CredentialStatus(StrEnum):
    ACTIVE = "ACTIVE"
    REPLACED = "REPLACED"
    REVOKED = "REVOKED"


class ErrorCategory(StrEnum):
    """Every provider failure is normalized to one of these."""

    INVALID_CREDENTIAL = "INVALID_CREDENTIAL"
    UNAUTHORIZED = "UNAUTHORIZED"
    RATE_LIMITED = "RATE_LIMITED"
    QUOTA_EXHAUSTED = "QUOTA_EXHAUSTED"
    PROVIDER_UNAVAILABLE = "PROVIDER_UNAVAILABLE"
    NETWORK = "NETWORK"
    TIMEOUT = "TIMEOUT"
    UNSUPPORTED_MODEL = "UNSUPPORTED_MODEL"
    INVALID_REQUEST = "INVALID_REQUEST"
    CONTENT_BLOCKED = "CONTENT_BLOCKED"
    UNKNOWN = "UNKNOWN"


class CodeCheckStatus(StrEnum):
    """What a parser says about code in an answer. The code is never run."""

    SYNTAX_OK = "SYNTAX_OK"
    SYNTAX_ERROR = "SYNTAX_ERROR"
    NOT_CHECKED = "NOT_CHECKED"


class Capability(StrEnum):
    TEXT_INPUT = "TEXT_INPUT"
    TEXT_OUTPUT = "TEXT_OUTPUT"
    IMAGE_INPUT = "IMAGE_INPUT"
    STREAMING = "STREAMING"


class ModelAvailability(StrEnum):
    UNVALIDATED = "UNVALIDATED"
    AVAILABLE = "AVAILABLE"
    UNAVAILABLE = "UNAVAILABLE"


class ConfigSource(StrEnum):
    MANUAL = "MANUAL"
    PROVIDER_DISCOVERY = "PROVIDER_DISCOVERY"


class Currency(StrEnum):
    INR = "INR"
    USD = "USD"


class TaskType(StrEnum):
    GENERAL_TEXT = "GENERAL_TEXT"
    CODING = "CODING"
    IMAGE = "IMAGE"
    MEETING_STT = "MEETING_STT"
    RESUME = "RESUME"


class UsageStatus(StrEnum):
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    REJECTED = "REJECTED"


class TokenSource(StrEnum):
    PROVIDER = "PROVIDER"
    ESTIMATED = "ESTIMATED"
    UNAVAILABLE = "UNAVAILABLE"


class CostStatus(StrEnum):
    CALCULATED = "CALCULATED"
    """Provider token counts and verified prices."""
    ESTIMATED = "ESTIMATED"
    """Estimated token counts, or prices nobody has marked as verified."""
    UNAVAILABLE = "UNAVAILABLE"
    """The provider was reached but the cost cannot be worked out."""
    NOT_CHARGED = "NOT_CHARGED"
    """The request never reached a provider, or the provider refused it."""


class BudgetScope(StrEnum):
    GLOBAL = "GLOBAL"
    USER_DEFAULT = "USER_DEFAULT"
    USER = "USER"


class BudgetPeriod(StrEnum):
    DAILY = "DAILY"
    MONTHLY = "MONTHLY"


class ReservationStatus(StrEnum):
    ACTIVE = "ACTIVE"
    COMMITTED = "COMMITTED"
    RELEASED = "RELEASED"
    EXPIRED = "EXPIRED"
    """Never settled, because the server stopped. The money may be spent, so it still counts."""


class MessageAuthor(StrEnum):
    USER = "USER"
    ASSISTANT = "ASSISTANT"


class MessageStatus(StrEnum):
    COMPLETE = "COMPLETE"
    INCOMPLETE = "INCOMPLETE"
    """The answer was cut short, usually because the caller disconnected."""


class Thinking(StrEnum):
    """How long a model may think before it answers."""

    AUTOMATIC = "AUTOMATIC"
    """Nothing is asked for: the model does what it does by itself."""
    LOW = "LOW"
    MEDIUM = "MEDIUM"


class UnpricedPolicy(StrEnum):
    """What to do with a model whose price is not known."""

    ALLOW = "ALLOW"
    """Serve it, and count a fixed allowance per request against the budget."""
    BLOCK = "BLOCK"


class AuditOutcome(StrEnum):
    SUCCESS = "SUCCESS"
    FAILURE = "FAILURE"
