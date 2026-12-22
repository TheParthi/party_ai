from enum import StrEnum
from typing import Any

from sqlalchemy import Enum
from sqlalchemy.orm import MappedColumn, mapped_column


def enum_type(enum: type[StrEnum]) -> Enum:
    """A VARCHAR with a CHECK constraint: easier to extend in a migration than a PostgreSQL ENUM."""
    return Enum(
        enum,
        native_enum=False,
        create_constraint=True,
        length=32,
        values_callable=lambda members: [member.value for member in members],
        name=f"{enum.__name__.lower()}_valid",
    )


def enum_column(enum: type[StrEnum], **kwargs: Any) -> MappedColumn[Any]:
    default = kwargs.get("default")
    if default is not None:
        kwargs["server_default"] = default.value
    return mapped_column(enum_type(enum), **kwargs)
