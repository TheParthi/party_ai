import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import StringConstraints

from app.models.enums import Client, RoleName, Theme, UserStatus
from app.schemas.asks import (
    CodeLevel,
    CodeOrder,
    CodeStyle,
    LanguageName,
    ProgrammingLanguage,
    QuestionKind,
    ResponseStyle,
)
from app.schemas.common import ApiInput, ApiModel, Email, Name, NewPassword

CustomInstructions = Annotated[str, StringConstraints(max_length=1_500, strip_whitespace=True)]

MAX_BACKGROUND = 12_000
"""Room for a whole résumé: every position, project, skill and certificate."""
Field = Annotated[str, StringConstraints(max_length=120, strip_whitespace=True)]
Background = Annotated[str, StringConstraints(max_length=MAX_BACKGROUND, strip_whitespace=True)]


class Preferences(ApiModel):
    response_style: ResponseStyle = ResponseStyle.BALANCED
    target_language: LanguageName = "English"
    """What TRANSLATE uses when the request names no language."""
    programming_language: ProgrammingLanguage | None = None
    """Null means the first language that the administrator lists."""
    detect_programming_language: bool = True
    """Use the language that a problem asks for, when it asks for one."""
    code_level: CodeLevel | None = None
    code_style: CodeStyle | None = None
    code_order: CodeOrder | None = None
    keep_images: bool = False
    """Keep sent images with their conversation for the configured number of days."""
    answer_language: LanguageName | None = None
    """What answers are written in. Null means the language of the question."""
    question_type: QuestionKind | None = None
    """What captured and selected questions are. Null lets the server find out."""
    custom_instructions: CustomInstructions = ""
    """Wishes of the user for every answer."""
    field: Field = ""
    """Profession or field of study. Words with several meanings are meant as in this field."""
    background: Background = ""
    """Experience, projects and skills, for questions about the user."""


class PreferencesUpdate(ApiInput):
    """Only the fields that are sent change."""

    response_style: ResponseStyle | None = None
    target_language: LanguageName | None = None
    programming_language: ProgrammingLanguage | None = None
    detect_programming_language: bool | None = None
    code_level: CodeLevel | None = None
    code_style: CodeStyle | None = None
    code_order: CodeOrder | None = None
    keep_images: bool | None = None
    answer_language: LanguageName | None = None
    question_type: QuestionKind | None = None
    custom_instructions: CustomInstructions | None = None
    field: Field | None = None
    background: Background | None = None


class ResumeInput(ApiInput):
    data: Annotated[str, StringConstraints(min_length=1, max_length=7_000_000)]
    """A PDF, a Word document (.docx) or a text file, in Base64."""


class PersonOut(ApiModel):
    """What administrators see of a user. Nothing of what the user has told Party, such as a résumé."""

    id: uuid.UUID
    email: str
    full_name: str
    role: RoleName
    status: UserStatus
    last_login_at: datetime | None
    created_at: datetime


class UserOut(PersonOut):
    """What the users see of themselves."""

    theme: Theme
    preferences: Preferences
    has_password: bool = True
    """False for people who sign in with Google and never chose one."""


class LoginInput(ApiInput):
    email: Email
    password: Annotated[str, StringConstraints(min_length=1, max_length=128, strip_whitespace=False)]


class RegisterInput(ApiInput):
    email: Email
    full_name: Name
    password: NewPassword


class TokenResponse(ApiModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105
    expires_in: int
    user: UserOut
    csrf_token: str | None = None
    """Only for the browser extension and the Windows application, which cannot read the cookie."""


class SessionOut(ApiModel):
    id: uuid.UUID
    client: Client | None
    """Null for sessions from before version 0.16."""
    ip_address: str | None
    user_agent: str | None
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime


class UserDetail(PersonOut):
    active_sessions: list[SessionOut]


class UserCreate(ApiInput):
    email: Email
    full_name: Name
    password: NewPassword
    role: RoleName = RoleName.USER


class RoleInput(ApiInput):
    role: RoleName


class PasswordSetInput(ApiInput):
    password: NewPassword


class RevokedSessions(ApiModel):
    revoked: int


class ProfileUpdate(ApiInput):
    full_name: Name | None = None
    theme: Theme | None = None
    preferences: PreferencesUpdate | None = None


OwnPassword = Annotated[str, StringConstraints(min_length=1, max_length=128, strip_whitespace=False)]


class AccountDeletion(ApiInput):
    password: OwnPassword | None = None
    """Left out by accounts without one. They must have signed in within the last 15 minutes."""


class ForgottenPassword(ApiInput):
    email: Email


class NewPasswordInput(ApiInput):
    token: Annotated[str, StringConstraints(min_length=1, max_length=2_000)]
    """What follows the # in the link of the email."""
    new_password: NewPassword


class PasswordChange(ApiInput):
    current_password: OwnPassword | None = None
    """Left out by accounts without one, as when an account is deleted."""
    new_password: NewPassword


class BrowserSignInOut(ApiModel):
    """A program signs in through the website."""

    secret: str
    """For the program alone: it picks up the session with it."""
    url: str
    """The page to open in the browser."""
    code: str
    """To show meanwhile. The page shows the same."""
    expires_in: int


class BrowserSignInAsked(ApiModel):
    """What the page shows before somebody agrees."""

    client: Client
    code: str


class BrowserSignInSecret(ApiInput):
    secret: Annotated[str, StringConstraints(min_length=1, max_length=200)]
