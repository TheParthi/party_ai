"""Password hashing, access tokens, refresh tokens and CSRF tokens."""

import asyncio
import hashlib
import hmac
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.config import Settings
from app.core.errors import UnauthenticatedError

_ISSUER = "quickassist"
_AUDIENCE = "quickassist-api"
_hasher = PasswordHasher()  # Argon2id with the library's recommended cost
_DUMMY_HASH = _hasher.hash(secrets.token_hex(16))


async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_hasher.hash, password)


async def verify_password(password_hash: str | None, password: str) -> bool:
    """Without a hash (unknown e-mail) the same work is done, so timing does not reveal accounts."""

    def verify() -> bool:
        try:
            _hasher.verify(password_hash or _DUMMY_HASH, password)
        except (VerificationError, InvalidHashError):
            return False
        return password_hash is not None

    return await asyncio.to_thread(verify)


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


@dataclass(frozen=True)
class AccessClaims:
    user_id: uuid.UUID
    session_id: uuid.UUID


def create_access_token(settings: Settings, claims: AccessClaims) -> str:
    now = datetime.now(UTC)
    payload = {
        "iss": _ISSUER,
        "aud": _AUDIENCE,
        "sub": str(claims.user_id),
        "sid": str(claims.session_id),
        "jti": uuid.uuid4().hex,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret.get_secret_value(), algorithm="HS256")


def read_access_token(settings: Settings, token: str) -> AccessClaims:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=["HS256"],
            audience=_AUDIENCE,
            issuer=_ISSUER,
            # When it was issued decides nothing, and a clock that was set back would refuse a new token.
            options={"require": ["exp", "iat", "sub", "sid"], "verify_iat": False},
        )
        return AccessClaims(uuid.UUID(payload["sub"]), uuid.UUID(payload["sid"]))
    except jwt.ExpiredSignatureError:
        raise UnauthenticatedError("Your session has expired.", code="token_expired") from None
    except (jwt.PyJWTError, ValueError, AttributeError):
        raise UnauthenticatedError("The access token is not valid.", code="invalid_token") from None


def new_refresh_token() -> str:
    return secrets.token_urlsafe(32)


def hash_refresh_token(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def csrf_token_for(settings: Settings, refresh_token: str) -> str:
    """Bound to one refresh token, so a value planted from another session never matches."""
    key = settings.jwt_secret.get_secret_value().encode()
    return hmac.new(key, b"csrf:" + refresh_token.encode(), hashlib.sha256).hexdigest()


def csrf_token_matches(settings: Settings, refresh_token: str, supplied: str | None) -> bool:
    expected = csrf_token_for(settings, refresh_token)
    return supplied is not None and hmac.compare_digest(expected.encode(), supplied.encode())
