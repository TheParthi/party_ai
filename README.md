# Party

**Live: <https://partyai.pages.dev>**

Party is an assistant in the side panel of Chrome and in a Windows application. It answers questions, and it explains, summarizes, improves
or translates selected text and whole pages, answers questions about pictures and parts of the screen, and solves programming
problems, explains, fixes and reviews code, and turns a meeting into text and suggests answers to its questions, with AI models from providers you choose. Your own backend holds the conversations and the provider keys.

This repository holds the Chrome extension, the Windows application, the backend, the public website where people make an account, choose a plan and download
both programs, and the admin panel, where administrators:

- add AI providers and their keys, which are encrypted and never shown again
- choose which model answers and which ones take over when it fails
- limit spending for everybody, for each user and for one request, or turn AI off at once
- set plans and prices, give people more or everything for free, see who has paid, and enter what the website says about them
- see what each API key and each person used and when it will run out, manage users, and read the audit log

The local companion is a reserved folder without code.

## How it fits together

| Folder | Content |
|---|---|
| `apps/backend` | FastAPI, SQLAlchemy, PostgreSQL. Sign-in, administration, AI orchestration |
| `apps/admin-panel` | For administrators only. React, TypeScript, Vite, Tailwind |
| `apps/website` | For everybody: product, prices, account, downloads. The same tools |
| `apps/extension` | The Chrome extension: side panel, popup, page scripts |
| `apps/desktop` | The Windows application: Tauri 2, with a native part in Rust |
| `packages/assistant` | The assistant itself, shared by the extension and the Windows application |
| `packages/ui` | Components and theme shared by all of them, and the logo in `brand` |
| `packages/shared-types` | TypeScript types generated from the backend's API |
| `packages/shared-config` | Shared TypeScript configuration |
| `infrastructure` | Dockerfiles and the scripts behind the `npm run` commands |
| `docs` | See below |

The extension and the Windows application share the account, conversations, settings and budget. Clients talk only to the backend, and only the backend talks to AI providers.

## Install and start

You need Node.js 22 or later, Python 3.12, Docker with Compose, and Git.

```sh
npm run setup           # packages, .env with random secrets, Python environment
npm run db:up           # PostgreSQL in Docker
npm run db:migrate      # tables
npm run admin:create -- --email you@example.com --name "Your Name"   # asks for a password
npm run dev:backend     # http://localhost:8200, API reference at /api/v1/docs
npm run dev:admin       # http://localhost:5180, in a second terminal
npm run dev:website     # http://localhost:5200, in a third
```

Or run everything in containers after `npm run setup` (create the first administrator with `npm run admin:create`):

```sh
docker compose --profile full up -d --build    # admin panel http://localhost:5180, website http://localhost:5200
```

`.env` holds the configuration. `npm run setup` creates it once and never overwrites it;
[.env.example](.env.example) explains every value. **Back up `CREDENTIAL_ENCRYPTION_KEYS`:** without it, stored
provider keys cannot be read.

## Get the first answer

1. **AI Providers:** add Gemini, OpenAI, Claude, Grok, Groq, OpenRouter or a compatible server, enter its key, test it and turn it on.
2. **AI Models:** add a model with its current price and turn it on.
3. **Model Routing:** choose the model that answers first, turn on "Answer text questions" and save. For pictures, do the
   same under Images with a model that accepts them, and for code under Coding.
4. **Extension:** `npm run build:extension`, then load `apps/extension/dist` in `chrome://extensions` as described in
   [the installation guide](docs/extension/chrome-installation.md). Click the icon, sign in and ask.

5. **Windows application:** `npm run build:desktop` makes an installer. See [installing](docs/desktop/installation.md) and
   [the tools it needs](docs/desktop/packaging.md).

6. **Meetings:** `npm run speech:install` downloads a speech model (482 MB) that runs on your own server. See
   [meetings](docs/meetings/meeting-assistant.md).

