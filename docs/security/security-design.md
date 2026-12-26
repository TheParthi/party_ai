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
| Google | OpenID Connect with a code, PKCE, `state` and `nonce`. The answer comes from Google straight to the server, which checks issuer, audience, time and `nonce`. Accounts are found by Google's number for the person, not by the email address. An existing account is joined only when Google runs the mailbox itself (Gmail, Workspace); its old password and sessions end then, because somebody else could have registered the address. The secret never leaves the server |
| Programs through the website | The program holds a secret, the page only a number, and both show the same code. The session goes to whoever has the secret, once, within 10 minutes, and only after the person pressed **Yes, sign in** on the website |
| Forgotten password | A link by email, signed with the server's secret and tied to the present password: it works once and for 30 minutes, and never after another change. It is behind the `#` of the address, so no server logs it, and the page takes it out of the address. The answer is the same for unknown addresses, and the email is sent after it. In an hour 3 links for each email address and 10 for each internet address. Without a mail server an administrator sets a new password. Both end every session and are in the audit log |
| Deleting an account | Needs the password, 5 tries in 15 minutes. Without a password: a sign-in that is less than 15 minutes old. Not possible for administrators |
| Ending a session | Checked in the database on every request, so logout, deactivation and role changes act at once |

## Authorization

Every route except health, version, the public data of the website, registering, login, refresh, logout and the two for a forgotten password requires a signed-in user. Administration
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

## Paying

- The price comes from the order in the database. The browser cannot send one.
- A payment counts when its signature is right (HMAC-SHA256, checked with the order number from the database) **and** Razorpay confirms to the server that the money has arrived. A forged report is
  refused with 400 and changes nothing.
- One payment starts one plan, whatever arrives twice or at the same time: the order is locked, and the numbers of order and payment are unique in the database.
- The secret of Razorpay stays on the server. The browser gets only the public key number.
- The content security policy of the website allows the script of `checkout.razorpay.com`, a frame of `api.razorpay.com` and connections to `lumberjack.razorpay.com`, and nothing else from others.
- In production the server refuses to start with test keys.

## Logs and audit

Logs hold identifiers, outcomes and timings. A redaction step removes sensitive fields and strings shaped like
keys as a second line of defence. Message text is stored only in the owner's conversation.

The audit log covers sign-in and out, user and role changes, provider, key, model, routing, budget and settings
changes, orders and payments, new passwords, deleted accounts, and the kill switch. A trigger rejects deletes, and every update but one: when somebody deletes their account, their email address and network
addresses are taken out. What happened and when stays.

## Money

Budgets, per-request limits and the kill switch are described in
[ai-orchestration.md](../architecture/ai-orchestration.md).

## Known limitations

- **No second factor.** Whoever reads somebody's email can get into their account.
- **Email addresses are not verified** when an account is made with a password, so somebody can register with that of another person. The owner of the address can take the account over with the link for a forgotten password, or with Google.
- **One person can make several accounts** and get the free limits again. Only the limit for each internet address slows that down.
- **Refunds are made by hand** in the dashboard of Razorpay, and somebody has to end the plan. Payments made outside of Razorpay are confirmed by hand, and nothing checks them.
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
