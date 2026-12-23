# Troubleshooting

Every error response has a `request_id`. Search the backend log for it to find the cause.

## Starting up

| Symptom | Cause and fix |
|---|---|
| `Some values are not valid: DATABASE_URL: Field required` | There is no `.env`. Run `npm run setup:env` |
| Connection refused on port 5544 | PostgreSQL is not running. Start Docker Desktop, then `npm run db:up` |
| `password authentication failed` | `.env` was recreated after the database. Restore the old password; or, if the data is disposable, run `docker compose down -v`, which **deletes the database** |
| `relation "users" does not exist` | Run `npm run db:migrate` |
| Port already in use | Change `BACKEND_PORT`, `ADMIN_PORT` or `POSTGRES_PORT` in `.env`. For another PostgreSQL port, change `DATABASE_URL` too |
| Every database call takes two seconds on Windows | Use `127.0.0.1`, not `localhost`, in `DATABASE_URL` |

## Signing in

| Symptom | Cause and fix |
|---|---|
| No account yet | `npm run admin:create -- --email you@example.com --name "Your Name"` |
| Too many sign-in attempts | Wait up to 15 minutes |
| Signed out after every reload | The browser did not keep the refresh cookie. Open the panel at `http://localhost:5180`, and keep `COOKIE_SECURE=false` on plain http |

## Providers

| Symptom | Cause and fix |
|---|---|
| The key was not accepted (`INVALID_CREDENTIAL`) | Copy the key again. Check that it belongs to this provider and has not been revoked |
| `QUOTA_EXHAUSTED` | The provider account has no credit or quota. Fix it at the provider |
| Cannot use a local model server | Set `PROVIDER_ALLOW_PRIVATE_URLS=true` and restart. Development only |
| Credential encryption is not configured | Set `CREDENTIAL_ENCRYPTION_KEYS`; `npm run setup:env` creates it with a new `.env` |
| The stored credential cannot be decrypted | The encryption key changed. Put the old one back, or add the API key again |
| A model cannot be enabled | Validate it. The provider must confirm that the model exists for this key |

## Asking questions

| Code | Cause and fix |
|---|---|
| `ai_disabled` | An administrator turned AI off. Turn it on under System Configuration |
| `no_model_available` | Model Routing shows why each model is skipped |
| `budget_exhausted` | Raise the budget under Usage & Billing, or wait for the next period |
| `request_cost_limit` | The worst case of one request is above the limit. Lower the maximum answer length or raise the limit |
| `price_unknown` | Enter the model's price (and the USD rate for USD prices), or allow unpriced models |
| `ai_needs_attention` | The provider refused the key or the model, or its quota is used up. The usage record shows which. A model can be in the provider's list and still be closed to your account: choose another one |
| `ai_busy`, `ai_unavailable`, `ai_timeout` | The usage record lists every attempt with its category |

## Tests

| Symptom | Cause and fix |
|---|---|
| Backend tests cannot connect | They need the PostgreSQL container: `npm run db:up` |
| `types:check` fails | The API changed. Run `npm run types:generate` and review the difference |
| Newly written rows look older than earlier ones | On some Windows computers Docker Desktop sets its clock back by up to a second. Restart Docker Desktop. A test must not take the latest time for the latest row |
