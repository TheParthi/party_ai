"""Process configuration, read from the environment and validated at startup."""

import base64
import binascii
import re
from enum import StrEnum
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Self
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

APP_VERSION = "0.18.3"
# In the container image the application sits at /srv/app, where there is no .env to find.
_PARENTS = Path(__file__).resolve().parents
REPOSITORY_ROOT = _PARENTS[4] if len(_PARENTS) > 4 else _PARENTS[-1]


class Environment(StrEnum):
    DEVELOPMENT = "development"
    TEST = "test"
    PRODUCTION = "production"


class LogFormat(StrEnum):
    JSON = "json"
    CONSOLE = "console"


def parse_encryption_keys(raw: str) -> list[tuple[str, bytes]]:
    """Parse ``key_id:base64`` pairs. Error messages never contain key material."""
    keys: list[tuple[str, bytes]] = []
    for position, item in enumerate((part.strip() for part in raw.split(",")), start=1):
        if not item:
            continue
        key_id, separator, encoded = item.partition(":")
        if not separator or not key_id or len(key_id) > 64:
            raise ValueError(f"CREDENTIAL_ENCRYPTION_KEYS entry {position} must look like key_id:base64")
        try:
            key = base64.b64decode(encoded, validate=True)
        except binascii.Error:
            raise ValueError(f"CREDENTIAL_ENCRYPTION_KEYS entry {position} is not valid base64") from None
        if len(key) != 32:
            raise ValueError(f"CREDENTIAL_ENCRYPTION_KEYS entry {position} must decode to 32 bytes")
        keys.append((key_id, key))
    if len({key_id for key_id, _ in keys}) != len(keys):
        raise ValueError("CREDENTIAL_ENCRYPTION_KEYS contains a duplicate key id")
    return keys


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPOSITORY_ROOT / ".env", extra="ignore", hide_input_in_errors=True, env_ignore_empty=True
    )

    environment: Environment = Environment.DEVELOPMENT
    database_url: SecretStr
    database_pool_size: int = Field(default=10, ge=1, le=100)

    jwt_secret: SecretStr
    access_token_minutes: int = Field(default=15, ge=1, le=120)
    refresh_token_days: int = Field(default=14, ge=1, le=90)
    cookie_secure: bool = False

    credential_encryption_keys: SecretStr = SecretStr("")

    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)
    log_level: str = "INFO"
    log_format: LogFormat = LogFormat.JSON
    docs_enabled: bool = True
    backend_port: int = Field(default=8200, ge=1, le=65535)
    max_request_bytes: int = Field(default=262_144, ge=1024)
    max_image_request_bytes: int = Field(default=40_000_000, ge=1024)
    """For signed-in users, on the endpoints that take images."""

    website_url: str = "http://localhost:5200"
    """The public website. The applications link to its prices."""
    downloads_dir: Path = REPOSITORY_ROOT / "release"
    """Folders named by version, as `npm run release` makes them."""

    razorpay_key_id: str = ""
    """Public: the browser opens the payment window with it. Without the two keys, people pay you directly."""
    razorpay_key_secret: SecretStr = SecretStr("")
    razorpay_api_url: str = "https://api.razorpay.com"
    """Only the tests change it."""

    google_client_id: str = ""
    """People can sign in with Google when it and the secret are set. It is public: Google shows it."""
    google_client_secret: SecretStr = SecretStr("")
    google_sign_in_url: str = "https://accounts.google.com/o/oauth2/v2/auth"
    google_token_url: str = "https://oauth2.googleapis.com/token"  # noqa: S105
    """Only the tests change these two."""

    mail_host: str = ""
    """An SMTP server. With it, people who forgot their password get a link by email. Empty: they write to
    you, and an administrator sets a new password."""
    mail_port: int = Field(default=587, ge=1, le=65535)
    mail_user: str = ""
    mail_password: SecretStr = SecretStr("")
    mail_from: str = ""
    """The address that the emails come from."""

    speech_model_dir: Path = REPOSITORY_ROOT / ".models" / "speech"
    speech_model: str = ""
    """Which installed model to use. Empty takes the first one found. Without any, speech is not offered."""
    speech_threads: int = Field(default=4, ge=1, le=16)
    """Processor threads for one piece of speech."""
    speech_max_sessions: int = Field(default=4, ge=1, le=100)
    """People who can be listened to at the same time in this process."""

    provider_connect_timeout_seconds: float = Field(default=5, gt=0, le=60)
    provider_test_timeout_seconds: float = Field(default=15, gt=0, le=120)
    provider_allow_private_urls: bool = False

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip().rstrip("/") for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("cors_origins")
    @classmethod
    def check_origins(cls, value: list[str]) -> list[str]:
        for origin in value:
            parts = urlsplit(origin)
            if parts.scheme not in {"http", "https"} or not parts.netloc or parts.path:
                raise ValueError("CORS_ORIGINS must list exact origins such as https://admin.example.com")
        return value

    @field_validator("database_url")
    @classmethod
    def check_database_url(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value().startswith("postgresql+asyncpg://"):
            raise ValueError("DATABASE_URL must start with postgresql+asyncpg://")
        return value

    @field_validator("jwt_secret")
    @classmethod
    def check_jwt_secret(cls, value: SecretStr) -> SecretStr:
        if len(value.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        return value

    @field_validator("credential_encryption_keys")
    @classmethod
    def check_encryption_keys(cls, value: SecretStr) -> SecretStr:
        parse_encryption_keys(value.get_secret_value())
        return value

    @field_validator("razorpay_key_id")
    @classmethod
    def check_razorpay_key(cls, value: str) -> str:
        # Every visitor can read this one, so a secret that was entered in the wrong line must not pass.
        if value and not re.fullmatch(r"rzp_(test|live)_\w+", value):
            raise ValueError("RAZORPAY_KEY_ID must begin with rzp_test_ or rzp_live_")
        return value

    @field_validator("google_client_id")
    @classmethod
    def check_google_id(cls, value: str) -> str:
        # As with Razorpay: a secret in the wrong line must not become public.
        if value and not re.fullmatch(r"[\w-]+\.apps\.googleusercontent\.com", value):
            raise ValueError("GOOGLE_CLIENT_ID must end with .apps.googleusercontent.com")
        return value

    @field_validator("mail_from")
    @classmethod
    def check_sender(cls, value: str) -> str:
        if value and not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+", value):
            raise ValueError("MAIL_FROM must be an email address alone, such as help@example.com")
        return value

    @field_validator("log_level")
    @classmethod
    def check_log_level(cls, value: str) -> str:
        level = value.upper()
        if level not in {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}:
            raise ValueError("LOG_LEVEL must be DEBUG, INFO, WARNING, ERROR or CRITICAL")
        return level

    @model_validator(mode="after")
    def check_razorpay_keys(self) -> Self:
        if bool(self.razorpay_key_id) != bool(self.razorpay_key_secret.get_secret_value()):
            raise ValueError("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET belong together: set both or none")
        return self

    @model_validator(mode="after")
    def check_google_keys(self) -> Self:
        if bool(self.google_client_id) != bool(self.google_client_secret.get_secret_value()):
            raise ValueError("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET belong together: set both or none")
        return self

    @model_validator(mode="after")
    def check_mail(self) -> Self:
        if bool(self.mail_host) != bool(self.mail_from):
            raise ValueError("MAIL_HOST and MAIL_FROM belong together: set both or none")
        if bool(self.mail_user) != bool(self.mail_password.get_secret_value()):
            raise ValueError("MAIL_USER and MAIL_PASSWORD belong together: set both or none")
        return self

    @model_validator(mode="after")
    def check_production(self) -> Self:
        if self.environment is not Environment.PRODUCTION:
            return self
        problems = []
        if not parse_encryption_keys(self.credential_encryption_keys.get_secret_value()):
            problems.append("CREDENTIAL_ENCRYPTION_KEYS is required")
        if not self.cookie_secure:
            problems.append("COOKIE_SECURE must be true")
        if not self.cors_origins:
            problems.append("CORS_ORIGINS is required")
        if not self.website_url.startswith("https://"):
            problems.append("WEBSITE_URL must use https")
        if any(not origin.startswith("https://") for origin in self.cors_origins):
            problems.append("CORS_ORIGINS must use https")
        if self.provider_allow_private_urls:
            problems.append("PROVIDER_ALLOW_PRIVATE_URLS must be false")
        if self.razorpay_key_id.startswith("rzp_test_"):
            # Anybody can pay with the published test cards, and would get a plan for nothing.
            problems.append("RAZORPAY_KEY_ID must be a live key")
        if not self.razorpay_api_url.startswith("https://"):
            problems.append("RAZORPAY_API_URL must use https")
        if any(not url.startswith("https://") for url in (self.google_sign_in_url, self.google_token_url)):
            problems.append("GOOGLE_SIGN_IN_URL and GOOGLE_TOKEN_URL must use https")
        if problems:
            raise ValueError("Unsafe production configuration: " + "; ".join(problems))
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
