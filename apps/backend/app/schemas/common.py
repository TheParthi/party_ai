from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, StringConstraints


class ApiModel(BaseModel):
    """Base for responses built from database objects."""

    model_config = ConfigDict(from_attributes=True)


class ApiInput(BaseModel):
    """Base for request bodies. Unknown fields are refused rather than ignored."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Page[T](BaseModel):
    items: list[T]
    total: int
    limit: int
    offset: int


Email = Annotated[EmailStr, AfterValidator(str.lower)]
Name = Annotated[str, StringConstraints(min_length=1, max_length=120)]
NewPassword = Annotated[str, StringConstraints(min_length=12, max_length=128, strip_whitespace=False)]
