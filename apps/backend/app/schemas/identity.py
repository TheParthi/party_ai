import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import StringConstraints

from app.models.enums import RoleName, Theme, UserStatus
from app.schemas.common import ApiInput, ApiModel, Email


class UserOut(ApiModel):
    id: uuid.UUID
    email: str
    full_name: str
    role: RoleName
    status: UserStatus
    theme: Theme
    last_login_at: datetime | None
    created_at: datetime


class LoginInput(ApiInput):
    email: Email
    password: Annotated[str, StringConstraints(min_length=1, max_length=128, strip_whitespace=False)]


class TokenResponse(ApiModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105
    expires_in: int
    user: UserOut
