import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Self

from pydantic import Field, SecretStr, StringConstraints, field_validator, model_validator

from app.models.enums import (
    Capability,
    ConfigSource,
    ConnectionStatus,
    CredentialStatus,
    Currency,
    ErrorCategory,
    ModelAvailability,
)
from app.schemas.common import ApiInput, ApiModel

ProviderName = Annotated[str, StringConstraints(min_length=1, max_length=80)]
BaseUrl = Annotated[str, StringConstraints(min_length=1, max_length=300)]
ModelIdentifier = Annotated[
    str, StringConstraints(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$")
]
Price = Annotated[Decimal, Field(ge=0, le=10_000_000, max_digits=14, decimal_places=6)]


class ProviderType(ApiModel):
    """A kind of provider this backend can talk to."""

    type: str
    display_name: str
    description: str
    default_base_url: str | None
    key_page_url: str | None
    setup_hint: str
    capabilities: list[Capability]


class ConfigurationStatus(StrEnum):
    CONFIGURED = "CONFIGURED"
    UNCONFIGURED = "UNCONFIGURED"


class CredentialOut(ApiModel):
    """The key itself can never be read back."""

    id: uuid.UUID
    status: CredentialStatus
    masked_hint: str
    created_at: datetime
    updated_at: datetime
    last_success_at: datetime | None
    last_failure_at: datetime | None
    last_failure_category: ErrorCategory | None
    retired_at: datetime | None


class ProviderOut(ApiModel):
    id: uuid.UUID
    name: str
    provider_type: str
    type_name: str
    base_url: str | None
    is_enabled: bool
    configuration_status: ConfigurationStatus
    connection_status: ConnectionStatus
    last_test_at: datetime | None
    last_test_latency_ms: int | None
    last_success_at: datetime | None
    last_failure_at: datetime | None
    last_failure_category: ErrorCategory | None
    capabilities: list[Capability]
    credential: CredentialOut | None
    created_at: datetime
    updated_at: datetime


class ProviderDetail(ProviderOut):
    credential_history: list[CredentialOut]


class ProviderCreate(ApiInput):
    name: ProviderName
    provider_type: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    base_url: BaseUrl | None = None


class ProviderUpdate(ApiInput):
    name: ProviderName | None = None
    base_url: BaseUrl | None = None


class CredentialInput(ApiInput):
    api_key: SecretStr

    @field_validator("api_key")
    @classmethod
    def check_key(cls, value: SecretStr) -> SecretStr:
        key = value.get_secret_value().strip()
        if not 8 <= len(key) <= 512:
            raise ValueError("An API key has between 8 and 512 characters")
        if not key.isascii() or not key.isprintable() or " " in key:
            raise ValueError("An API key cannot contain spaces or special characters")
        return SecretStr(key)


class ConnectionTest(ApiModel):
    ok: bool
    latency_ms: int
    tested_at: datetime
    error_category: ErrorCategory | None
    message: str


class RotationResult(ApiModel):
    test: ConnectionTest
    provider: ProviderOut


class AvailableModel(ApiModel):
    """A model the provider offers, with what the provider says about it."""

    identifier: str
    display_name: str
    context_window: int | None
    max_output_tokens: int | None
    already_added: bool


class ModelOut(ApiModel):
    id: uuid.UUID
    provider_id: uuid.UUID
    provider_name: str
    provider_enabled: bool
    model_identifier: str
    display_name: str
    is_enabled: bool
    supports_text_input: bool
    supports_text_output: bool
    supports_image_input: bool
    supports_streaming: bool
    context_window: int | None
    max_output_tokens: int | None
    limits_verified: bool
    input_price_per_million: Decimal | None
    output_price_per_million: Decimal | None
    price_currency: Currency | None
    price_verified: bool
    price_source: str | None
    config_source: ConfigSource
    availability: ModelAvailability
    last_validated_at: datetime | None
    last_validation_error: ErrorCategory | None
    created_at: datetime
    updated_at: datetime


class ModelFields(ApiInput):
    supports_text_input: bool = True
    supports_text_output: bool = True
    supports_image_input: bool = False
    supports_streaming: bool = True
    context_window: Annotated[int, Field(ge=1, le=100_000_000)] | None = None
    max_output_tokens: Annotated[int, Field(ge=1, le=10_000_000)] | None = None
    input_price_per_million: Price | None = None
    output_price_per_million: Price | None = None
    price_currency: Currency | None = None
    price_verified: bool = False
    price_source: Annotated[str, StringConstraints(max_length=300)] | None = None


class ModelCreate(ModelFields):
    provider_id: uuid.UUID
    model_identifier: ModelIdentifier
    display_name: Annotated[str, StringConstraints(min_length=1, max_length=120)]


class ModelUpdate(ModelFields):
    """Only the fields that are sent change. Send null to clear a limit or a price."""

    display_name: Annotated[str, StringConstraints(min_length=1, max_length=120)] = ""
    is_enabled: bool = False

    @model_validator(mode="after")
    def check_something_was_sent(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("Send at least one field to change")
        return self
