import uuid
from datetime import datetime
from typing import Annotated

from pydantic import Field, field_validator

from app.models.enums import Capability, TaskType
from app.schemas.common import ApiInput, ApiModel


class RouteTargetOut(ApiModel):
    priority: int
    """1 is the primary model. Higher numbers are fallbacks, tried in order."""
    model_id: uuid.UUID
    model_name: str
    model_identifier: str
    provider_id: uuid.UUID
    provider_name: str
    problem: str | None
    """Why requests skip this model at the moment."""


class RouteOut(ApiModel):
    task_type: TaskType
    is_available: bool
    """False for task types whose processing arrives in a later phase."""
    is_enabled: bool
    timeout_seconds: int | None
    max_retries: int | None
    required_capabilities: list[Capability]
    targets: list[RouteTargetOut]
    updated_at: datetime


class RouteInput(ApiInput):
    is_enabled: bool
    model_ids: Annotated[list[uuid.UUID], Field(max_length=5)]
    """In priority order: the primary model first, then fallbacks."""
    timeout_seconds: Annotated[int, Field(ge=1, le=300)] | None = None
    """Null uses the system default."""
    max_retries: Annotated[int, Field(ge=0, le=5)] | None = None
    """Null uses the system default."""
    required_capabilities: list[Capability] = []

    @field_validator("model_ids")
    @classmethod
    def check_models_differ(cls, value: list[uuid.UUID]) -> list[uuid.UUID]:
        if len(set(value)) != len(value):
            raise ValueError("Choose each model only once")
        return value

    @field_validator("required_capabilities")
    @classmethod
    def remove_repeats(cls, value: list[Capability]) -> list[Capability]:
        return sorted(set(value))
