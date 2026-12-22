"""Envelope encryption for provider credentials.

A fresh random data key encrypts each credential with AES-256-GCM. A key-encryption key, which lives
outside the database, encrypts the data key. Both steps authenticate the credential's identity, so a
sealed value copied to another row cannot be opened.
"""

import os
import uuid
from dataclasses import dataclass
from typing import Protocol

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import Settings, parse_encryption_keys
from app.core.errors import ServiceUnavailableError

ENCRYPTION_VERSION = 1
_NONCE_BYTES = 12


class EncryptionUnavailableError(ServiceUnavailableError):
    code = "encryption_unavailable"


@dataclass(frozen=True)
class WrappedKey:
    key_id: str
    nonce: bytes
    data: bytes


class KeyProvider(Protocol):
    """Wraps data keys. A cloud deployment can implement this with a KMS."""

    def wrap(self, data_key: bytes, context: bytes) -> WrappedKey: ...

    def unwrap(self, wrapped: WrappedKey, context: bytes) -> bytes: ...


class EnvironmentKeyProvider:
    """Uses the keys in ``CREDENTIAL_ENCRYPTION_KEYS``. The first one wraps; any of them unwraps."""

    def __init__(self, keys: list[tuple[str, bytes]]) -> None:
        self._keys = dict(keys)
        self._current = keys[0][0] if keys else None

    def wrap(self, data_key: bytes, context: bytes) -> WrappedKey:
        if self._current is None:
            raise EncryptionUnavailableError(
                "Credential encryption is not configured. Set CREDENTIAL_ENCRYPTION_KEYS on the server."
            )
        nonce = os.urandom(_NONCE_BYTES)
        data = AESGCM(self._keys[self._current]).encrypt(nonce, data_key, context)
        return WrappedKey(self._current, nonce, data)

    def unwrap(self, wrapped: WrappedKey, context: bytes) -> bytes:
        key = self._keys.get(wrapped.key_id)
        if key is None:
            raise EncryptionUnavailableError(
                f"The encryption key '{wrapped.key_id}' is not configured on the server."
            )
        return AESGCM(key).decrypt(wrapped.nonce, wrapped.data, context)


@dataclass(frozen=True)
class SealedCredential:
    version: int
    nonce: bytes
    ciphertext: bytes
    wrapped_key: WrappedKey


class CredentialCipher:
    def __init__(self, keys: KeyProvider) -> None:
        self._keys = keys

    @classmethod
    def from_settings(cls, settings: Settings) -> "CredentialCipher":
        raw = settings.credential_encryption_keys.get_secret_value()
        return cls(EnvironmentKeyProvider(parse_encryption_keys(raw)))

    @staticmethod
    def _context(version: int, provider_id: uuid.UUID, credential_id: uuid.UUID) -> bytes:
        return f"quickassist:credential:v{version}:{provider_id}:{credential_id}".encode()

    def seal(self, secret: str, provider_id: uuid.UUID, credential_id: uuid.UUID) -> SealedCredential:
        context = self._context(ENCRYPTION_VERSION, provider_id, credential_id)
        data_key = AESGCM.generate_key(256)
        wrapped = self._keys.wrap(data_key, context)
        nonce = os.urandom(_NONCE_BYTES)
        ciphertext = AESGCM(data_key).encrypt(nonce, secret.encode(), context)
        return SealedCredential(ENCRYPTION_VERSION, nonce, ciphertext, wrapped)

    def open(self, sealed: SealedCredential, provider_id: uuid.UUID, credential_id: uuid.UUID) -> str:
        context = self._context(sealed.version, provider_id, credential_id)
        try:
            data_key = self._keys.unwrap(sealed.wrapped_key, context)
            return AESGCM(data_key).decrypt(sealed.nonce, sealed.ciphertext, context).decode()
        except InvalidTag:
            raise EncryptionUnavailableError(
                "The stored credential cannot be decrypted. Replace it to continue."
            ) from None

    def rewrap(
        self, sealed: SealedCredential, provider_id: uuid.UUID, credential_id: uuid.UUID
    ) -> WrappedKey:
        """Move the data key to the current key-encryption key. The credential itself is not decrypted."""
        context = self._context(sealed.version, provider_id, credential_id)
        try:
            return self._keys.wrap(self._keys.unwrap(sealed.wrapped_key, context), context)
        except InvalidTag:
            raise EncryptionUnavailableError("A stored credential cannot be decrypted.") from None


def mask_secret(secret: str) -> str:
    """Enough to tell two keys apart. Short secrets show nothing."""
    return f"••••{secret[-4:]}" if len(secret) >= 16 else "••••••••"
