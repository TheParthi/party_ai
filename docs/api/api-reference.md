# API reference

Base path `/api/v1`. The running backend serves the complete, always current schema at
[/api/v1/docs](http://localhost:8200/api/v1/docs) and `/api/v1/openapi.json`. This page lists the endpoints
and the rules that a schema cannot express.

## Conventions

- **Authentication:** `Authorization: Bearer <access token>`.
- **Access:** *Public*, *User* (anyone signed in), *Admin* (`ADMIN` or `SUPER_ADMIN`), *Super* (`SUPER_ADMIN`).
- **Money and prices** are decimal strings in JSON, for example `"0.250000"`. **Times** are UTC.
- **Lists** marked *paged* take `limit` and `offset` and return `items` and `total`.
- **Unknown fields** are rejected with 422.

### Errors

```json
{"error": {"code": "not_configured", "message": "Add an API key before enabling this provider.", "details": null, "request_id": "…"}}
```

| Status | Meaning |
|---|---|
| 400 | Something about the request is wrong; `code` says what |
| 401 | Not signed in, or the session has ended |
| 402 | `budget_exhausted` or `request_cost_limit` |
| 403 | The role is not allowed to do this |
| 404 | Not found, or it belongs to someone else |
| 409 | Conflicts with the current state |
| 422 | Not valid. `details` lists fields and reasons |
| 429 | Too many requests. See `Retry-After` |
| 502, 503, 504 | An AI provider failed, is busy or timed out; or AI is turned off (`ai_disabled`) |

## Authentication

| Endpoint | Access | Notes |
|---|---|---|
| `POST /auth/login` | Public | Returns an access token and sets the `qa_refresh` and `qa_csrf` cookies |
| `POST /auth/refresh` | Cookie | Send the value of `qa_csrf` as `X-CSRF-Token`. 409 `refresh_in_progress`: another tab just did it, try again |
| `POST /auth/logout` | Cookie or token | Ends the session |
| `GET`, `PATCH /auth/me` | User | Own profile; change name, theme and `preferences` |
| `POST /auth/change-password` | User | `new_password`, and `current_password` if the account has one. Signs out the account's other sessions. 403 `sign_in_again`: an account without a password has to have signed in within 15 minutes |
| `GET /auth/google` | Public | `next`: a page of the website. Leads to Google, or to `/signin?problem=google_off` when Google is not set up |
| `GET /auth/google/callback` | Google | Checks Google's answer, begins a session of the website and leads to `next`, or to `/signin?problem=…` |
| `POST /auth/browser` | Extension, Windows app | Begins a sign-in through the website. 201 with `secret`, `url`, `code` and `expires_in` |
| `POST /auth/browser/finish` | Whoever has the `secret` | The session, once. 409 `not_confirmed`: not agreed yet, 410 `sign_in_over` |
| `GET`, `DELETE /auth/browser/{id}`, `POST /auth/browser/{id}/agree` | `GET` public. Agreeing and refusing need a session, agreeing one of the website | Which program asks, and the answer |
| `POST /auth/forgot-password` | Public | `email`. Always 204, whether or not there is an account; the email with the link follows. 409 `no_mail`: the server has no mail server |
| `POST /auth/reset-password` | Public | `token` from the link and `new_password`. Signs the account out everywhere. 400 `link_not_valid`: used, too old, or made up |
| `POST /auth/delete-account` | User | `password`, if the account has one. Deletes the own account for good. 400 `wrong_password`, 403 `administrator_account`, `sign_in_again` |

With `X-QA-Client: extension` or `desktop`, login, refresh and logout use the cookie `qa_ext_refresh` or `qa_desktop_refresh`, and the CSRF token comes in the
body as `csrf_token`. See [the extension's sign-in](../extension/authentication.md).
With `X-QA-Client: website` the cookies are `qa_site_refresh` and `qa_site_csrf`, so that the website and the admin panel do not share a session.

## Answers and conversations

| Endpoint | Access | Notes |
|---|---|---|
| `POST /answer/text` | User | Complete answer, or events with `"stream": true`. `action` and `source` are described in [text processing](../text-intelligence/text-processing.md#api) |
| `POST /answer/text/stream` | User | Always events |
| `POST /answer/auto` | User | Finds out what kind of question it is and answers it in that form: [question kinds](../quick-actions/question-kinds.md#api) |
| `POST /answer/image` | User | A question about up to 4 pictures, or no question at all: [image processing](../image-intelligence/image-processing.md#api). Up to 40 MB |
| `POST /answer/code`, `/answer/code/debug`, `/answer/code/review`, `/answer/code/test-cases` | User | Problems and code: [coding](../coding-intelligence/coding-engine.md#api) |
| `GET /speech/stream` | User | WebSocket: sound in, texts and questions out. [Messages](../meetings/speech-engine.md#protocol) |
| `POST /answer/meeting` | User | Suggests an answer to a question from a meeting. Uses what was said before and the user's note. Stores no conversation |
| `POST /assistant/resume` | User | `data`: a PDF, .docx or text in Base64, up to 5 MB. One AI request finds `field` and writes everything the résumé says into `background` (up to 12,000 characters); both go into the user's `preferences`, and a new résumé replaces them. The file is not stored |
| `POST /conversations/{id}/regenerate` | User | Answers the last question again, as events. The old answer stays if this fails. `kind`, `language` and `response_style` change how it is answered. A question about pictures needs them again in `images` unless they are kept |
| `GET`, `DELETE /images/{id}` | User | A picture the user has chosen to keep |
| `DELETE /images` | User | Deletes all of one's own kept pictures |
| `GET /assistant/config` | User | Which kinds of question work now, whether the server can listen, and the limits. Names no provider or model |
| `GET /assistant/models` | User | The models behind each kind of question, in the order they are tried, and whether they work now. No keys or addresses |
| `GET /assistant/usage` | User | Own use and cost in this period, and the limits that apply |
| `GET`, `POST /conversations` | User | Own conversations, *paged*, with `search` in titles and messages; start an empty one |
| `GET /conversations/{id}` | User | With messages, *paged*, oldest first |
| `PATCH /conversations/{id}` | User | Rename |
| `DELETE /conversations/{id}` | User | Usage records stay, without the link |
| `DELETE /conversations` | User | Deletes all of one's own conversations |

```sh
curl http://localhost:8200/api/v1/answer/text \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"message": "Explain Java dependency injection with an example."}'
```

```json
{
  "request_id": "…", "conversation_id": "…", "message_id": "…",
  "provider": "Google Gemini", "model": "…", "used_fallback": false, "finish_reason": "stop",
  "tokens": {"input": 41, "output": 212, "total": 253, "source": "PROVIDER"},
  "cost": {"amount": "0.012300", "currency": "INR", "status": "CALCULATED"},
  "latency_ms": 1830, "source_shortened": false, "code_checks": [],
  "answer": "…"
}
```

`code_checks` is filled for coding answers. Send `conversation_id` with the next message to continue. `cost.amount` is `null` when it cannot be worked out.

Events of a streamed answer:

```
event: start
data: {"request_id": "…", "conversation_id": "…", "provider": "…", "model": "…", "used_fallback": false}

event: delta
data: {"text": "Dependency "}

event: done
data: {"finish_reason": "stop", "tokens": {…}, "cost": {…}, …}
```

An `error` event (`code`, `message`, `request_id`, `retryable`) replaces `done` when the answer breaks off.
Failures before the first text are ordinary HTTP errors.

## Providers and keys

| Endpoint | Access | Notes |
|---|---|---|
| `GET /provider-types` | Admin | Integrations this backend has |
| `GET`, `POST /providers` | Admin | |
| `GET`, `PATCH /providers/{id}` | Admin | Detail includes earlier keys. The address cannot change while a key is stored |
| `POST /providers/{id}/test` | Admin | A failed test is still a 200: read `ok` |
| `POST /providers/{id}/enable`, `/disable` | Admin | Enabling needs a key and a successful test |
| `GET /providers/{id}/available-models` | Admin | Asked from the provider now |
| `POST /providers/{id}/credentials` | Admin | Add the first key |
| `PATCH /providers/{id}/credentials` | Admin | Replace at once; the provider is off until tested |
| `POST /providers/{id}/credentials/rotate` | Admin | Switch only if the new key works |
| `DELETE /providers/{id}/credentials` | Admin | Erase the key and turn the provider off |

No response ever contains a key. `masked_hint` has its last four characters.

## Models and routing

| Endpoint | Access | Notes |
|---|---|---|
| `GET`, `POST /models` | Admin | New models are off |
| `PATCH /models/{id}` | Admin | Enabling needs a model the provider has confirmed. `null` clears a limit or price |
| `POST /models/{id}/validate` | Admin | Asks the provider whether it exists. Uses no tokens |
| `GET /routing` | Admin | `problem` says why a model is skipped at the moment |
| `PUT /routing/{task_type}` | Admin | `model_ids` in priority order, up to five |

## Usage, budgets and control

| Endpoint | Access | Notes |
|---|---|---|
| `GET /overview` | Admin | Figures for the overview page |
| `GET /usage` | Admin | *Paged*. Filters: `since`, `until`, `user_id`, `provider_id`, `model_id`, `status`, `task_type`, `category` |
| `GET /usage/summary` | Admin | Totals by kind of request, provider, model, user and day; same filters |
| `GET`, `PUT /budgets` | Admin | `PUT` replaces the whole set |
| `GET`, `PATCH /settings` | Admin | Limits, timeouts, retries, context, pictures, code, safety margin, exchange rate |
| `POST /system/ai/disable`, `/enable` | Admin | The kill switch |
| `GET /system/status` | Admin | Database, encryption and AI state |
| `GET /audit-logs` | Admin | *Paged* |

## Users

| Endpoint | Access | Notes |
|---|---|---|
| `GET`, `POST /users` | Admin | *Paged*. Without `preferences`: what users told Party is only for them. Only Super may create administrators |
| `GET /users/{id}` | Admin | |
| `POST /users/{id}/activate`, `/deactivate`, `/revoke-sessions` | Admin | Deactivating ends all sessions |
| `PUT /users/{id}/role` | Super | |
| `PUT /users/{id}/password` | Admin | For a forgotten password. Signs the person out everywhere |
| `GET /users/{id}/access` | Admin | Plans, extras and use of one person |
| `POST /users/{id}/grants`, `DELETE /users/{id}/grants/{grant_id}` | Admin | Extra answers and minutes, or no limits; with an end, or for good |
| `POST /users/{id}/subscriptions`, `POST /users/{id}/subscriptions/{subscription_id}/end` | Admin | Start a plan without an order, and end one |

## Plans, orders and downloads

[Plans, limits and orders](../plans/plans-and-limits.md) explains the rules.

| Endpoint | Access | Notes |
|---|---|---|
| `GET /public/site` | Public | Published plans, prices, what can be downloaded, who runs Party and how to reach them, and whether people pay on the website (`online_payment`: `OFF`, `TEST` or `LIVE`) and get links for a forgotten password (`password_links`) or sign in with Google (`google_sign_in`) |
| `POST /auth/register` | Public | Makes an ordinary account and signs in. 403 `signup_closed` when an administrator turned it off |
| `GET /account` | User | Own plans, use and orders |
| `GET /account/allowance` | User | The limits of the Windows application for a session that began with `X-QA-Client: desktop`, and those of the extension for every other session. The header counts when the session begins, not on this request; only a session from before 0.16 that has no program yet takes it from its next `POST /auth/refresh` |
| `POST /account/orders`, `DELETE /account/orders/{id}` | User | Order a plan, and withdraw the order while it waits |
| `POST /account/orders/{id}/payment` | User | Makes the order at Razorpay, or takes up the one that waits. Returns `key_id`, `order_id`, `amount` in paise and `currency` for its window. 400 `amount_too_small` below one rupee, 409 `no_online_payment` |
| `POST /account/orders/{id}/payment/verify` | User | The three values that the window hands over. 400 `payment_incomplete` or `payment_not_valid` when the signature is wrong. The order is `PAID` as soon as Razorpay has the money |
| `POST /account/orders/{id}/payment/check` | User | Asks Razorpay about an order whose window was closed |
| `GET /downloads/{platform}` | User | `WINDOWS`, `CHROME` or `EDGE` |
| `GET`, `POST /plans`; `PUT`, `DELETE /plans/{id}` | Admin | A plan that somebody bought cannot be deleted |
| `GET /orders` | Admin | *Paged*. Filter: `status` |
| `POST /orders/{id}/confirm`, `/decline` | Admin | `reference` is the number of the payment |
| `GET /payments/status` | Admin | Whether Razorpay takes the keys, and whether they are for tests |
| `GET /mail/status` | Admin | Whether the mail server takes the password. Sends nothing |
| `GET /customers` | Admin | *Paged*. People with their use of both products. Filter: `search` |
| `GET /tracking/keys` | Admin | Calls, tokens, cost, limits and forecast of every active key: [key tracking](../plans/key-tracking.md) |
| `PUT /tracking/keys/{provider_id}/credit` | Admin | What was topped up, for the forecast |

An answer that the plan no longer covers is refused with 402 `allowance_used`. When Razorpay fails or refuses the server's keys, the answer is 500 `payment_unavailable`; the reason is in the log.

## Public status

`GET /health` (process only) and `GET /api/v1/health` (includes the database), `GET /api/v1/system/version`.
