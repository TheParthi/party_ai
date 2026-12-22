# Provider credential management

How a provider API key is stored, used, replaced and removed. The code is in `app/core/crypto.py` and
`app/services/providers.py`.

## Rules

- A key travels from the browser to the backend once, in a request body, and never back. The API returns a
  hint with the last four characters, or none for keys shorter than 16 characters.
- A key is decrypted in memory for a provider call and is not cached.
- Keys never appear in logs, audit entries, error messages or browser storage.
- One key is active per provider. A unique index enforces it.

## Encryption

Envelope encryption with AES-256-GCM from the `cryptography` package:

1. A new random 256-bit data key encrypts the API key.
2. The key-encryption key (KEK) from `CREDENTIAL_ENCRYPTION_KEYS` encrypts the data key.
3. Both steps authenticate the encryption version, provider id and credential id. A sealed value copied to
   another row cannot be opened.

The database holds ciphertext, nonces, the wrapped data key and the KEK's id. It never holds the KEK.
There is no default KEK: without one, storing a key fails, and in production the server does not start.

## Lifecycle

| Action | Effect |
|---|---|
| Add | Stored encrypted. The provider stays off until a connection test succeeds |
| Test | One authenticated request that uses no tokens (listing models). Records time, latency and error category |
| Replace | The old key is erased at once; the provider is off until the new key passes a test |
| Rotate | The new key is tested first. It takes over only if it works, without downtime |
| Revoke | The stored key is erased and the provider is turned off |

Erased means the ciphertext and the wrapped data key are set to null. The row remains as history with its
hint and dates. **Revoking here does not revoke the key at the provider.** Do that in the provider's console,
and note that old database backups still contain the encrypted key.

A provider's address cannot be changed while it has a key. Otherwise anyone able to edit the address could
have the stored key sent to a server of their own.

## Local development

`npm run setup:env` writes a random KEK to `.env`, which Git ignores. If that KEK is lost, stored keys cannot
be recovered: add them again.

## Rotating the KEK

1. Put a new entry **first**: `CREDENTIAL_ENCRYPTION_KEYS=k2:<new base64>,k1:<old base64>`. Generate one with
   `openssl rand -base64 32`.
2. Restart the backend. New keys use `k2`; existing ones still open with `k1`.
3. Run `node infrastructure/scripts/py.mjs -m app.cli rewrap-credentials`. Only data keys are re-encrypted.
4. Remove `k1` and restart. Keep `k1` as long as you keep backups that need it.

## Using a cloud KMS later

`KeyProvider` in `app/core/crypto.py` has two methods, `wrap` and `unwrap`. A KMS version calls the service's
encrypt and decrypt operations and passes the context as encryption context. Stored rows already record the
key id, so old and new keys can coexist during a migration. This is a design seam; no KMS integration exists
today. `wrap` and `unwrap` are synchronous, so a networked version also needs to run them off the event loop.

## If a key may have leaked

1. Revoke it in the provider's console.
2. Create a new key there and use **Rotate** or **Replace** in the admin panel.
3. Check usage records and the provider's own usage page for requests you do not recognise.
4. If the KEK or the server's environment may have leaked, treat every stored key as leaked.