7. **Sell it:** set your prices under Plans & Prices, enter who you are under Website, and put your keys of Razorpay into `.env`. See
   [plans, limits and orders](docs/plans/plans-and-limits.md) and [before the website is public](docs/plans/website.md#before-it-is-public).

Everything the extension does is also available through the [API](docs/api/api-reference.md).

The limit starts at ₹500 a month for everybody. Change it under Usage & Billing, and set a limit at the
provider as well: [how](docs/release/costs.md).

## Checks

```sh
npm run check           # everything: tests, lint, types, build, secret scan
npm run check backend   # or: admin, website, extension, desktop
npm run test:browser    # the extension in a real Chromium, with the real backend
npm run test:journey    # the way of a customer through the website, with the real backend
npm run test:payment    # paying in the real test window of Razorpay, with its test keys from .env
npm run test:app        # the Windows application, with the real backend
npm run test            # also: lint, typecheck, build
```

Backend tests need PostgreSQL (`npm run db:up`) and use their own databases. No test contacts an AI provider,
except the [optional live tests](docs/development/local-development.md#tests-against-a-real-provider).

## Documentation

| Topic | Documents |
|---|---|
| Architecture | [System](docs/architecture/system-architecture.md), [database](docs/architecture/database-schema.md), [AI orchestration](docs/architecture/ai-orchestration.md) |
| Text | [Text processing](docs/text-intelligence/text-processing.md), [prompt templates](docs/text-intelligence/prompt-templates.md) |
| Images | [Image processing](docs/image-intelligence/image-processing.md), [capturing part of a page](docs/image-intelligence/region-capture.md), [privacy](docs/security/image-privacy.md) |
| Code | [Coding](docs/coding-intelligence/coding-engine.md), [why code is not run](docs/coding-intelligence/code-execution-security.md), [what a sandbox needs](docs/security/coding-sandbox.md) |
| Shortcuts | [Shortcuts and the bar](docs/quick-actions/shortcuts.md), [selected text and compatibility](docs/quick-actions/selection-and-compatibility.md), [question kinds](docs/quick-actions/question-kinds.md) |
| Meetings | [Using it, Meet and Teams, consent](docs/meetings/meeting-assistant.md), [speech engine](docs/meetings/speech-engine.md) |
| Extension | [Architecture](docs/extension/extension-architecture.md), [installation](docs/extension/chrome-installation.md), [permissions](docs/extension/permissions.md), [sign-in](docs/extension/authentication.md) |
| Windows application | [Installation](docs/desktop/installation.md), [architecture](docs/desktop/architecture.md), [packaging and signing](docs/desktop/packaging.md), [security](docs/desktop/security.md) |
| Selling | [Plans, limits and orders](docs/plans/plans-and-limits.md), [website](docs/plans/website.md), [API key tracking](docs/plans/key-tracking.md) |
| Release | [Packages, server, upgrade](docs/release/release.md), [costs](docs/release/costs.md), [compatibility](docs/release/compatibility.md), [performance](docs/release/performance.md) |
| Security | [What goes where](docs/security/privacy.md), [audit](docs/security/security-audit.md), [design and limitations](docs/security/security-design.md), [extension](docs/security/extension-security.md), [provider keys](docs/security/provider-credential-management.md) |
| API | [Reference](docs/api/api-reference.md) |
| Development | [Local development](docs/development/local-development.md), [branches, checks, releases and deployment](docs/development/git-workflow.md), [troubleshooting](docs/development/troubleshooting.md), [design system](docs/development/design-system.md) |
| Status | [Completion report](docs/COMPLETION_REPORT.md), [report of each phase](docs/PHASE_COMPLETION_REPORT.md) |

## Licence

Party is proprietary software and it is not open source. Copyright © 2026 TheParthi, all rights reserved. The repository is public so that
it can be read: nobody but the owner may use, copy, change, distribute or host any part of it without the owner's written permission. The
whole text is in [LICENSE](LICENSE).
