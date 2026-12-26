# Database schema

PostgreSQL 16. The schema is defined by SQLAlchemy models in `apps/backend/app/models` and created only
by Alembic migrations in `apps/backend/alembic/versions`. A test builds a fresh database from the
migrations and fails if it differs from the models.

## Entities

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  users ||--o{ user_sessions : opens
  user_sessions ||--o{ refresh_tokens : rotates
  users |o--o{ browser_sign_ins : "agrees to"
  providers ||--o{ provider_credentials : "sealed key history"
  providers ||--o{ ai_models : offers
  model_routes ||--o{ model_route_targets : "ordered by priority"
  ai_models ||--o{ model_route_targets : "chosen in"
  users ||--o{ usage_records : makes
  providers ||--o{ usage_records : serves
  ai_models ||--o{ usage_records : serves
  users ||--o{ budget_reservations : holds
  users ||--o{ budget_limits : "may have own"
  users ||--o{ audit_logs : acts
  users ||--o{ conversations : owns
  conversations ||--o{ conversation_messages : contains
  conversation_messages ||--o{ message_images : "kept on request"
  users ||--o{ message_images : owns
  conversations |o--o{ usage_records : "asked in"
  plans ||--o{ plan_orders : "ordered as"
  users ||--o{ plan_orders : places
  plan_orders |o--o| subscriptions : "confirmed as"
  users ||--o{ subscriptions : has
  users ||--o{ allowance_grants : "is given"
  users ||--o{ allowance_usage : uses
  ai_models ||--o| provider_quotas : "last limits of"
```

## Tables

| Table | Purpose and notable rules |
|---|---|
| `users` | Lower-case unique email (checked), Argon2id hash or none for people who use Google, unique `google_id`, status, theme, `preferences` (JSON). `DELETED` is the empty shell of an account that somebody deleted, without name and email address |
| `roles`, `user_roles` | `SUPER_ADMIN`, `ADMIN`, `USER`; seeded by the migration |
| `user_sessions` | One per sign-in; revoking it ends every token issued from it |
| `browser_sign_ins` | A program that waits for somebody to agree on the website, for 10 minutes. SHA-256 digest of its secret, the program, who agreed |
| `refresh_tokens` | SHA-256 digest only; `used_at` detects reuse |
| `providers` | Adapter type, optional base URL, enabled state, latest connection test |
| `provider_credentials` | Envelope-encrypted key. A partial unique index allows one active credential per provider. A check constraint requires sealed data while active and none afterwards |
| `ai_models` | Capabilities, limits, prices with their verification state, availability |
| `model_routes`, `model_route_targets` | One route per task type; target priority 1 is the primary model |
| `usage_records` | One row per AI request, with tokens, cost, budget charge, every provider attempt, the `category` (action), the `prompt_template` version, and for code the `language` and `code_check` |
| `budget_limits` | `GLOBAL`, `USER_DEFAULT` or `USER` scope, daily or monthly |
| `budget_reservations` | Money held while a request runs |
| `conversations`, `conversation_messages` | Owned by one user. Messages are numbered within the conversation. Questions keep their `task_type` and `details` (action, options, attached text), answers their `code_checks`. `summary` holds notes about messages up to `summary_through`. Deleting a conversation deletes its messages and keeps the usage records |
| `message_images` | Pictures of users who chose to keep them, with `expires_at`. Deleted with their message |
| `plans` | Name, price, days and limits for one product. A partial unique index allows one free plan for each product. Null means no limit |
| `plan_orders` | What was ordered, with a copy of price and limits, so that later changes of the plan do not touch it. One waiting order for each person and plan. `razorpay_order_id` and `razorpay_payment_id` are unique, so one payment pays one order |
| `subscriptions` | A paid or given plan from one moment to another, again with a copy of the limits |
| `allowance_grants` | Extras, or no limits, given to one person, with an optional end |
| `allowance_usage` | One counter for each person, product, kind and period |
| `provider_quotas` | The limits a provider named in its last answer |
| `feature_flags` | `ai_requests` is the kill switch |
| `system_settings` | Changed settings only; defaults live in code |
| `audit_logs` | Append-only, enforced by a trigger. It lets one change through: taking out the email address and network addresses of a person who left |
| `rate_limit_counters` | Fixed-window counters shared by all processes |

## Conventions

- Externally visible identifiers are UUIDs.
- Timestamps are `timestamptz` in UTC. Every business table has `created_at`; mutable ones have `updated_at`.
- Enumerations are `varchar` with a check constraint, so a new value is a small migration.
- Money is `numeric(18,6)`, never floating point.
- Users, providers and models with history cannot be deleted (`RESTRICT`), only disabled, so usage and
  audit records keep their references.
- User-owned rows carry `user_id`. That column is where organisation scoping would be added.

## Migrations

| Revision | Contents |
|---|---|
| `0001` | Identity, providers, models, routing, usage, budgets, flags, settings, audit log and its trigger; seeds the roles, the kill switch, one route per task type and the ₹500 monthly budget |
| `0002` | Conversations and messages; `usage_records.conversation_id` |
| `0003` | Preferences, message details, notes on long conversations, category and template of usage records |
| `0004` | Kept pictures |
| `0005` | `language` and `code_check` of usage records, `code_checks` of messages |
| `0006` | Plans, orders, subscriptions, extras and counters; limits and credit of provider keys; the product of usage records and the program of sessions. Adds a free plan for each product and drafts for paid ones |
| `0007` | Payments with Razorpay: three columns of `plan_orders` |
| `0008` | The status `DELETED` of users, and the one change that the trigger of the audit log allows |
| `0009` | Signing in with Google and through the website: `users.google_id`, accounts without a password, `browser_sign_ins` |

## Working with migrations

```sh
npm run db:migrate
node infrastructure/scripts/py.mjs -m alembic revision --autogenerate --rev-id 0010 -m "short name"
```

Review generated migrations before committing them: autogenerate does not see triggers or seed data.
