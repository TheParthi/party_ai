# System architecture

Party is a modular monolith: one FastAPI backend, one PostgreSQL database and browser
clients that only talk to the backend. The clients are the admin panel, the
[Chrome extension](../extension/extension-architecture.md) and the [Windows application](../desktop/architecture.md). The local companion service is a reserved folder with no code.

## Applications and boundaries

```mermaid
flowchart LR
  subgraph Clients
    admin[Admin panel<br/>React, Vite]
    ext[Chrome extension<br/>side panel]
    desk[Windows application<br/>Tauri]
    companion[Local companion<br/>reserved]
  end
  subgraph Backend[Backend, FastAPI]
    api[API v1<br/>auth, RBAC, validation]
    services[Services<br/>users, providers, budgets, audit]
    ai[AI orchestration]
  end
  db[(PostgreSQL)]
  providers[Provider APIs<br/>Gemini, OpenAI, Claude, Grok, Groq, OpenRouter, compatible servers]
  admin -->|/api/v1| api
  ext -->|/api/v1| api
  desk -->|/api/v1| api
  companion -.-> api
  api --> services
  api --> ai
  ai --> services
  services --> db
  ai --> db
  ai -->|HTTPS| providers
```

| Boundary | Rule |
|---|---|
| Browser and backend | The browser never receives a provider key. It sees a masked hint only. |
| API and services | Route functions authenticate, validate and delegate. They hold no business logic. |
| Orchestration and providers | Provider-specific request and error formats exist only in `app/ai/adapters`. |
| Backend and database | All access goes through SQLAlchemy. Every schema change is an Alembic migration. |

## Backend modules

| Path | Responsibility |
|---|---|
| `app/core` | Configuration, logging, errors, middleware, tokens, password hashing, encryption |
| `app/db` | Engine, sessions, declarative base |
| `app/models` | SQLAlchemy tables |
| `app/schemas` | Request and response contracts |
| `app/services` | Business operations on stored data |
| `app/api` | HTTP routes and dependencies |
| `app/ai` | Orchestrator and its parts: see [ai-orchestration.md](ai-orchestration.md) |
| `app/cli.py` | Operator commands |

## Authentication flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant D as PostgreSQL
  B->>A: POST /auth/login (email, password)
  A->>D: rate limit, verify Argon2id hash, create session and refresh token
  A-->>B: access token in the body, refresh token in an HttpOnly cookie
  B->>A: request with Bearer access token
  A->>D: load session, user and roles
  A-->>B: response
  B->>A: POST /auth/refresh (cookie and X-CSRF-Token)
  A->>D: mark the old token used, store its successor
  A-->>B: new access token and cookie
  Note over A,D: A used token presented again revokes the whole session
```

Roles are read from the database on every request and are not in the token, so a role change, a
deactivation or a logout takes effect at once.

## Provider integration

```mermaid
flowchart TB
  orchestrator[Orchestrator] --> registry[Adapter registry]
  registry --> gemini[Gemini]
  registry --> openai[OpenAI]
  registry --> anthropic[Claude]
  registry --> grok[Grok]
  registry --> groq[Groq]
  registry --> openrouter[OpenRouter]
  registry --> compatible["Any server with<br/>the API of OpenAI"]
  gemini & openai & anthropic & grok & groq & openrouter & compatible --> contract["Common contract:<br/>verify, list models, generate, stream,<br/>usage, normalized errors"]
```

Adding a provider means writing one adapter class and registering it. The orchestrator, the routes and
the admin panel read adapter metadata and need no change.

## Secrets

Provider keys are sealed with envelope encryption: a random data key encrypts the credential and a
key-encryption key from the environment encrypts the data key. Details are in
[provider-credential-management.md](../security/provider-credential-management.md).

## Usage and budgets

Every AI request reserves its worst-case cost in the database before the provider is called and settles
that reservation afterwards. Reservation and settlement share one PostgreSQL advisory lock, so
simultaneous requests cannot jointly pass a limit. Details are in
[ai-orchestration.md](ai-orchestration.md).

## Errors

All failures return the same body. `request_id` matches the `X-Request-ID` header and the logs.

```json
{"error": {"code": "not_found", "message": "…", "details": null, "request_id": "…"}}
```

- Expected failures are `AppError` subclasses with a message written for the caller.
- Validation errors list the field and the reason, never the rejected value.
- Provider errors are normalized to a category. The provider's own text is not shown or logged, because
  some providers echo part of the key in it.
- Anything unexpected is logged with a stack trace and returned as a generic 500.

## Logging

One JSON object per event on standard output (a readable format is available for development). Every
record passes a redaction step that removes sensitive fields and strings shaped like keys or tokens.
Message content, passwords and tokens are never passed to the logger.

## Local development

```mermaid
flowchart LR
  browser[Browser :5180] --> vite[Vite dev server]
  vite -->|proxy /api| uvicorn[Uvicorn :8200]
  uvicorn --> pg[(PostgreSQL in Docker :5544)]
```

The proxy keeps the panel and the API on one origin, as nginx does in the container setup.

## Future cloud deployment

This is a target, not something that exists today.

```mermaid
flowchart LR
  user[Browser] --> lb[TLS load balancer]
  lb --> web[Static admin panel]
  lb --> be[Backend containers]
  be --> rds[(Managed PostgreSQL)]
  be --> kms[KMS key provider]
  be --> llm[Provider APIs]
  be --> logs[Log service]
```

The backend holds no state in memory that matters across requests: sessions, rate limits, budget
reservations and the kill switch are in PostgreSQL, so several replicas can run together. Before a cloud
deployment, run migrations as a separate job and add a KMS implementation of `KeyProvider`.

## Deviations and decisions

| Decision | Reason |
|---|---|
| No Redis | Rate limits and budget reservations need durability and low volume; PostgreSQL covers both. |
| React Router in library mode | The panel is a private single-page app with no need for server rendering. |
| Types generated from OpenAPI | The panel and the backend cannot drift apart unnoticed (`npm run types:check`). |
| PostgreSQL on port 5544 | Avoids clashing with another local PostgreSQL. |
