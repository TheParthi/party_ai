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
        "RAZORPAY_KEY_ID",
        "RAZORPAY_KEY_SECRET",
        "RAZORPAY_API_URL",
        "MAIL_HOST",
        "MAIL_FROM",
        "MAIL_USER",
        "MAIL_PASSWORD",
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
        ({"razorpay_key_id": "rzp_live_1"}, "set both or none"),
        ({"razorpay_key_secret": "s"}, "set both or none"),
        ({"razorpay_key_id": "s3cret", "razorpay_key_secret": "rzp_live_1"}, "must begin with rzp_test_"),
        ({"razorpay_key_id": "rzp_test_1", "razorpay_key_secret": "s"}, "must be a live key"),
        ({"razorpay_api_url": "http://127.0.0.1"}, "RAZORPAY_API_URL must use https"),
        ({"mail_host": "smtp.example.com"}, "MAIL_HOST and MAIL_FROM belong together"),
        ({"mail_from": "help@example.com"}, "MAIL_HOST and MAIL_FROM belong together"),
        ({"mail_user": "help@example.com"}, "MAIL_USER and MAIL_PASSWORD belong together"),
        ({"mail_from": "Party <help@example.com>"}, "MAIL_FROM must be an email address"),
        ({"google_client_id": "1-a.apps.googleusercontent.com"}, "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"),
        ({"google_client_secret": "s"}, "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"),
        (
            {"google_client_id": "GOCSPX-secret", "google_client_secret": "s"},
            "GOOGLE_CLIENT_ID must end with",
        ),
        ({"google_token_url": "http://localhost:1/token"}, "GOOGLE_TOKEN_URL must use https"),
    ],
)
def test_unsafe_production_configuration_is_rejected(overrides: dict[str, object], expected: str) -> None:
    with pytest.raises(ValidationError, match=expected.replace("+", r"\+")):
        build(**overrides)


def test_the_live_keys_of_razorpay_are_fine_in_production() -> None:
    assert build(razorpay_key_id="rzp_live_1", razorpay_key_secret="s").razorpay_key_id == "rzp_live_1"


def test_missing_mandatory_values_are_rejected() -> None:
    with pytest.raises(ValidationError) as caught:
        Settings(_env_file=None)  # type: ignore[call-arg]
    assert {e["loc"][0] for e in caught.value.errors()} == {"database_url", "jwt_secret"}


def test_errors_and_repr_do_not_reveal_secrets() -> None:
    with pytest.raises(ValidationError) as caught:
        build(jwt_secret="tiny-secret-value")
    assert "tiny-secret-value" not in str(caught.value)
    assert "s" * 40 not in repr(build())
    paying = build(razorpay_key_id="rzp_live_1", razorpay_key_secret="hidden-value")
    assert "hidden-value" not in repr(paying)
    writing = {"mail_host": "smtp.example.com", "mail_from": "help@example.com", "mail_user": "help"}
    assert "hidden-value" not in repr(build(**writing, mail_password="hidden-value"))
    with pytest.raises(ValidationError) as caught:  # the two lines were mixed up
        build(razorpay_key_id="hidden-value", razorpay_key_secret="rzp_live_1")
    assert "hidden-value" not in str(caught.value)
    with pytest.raises(ValidationError) as caught:
        build(google_client_id="hidden-value", google_client_secret="1-a.apps.googleusercontent.com")
    assert "hidden-value" not in str(caught.value)
