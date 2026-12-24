# Security design

What protects the platform today, and what does not yet.

## Sign-in and sessions

| Control | Detail |
|---|---|
| Passwords | Argon2id, 12 to 128 characters, rehashed when parameters change |
| Sign-in errors | The same message and similar timing whether or not the account exists |
| Guessing | 5 tries per account and address in 15 minutes, 50 per account in 15 minutes, 30 per address in 5 minutes |
| Access token | 15 minutes, held in memory only. It names the user and session, not the role |
| Refresh token | Random, single use, `HttpOnly` and `SameSite=Strict` cookie; the database holds a SHA-256 digest |
| Token theft | A used refresh token presented again revokes its session. A 10-second window tolerates two tabs |
| CSRF | Refresh needs an `X-CSRF-Token` header derived from the refresh token. Other routes use the Bearer header |
| Extension | Uses a cookie of its own, see [authentication](../extension/authentication.md) and [extension security](extension-security.md) |
| Website | A cookie of its own too. Signing in there gives no session in the admin panel |
| New accounts | Anybody can make one while it is allowed, always as an ordinary user. 10 in an hour for each internet address |
| Forgotten password | An administrator sets a new one, which ends every session of the account. Written to the audit log, without the password |
| Ending a session | Checked in the database on every request, so logout, deactivation and role changes act at once |

## Authorization

Every route except health, version, the public data of the website, registering, login, refresh and logout requires a signed-in user. Administration
requires `ADMIN` or `SUPER_ADMIN`; only a super administrator manages administrators and roles. The last
active super administrator cannot be removed. The panel hides what a role cannot use, but only the backend
decides. Conversations, orders and plans are visible to their owner; administrators see orders and use, never conversations.
Downloads need a signed-in user, and only names that match the three packages are ever sent.

## Input and output

- Request bodies are limited to 256 KB (40 MB for signed-in users who send pictures: [image privacy](image-privacy.md)), unknown fields are rejected, and validation errors do not repeat values.
- All SQL uses bound parameters through SQLAlchemy.
- Responses carry `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and `no-store`. nginx adds a
  Content Security Policy to the panel.
- CORS allows only the configured origins.
- Custom provider addresses must be public `https`. They are resolved and checked before every call, and
  redirects are not followed.

## Secrets

Provider keys: [provider-credential-management.md](provider-credential-management.md). `.env` is ignored by Git,
and `npm run secrets:check` scans tracked files for keys. Nothing has a fallback secret.

## Logs and audit

Logs hold identifiers, outcomes and timings. A redaction step removes sensitive fields and strings shaped like
keys as a second line of defence. Message text is stored only in the owner's conversation.

The audit log covers sign-in and out, user and role changes, provider, key, model, routing, budget and settings
changes, and the kill switch. A trigger rejects updates and deletes.

## Money

Budgets, per-request limits and the kill switch are described in
[ai-orchestration.md](../architecture/ai-orchestration.md).

## Known limitations

- **No second factor and no email.** An address is not verified, so somebody can register with that of another person, and a forgotten password needs an
  administrator.
- **One person can make several accounts** and get the free limits again. Only the limit for each internet address slows that down.
- **Payments are confirmed by hand.** Nothing checks them.
- **The KEK is an environment variable.** Whoever controls the server process can decrypt provider keys.
- **Conversations are not encrypted by the application.** Use disk encryption and restrict database access.
- **The audit log resists the application, not the database owner**, who can disable the trigger.
- **DNS can change between the address check and the connection.** Block private ranges for outgoing traffic at the
  network in production.
- **Client addresses come from the direct connection** unless `FORWARDED_ALLOW_IPS` names the proxy (a Uvicorn
  setting). Otherwise everyone behind the proxy, including in the Docker setup, shares one address in the audit log
  and in the per-address limits.
- **Anyone may ask up to 20 questions a minute** within the budget. There is no abuse detection.
- **Text on a page can try to instruct the model.** Attached text is separated and marked, which reduces the risk but
  cannot exclude it. See [prompt templates](../text-intelligence/prompt-templates.md#text-from-pages-is-not-an-instruction).
- **Prompt text goes to the provider.** Its data policy applies, and free tiers may use text for training.
- No external penetration test has been made. The project's own check is the [security audit](security-audit.md).

## Before production

TLS in front, `ENVIRONMENT=production` (which enforces secure cookies, https origins and a KEK), secrets from a
secret manager, migrations as a separate job, database backups, and a spending limit at each provider.
