import base64

import pytest
from pydantic import ValidationError

from app.core.config import Settings

KEY = "k1:" + base64.b64encode(b"a" * 32).decode()
VALID = {
    "environment": "production",
    "database_url": "postgresql+asyncpg://u:p@db/quickassist",
    "jwt_secret": "s" * 40,
    "credential_encryption_keys": KEY,
    "cors_origins": "https://admin.example.com",
    "cookie_secure": True,
    "website_url": "https://www.example.com",
}


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (
        "DATABASE_URL",
        "JWT_SECRET",
        "CREDENTIAL_ENCRYPTION_KEYS",
        "CORS_ORIGINS",
        "ENVIRONMENT",
        "WEBSITE_URL",
    ):
        monkeypatch.delenv(name, raising=False)


def build(**overrides: object) -> Settings:
    return Settings(_env_file=None, **{**VALID, **overrides})  # type: ignore[arg-type]


def test_valid_production_configuration() -> None:
    assert build().cors_origins == ["https://admin.example.com"]


@pytest.mark.parametrize(
    ("overrides", "expected"),
    [
        ({"credential_encryption_keys": ""}, "CREDENTIAL_ENCRYPTION_KEYS is required"),
        ({"cookie_secure": False}, "COOKIE_SECURE must be true"),
        ({"cors_origins": ""}, "CORS_ORIGINS is required"),
        ({"website_url": "http://www.example.com"}, "WEBSITE_URL must use https"),
        ({"cors_origins": "http://admin.example.com"}, "must use https"),
        ({"cors_origins": "*"}, "exact origins"),
        ({"provider_allow_private_urls": True}, "PROVIDER_ALLOW_PRIVATE_URLS must be false"),
        ({"jwt_secret": "short"}, "at least 32 characters"),
        ({"database_url": "sqlite:///x.db"}, "postgresql+asyncpg"),
        ({"log_level": "loud"}, "LOG_LEVEL"),
        ({"credential_encryption_keys": "k1:not-base64!"}, "not valid base64"),
        ({"credential_encryption_keys": "k1:" + base64.b64encode(b"short").decode()}, "32 bytes"),
        ({"credential_encryption_keys": f"{KEY},{KEY}"}, "duplicate"),
    ],
)
def test_unsafe_production_configuration_is_rejected(overrides: dict[str, object], expected: str) -> None:
    with pytest.raises(ValidationError, match=expected.replace("+", r"\+")):
        build(**overrides)


def test_missing_mandatory_values_are_rejected() -> None:
    with pytest.raises(ValidationError) as caught:
        Settings(_env_file=None)  # type: ignore[call-arg]
    assert {e["loc"][0] for e in caught.value.errors()} == {"database_url", "jwt_secret"}


def test_errors_and_repr_do_not_reveal_secrets() -> None:
    with pytest.raises(ValidationError) as caught:
        build(jwt_secret="tiny-secret-value")
    assert "tiny-secret-value" not in str(caught.value)
    assert "s" * 40 not in repr(build())
