import dataclasses
import uuid

import pytest

from app.core.crypto import CredentialCipher, EncryptionUnavailableError, EnvironmentKeyProvider, mask_secret
from tests.conftest import make_settings

PROVIDER, CREDENTIAL = uuid.uuid4(), uuid.uuid4()
OLD, NEW = ("old", b"1" * 32), ("new", b"2" * 32)
SECRET = "sk-test-0123456789abcdef"


def cipher(*keys: tuple[str, bytes]) -> CredentialCipher:
    return CredentialCipher(EnvironmentKeyProvider(list(keys)))


def test_round_trip_with_fresh_keys_and_nonces() -> None:
    first, second = (cipher(OLD).seal(SECRET, PROVIDER, CREDENTIAL) for _ in range(2))
    assert cipher(OLD).open(first, PROVIDER, CREDENTIAL) == SECRET
    assert SECRET.encode() not in first.ciphertext + first.wrapped_key.data
    assert first.ciphertext != second.ciphertext
    assert first.nonce != second.nonce and first.wrapped_key.nonce != second.wrapped_key.nonce


def test_sealed_value_is_bound_to_its_row() -> None:
    sealed = cipher(OLD).seal(SECRET, PROVIDER, CREDENTIAL)
    for provider, credential in ((uuid.uuid4(), CREDENTIAL), (PROVIDER, uuid.uuid4())):
        with pytest.raises(EncryptionUnavailableError, match="cannot be decrypted"):
            cipher(OLD).open(sealed, provider, credential)


def test_tampering_is_detected() -> None:
    sealed = cipher(OLD).seal(SECRET, PROVIDER, CREDENTIAL)
    changed = bytes([sealed.ciphertext[0] ^ 1]) + sealed.ciphertext[1:]
    with pytest.raises(EncryptionUnavailableError):
        cipher(OLD).open(dataclasses.replace(sealed, ciphertext=changed), PROVIDER, CREDENTIAL)


def test_without_a_key_nothing_is_stored() -> None:
    unconfigured = CredentialCipher.from_settings(
        make_settings("postgresql+asyncpg://unused/unused_test", credential_encryption_keys="")
    )
    with pytest.raises(EncryptionUnavailableError, match="not configured"):
        unconfigured.seal(SECRET, PROVIDER, CREDENTIAL)


def test_key_encryption_key_rotation() -> None:
    sealed = cipher(OLD).seal(SECRET, PROVIDER, CREDENTIAL)
    both = cipher(NEW, OLD)
    assert both.open(sealed, PROVIDER, CREDENTIAL) == SECRET
    moved = dataclasses.replace(sealed, wrapped_key=both.rewrap(sealed, PROVIDER, CREDENTIAL))
    assert moved.wrapped_key.key_id == "new"
    assert cipher(NEW).open(moved, PROVIDER, CREDENTIAL) == SECRET
    with pytest.raises(EncryptionUnavailableError, match="'old' is not configured"):
        cipher(NEW).open(sealed, PROVIDER, CREDENTIAL)


def test_wrong_key_with_the_same_id_is_refused() -> None:
    sealed = cipher(OLD).seal(SECRET, PROVIDER, CREDENTIAL)
    with pytest.raises(EncryptionUnavailableError):
        cipher(("old", b"3" * 32)).open(sealed, PROVIDER, CREDENTIAL)


def test_masking() -> None:
    assert mask_secret(SECRET) == "••••cdef"
    assert mask_secret("short-key") == "••••••••"
