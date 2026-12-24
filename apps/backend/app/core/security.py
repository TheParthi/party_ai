"""Password hashing, access tokens, refresh tokens and CSRF tokens."""

import asyncio
import base64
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
RESET_MINUTES = 30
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


def _reset_proof(settings: Settings, claim: bytes, password_hash: str) -> bytes:
    key = settings.jwt_secret.get_secret_value().encode()
    return hmac.new(key, b"reset:" + claim + password_hash.encode(), hashlib.sha256).digest()


def create_reset_token(settings: Settings, user_id: uuid.UUID, password_hash: str) -> str:
    """For a link in an email. It belongs to the password it replaces, so it works once."""
    expires = int(datetime.now(UTC).timestamp()) + RESET_MINUTES * 60
    claim = user_id.bytes + expires.to_bytes(8)
    return base64.urlsafe_b64encode(claim + _reset_proof(settings, claim, password_hash)).decode().rstrip("=")


def _open_reset_token(token: str) -> tuple[bytes, bytes] | None:
    try:
        raw = base64.b64decode(token + "=" * (-len(token) % 4), altchars=b"-_", validate=True)
    except ValueError:
        return None
    return (raw[:24], raw[24:]) if len(raw) == 24 + hashlib.sha256().digest_size else None


def reset_token_owner(token: str) -> uuid.UUID | None:
    """Whose password the link is about. Anybody can write that. ``reset_token_is_good`` tells if it is so."""
    opened = _open_reset_token(token)
    return uuid.UUID(bytes=opened[0][:16]) if opened else None


def reset_token_is_good(settings: Settings, token: str, password_hash: str) -> bool:
    """Made here, for this account and this password, and not too long ago."""
    opened = _open_reset_token(token)
    if opened is None:
        return False
    claim, proof = opened
    in_time = int.from_bytes(claim[16:]) > datetime.now(UTC).timestamp()
    return hmac.compare_digest(_reset_proof(settings, claim, password_hash), proof) and in_time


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
