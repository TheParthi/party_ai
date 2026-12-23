import logging
import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.errors import UnauthenticatedError
from app.core.logging import JsonFormatter, redact
from app.core.security import (
    AccessClaims,
    create_access_token,
    csrf_token_for,
    csrf_token_matches,
    hash_password,
    read_access_token,
    verify_password,
)
from tests.conftest import make_settings

SETTINGS = make_settings("postgresql+asyncpg://unused/unused_test")
CLAIMS = AccessClaims(uuid.uuid4(), uuid.uuid4())


async def test_passwords_are_hashed_with_argon2id() -> None:
    first, second = await hash_password("a long password"), await hash_password("a long password")
    assert first.startswith("$argon2id$") and first != second
    assert await verify_password(first, "a long password")
    assert not await verify_password(first, "another password")
    assert not await verify_password(None, "a long password")
    assert not await verify_password("not a hash", "a long password")


def test_access_token_round_trip() -> None:
    assert read_access_token(SETTINGS, create_access_token(SETTINGS, CLAIMS)) == CLAIMS


def test_access_token_carries_no_role_or_email() -> None:
    payload = jwt.decode(create_access_token(SETTINGS, CLAIMS), options={"verify_signature": False})
    assert set(payload) == {"iss", "aud", "sub", "sid", "jti", "iat", "exp"}


@pytest.mark.parametrize(
    ("key", "algorithm", "changes", "code"),
    [
        ("x" * 40, "HS256", {}, "invalid_token"),
        (None, "none", {}, "invalid_token"),
        ("real", "HS256", {"aud": "other"}, "invalid_token"),
        ("real", "HS256", {"sub": "not-a-uuid"}, "invalid_token"),
        ("real", "HS256", {"exp": datetime.now(UTC) - timedelta(seconds=1)}, "token_expired"),
    ],
)
def test_forged_and_expired_tokens_are_refused(
    key: str | None, algorithm: str, changes: dict[str, object], code: str
) -> None:
    payload = jwt.decode(create_access_token(SETTINGS, CLAIMS), options={"verify_signature": False})
    signing_key = SETTINGS.jwt_secret.get_secret_value() if key == "real" else key
    with pytest.raises(UnauthenticatedError) as caught:
        read_access_token(SETTINGS, jwt.encode(payload | changes, signing_key, algorithm=algorithm))
    assert caught.value.code == code


def test_a_clock_that_was_set_back_refuses_nobody() -> None:
    payload = jwt.decode(create_access_token(SETTINGS, CLAIMS), options={"verify_signature": False})
    ahead = payload | {"iat": datetime.now(UTC) + timedelta(seconds=3)}
    key = SETTINGS.jwt_secret.get_secret_value()
    assert read_access_token(SETTINGS, jwt.encode(ahead, key, algorithm="HS256")) == CLAIMS


def test_csrf_token_is_bound_to_its_refresh_token() -> None:
    token = csrf_token_for(SETTINGS, "refresh-a")
    assert csrf_token_matches(SETTINGS, "refresh-a", token)
    assert not csrf_token_matches(SETTINGS, "refresh-b", token)
    assert not csrf_token_matches(SETTINGS, "refresh-a", None)
    assert not csrf_token_matches(SETTINGS, "refresh-a", "é")


def test_logs_redact_secrets_by_name_and_by_shape() -> None:
    google_key = "AIza" + "B" * 35
    record = logging.LogRecord("t", logging.INFO, "", 0, "using %s", (google_key,), None)
    record.__dict__.update(
        {"password": "hunter2hunter2", "nested": {"api_key": "zzz"}, "note": "sk-" + "a" * 20, "tokens": 7}
    )
    line = JsonFormatter().format(record)
    for secret in (google_key, "hunter2", "zzz", "sk-aaa"):
        assert secret not in line
    assert '"tokens": 7' in line
    assert redact("GET /x?key=abc123&b=1") == "GET /x?key=[redacted]&b=1"
