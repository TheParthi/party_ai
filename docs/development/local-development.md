# Local development

## Commands

| Task | Command |
|---|---|
| Install everything | `npm run setup` |
| Create `.env` only | `npm run setup:env` |
| Start or stop PostgreSQL | `npm run db:up` / `npm run db:down` |
| Apply migrations | `npm run db:migrate` |
| Backend with reload | `npm run dev:backend` |
| Admin panel | `npm run dev:admin` |
| Extension, rebuilt after every change | `npm run dev:extension` |
| Windows application, with reload | `npm run dev:desktop` ([tools it needs](../desktop/packaging.md)) |
| All checks | `npm run check`, or `npm run check backend` / `admin` / `extension` / `desktop` |
| Browser tests of the extension | `npm run test:browser` |
| A customer's way through the website, in a browser | `npm run test:journey` |
| Tests of the Windows application | `npm run test:app` |
| Windows installer | `npm run build:desktop` |
| Regenerate shared API types | `npm run types:generate` |
| Everything in containers | `docker compose --profile full up -d --build` |

## Configuration

`.env` in the repository root configures Docker Compose and the backend. `npm run setup:env` creates it
and never overwrites an existing file. `.env.example` describes every value;
`.env.production.example` is the production template.

The backend validates its configuration at startup and refuses to run when a mandatory value is missing.
In production it also refuses insecure cookies, non-HTTPS origins, private provider URLs and a missing
encryption key.

## Tests

Backend tests use a real PostgreSQL database built from the migrations alone. They drop and recreate
databases whose names contain `_test`, and never touch the development database. `npm run check` gives
each test group its own database so that groups can run side by side.

### Tests against a real provider

The ordinary suite never contacts a provider. `tests/live` runs the complete flow against real ones, from
adding the key to budget reconciliation. It runs only for providers whose variables are set, and spends a
small amount of real money. Set them for one command; do not write them to a file:

```sh
LIVE_GEMINI_API_KEY=… LIVE_GEMINI_MODEL=… node infrastructure/scripts/py.mjs -m pytest tests/live -rs
```

`LIVE_OPENAI_API_KEY` with `LIVE_OPENAI_MODEL`, and `LIVE_COMPATIBLE_API_KEY` with `LIVE_COMPATIBLE_MODEL` and
`LIVE_COMPATIBLE_URL`, work the same way. For a model that accepts images, add `LIVE_GEMINI_VISION=1` (or `OPENAI`, `COMPATIBLE`) to
include eight picture questions; six coding questions always run; `-s` prints the answers. `LIVE_TIMEOUT_SECONDS` gives a slow local model more time. In PowerShell use `$env:LIVE_GEMINI_API_KEY = '…'` first.

The browser test of the whole product can use a real model too. It needs one that accepts pictures and has the API of OpenAI:

```sh
QA_LIVE_URL=http://127.0.0.1:8290/v1 QA_LIVE_KEY=… QA_LIVE_MODEL=… npm run test:browser -- 6-complete
```

`QA_BROWSER=chrome` or `QA_BROWSER=edge` runs the browser tests in the installed browser. `npm run measure` measures speed, memory and processor time.

A free local model also works:

```sh
docker run --rm -p 127.0.0.1:8290:8080 -v /path/to/models:/models:ro ghcr.io/ggml-org/llama.cpp:server \
  -m /models/model.gguf --host 0.0.0.0 --alias local-model --api-key any-local-key
```

For pictures, use a vision model and add its projector with `--mmproj /models/mmproj.gguf`.

To use it in the running application, set `PROVIDER_ALLOW_PRIVATE_URLS=true` in `.env`, restart the backend and add
an OpenAI-compatible provider with the address `http://127.0.0.1:8290/v1`.
