# Party: completion report

Version 0.18.2, 26 December 2026. Phases 0 to 15 are implemented, tested and tagged. Evidence for each phase is in the
[phase report](PHASE_COMPLETION_REPORT.md).

**Ready for a controlled release: people you know, on a server you run.** Before a public one, six things are missing:

1. No automatic test has used a paid provider. They ran with a scripted provider and with a real model on a local server. The owner has had
   answers to text and pictures from Groq in the extension, and to a captured question in the Windows application.
2. Meetings were tested with a recorded computer voice, not in a real Google Meet or Teams call.
3. The Windows installer is not signed.
4. Real key presses, Ctrl+C in other programs and a real microphone need a person at the screen.
5. The website needs a public address with TLS: [install a server](release/release.md#install-a-server).
6. Paying was tested in the real test window of Razorpay, never with real money. For that, Razorpay checks your business, and the website needs
   [what only you can enter](plans/website.md#what-only-you-can-enter): your name, your address, and a mail server for forgotten passwords. No lawyer has read
   its [pages](plans/website.md#pages-in-your-name).

## Start everything

```sh
npm run db:up            # PostgreSQL
npm run db:migrate       # only after an update
npm run dev:backend      # http://localhost:8200      (first terminal)
npm run dev:admin        # http://localhost:5180      (second terminal)
npm run dev:website      # http://localhost:5200      (third terminal)
```

Then the clients: open `release/0.18.2/Party_0.18.2_x64-setup.exe`, and load the unpacked
`party-extension-chrome-0.18.2.zip` at `chrome://extensions`. Once, for meetings: `npm run speech:install`.
The first administrator: `npm run admin:create -- --email you@example.com --name "Your Name"`.

## 1. Features by phase

| Phase | Result |
|---|---|
| 0 to 4 | Backend, sign-in, admin panel, encrypted provider keys, routing with fallback, budgets, streaming |
| 5 to 8 | Chrome extension; text, picture and coding questions |
| 9 | Windows application with the same functions, screen capture, tray, microphone test, installer |
| 10 | Global shortcuts, selected text of other programs, quick panel, questions answered at the length of their marks |
| 11 | Capturing a window, questions in pictures, speech recognition on the server, meetings with suggested answers |
| 12 | Edge, security audit, retention, measurements, release packages, release guides |
| 13 | [The bar](quick-actions/shortcuts.md#the-bar) of the Windows application with its menu, four main shortcuts, themes and opacity; language of answers, kind of question and an additional prompt |
| 14 | A captured area is answered at once, in the card under the bar; keys to scroll, to go through answers, to move the bar and to answer what was just said; a wide card for code. 0.14.1: one press takes the whole screen, a stumble no longer hides a question, and a sentence ends 0.1 s sooner |
| 15 | [The website](plans/website.md) with accounts, prices, orders and downloads; [plans and limits](plans/plans-and-limits.md) for each product; [tracking of keys and people](plans/key-tracking.md); the name Party and its logo. 0.17.0: a key that somebody chooses does only what Party does with it, on the page, in the browser and in frames; black with green buttons everywhere. 0.18.0: people pay [with Razorpay](plans/plans-and-limits.md#paying-on-the-website) and the plan runs at once; the website has terms, privacy, refunds, contact and receipts; people replace a forgotten password and delete their account themselves. 0.18.1: [the answer box](quick-actions/shortcuts.md#in-the-browser-extension) of the extension stands under the selected text without covering it, takes the room beside a problem, draws formulas, and says in a PDF what works there. Later that night: the Windows application is black, white and grey with no green at all, its chat opacity goes down to 20 percent, and a résumé is read whole, every position, project, skill and certificate. 0.18.2: a spoken sentence is text about 0.3 s sooner and more short questions are found; the next model is asked when one does not accept a question; the extension works on every site from its installation, and Alt+X answers the whole page |

## 2. Architecture changes since phase 8

- The interface moved from the extension to `packages/assistant`. Each client provides a `platform.ts`: [desktop architecture](desktop/architecture.md).
- The desktop's native part holds the session and makes all requests. Its pages have no network.
- Speech recognition is a module of the existing backend with one WebSocket. There is no second AI backend, key store or billing.

## 3. Technology and reasons

| Choice | Reason |
|---|---|
| Tauri 2, not Electron | Installer of 3.8 MB, 93 MB of memory |
| `RegisterHotKey`, no keyboard hook | It cannot see other keys |
| UI Automation before Ctrl+C | Leaves the clipboard alone where possible |
| Parakeet 110M through sherpa-onnx, on the server | Free, fast on a processor, sound never leaves your server, clients stay small |
| Rules, not a model, to find questions | No cost and no delay for every sentence |
| Sound of the tab or the computer, not the page of the meeting | Does not break when Meet or Teams change |

## 4 and 5. Files

| Phase | Added | Changed | Moved |
|---|---|---|---|
| 9 | 87 | 74 | 53 |
| 10 | 23 | 91 | 0 |
| 11 | 34 | 85 | 0 |

`git diff --stat <tag> <tag>` lists them, those of phases 13 and 14 too. The main new places: `apps/desktop`, `packages/assistant`, `apps/backend/app/speech`,
`apps/extension/src/meeting`, `docs/desktop`, `docs/quick-actions`, `docs/meetings`, `docs/release`, `infrastructure/scripts/release.mjs` and `measure.mjs`.

## 6. Database migrations

`0001` to `0005` are from phases 0 to 8, `0006` with plans, orders, extras and the state of keys from phase 15. With 0.18.0 came `0007` for payments and `0008` for people who leave. Phases 9 to 14 needed none: new settings are rows in an existing table, new preferences are in the existing preferences of a user, and meetings are not stored.

## 7. API since phase 8

| Endpoint | Phase |
|---|---|
| `GET /assistant/models`, `GET /assistant/usage` | 9 |
| `POST /answer/auto`; `kind`, `language`, `response_style` in `regenerate` | 10 |
| `GET /speech/stream` (WebSocket), `POST /answer/meeting` | 11 |
| `GET /assistant/config` also gives `speech` and `conversation_retention_days`; `action: QUESTION` for pictures | 11, 12 |
| `answer_language`, `question_type`, `custom_instructions` in `preferences` of `PATCH /auth/me` | 13 |
| `POST /assistant/resume`; `field`, `background` in `preferences` | 14 |
| Plans, orders, extras, customers, downloads, `POST /auth/register`, `PUT /users/{id}/password`, tracking of keys | 15 |
| `POST /account/orders/{id}/payment`, its `/verify` and `/check`; `GET /payments/status`, `GET /mail/status`; `POST /auth/forgot-password`, `/auth/reset-password`, `/auth/delete-account` | 15, with 0.18.0 |

Nothing was removed: [reference](api/api-reference.md).

## 8 to 14. Parts

| | Where it is described |
|---|---|
| 8. Desktop application | [Architecture](desktop/architecture.md), [security](desktop/security.md) |
| 9. Extension | [Architecture](extension/extension-architecture.md), [permissions](extension/permissions.md) |
| 10. Shortcuts | [Table of keys and conflicts](quick-actions/shortcuts.md). Global ones are off until the user turns them on |
| 11. Selected text | [Matrix](quick-actions/selection-and-compatibility.md#compatibility): four places tested, the others expected |
| 12. Pictures | [Processing](image-intelligence/image-processing.md), [capturing](image-intelligence/region-capture.md) |
| 13. Speech | [Engine, models, licences, measurements](meetings/speech-engine.md) |
| 14. Meetings | [Meet, Teams, consent](meetings/meeting-assistant.md) |

## 15 and 16. Models and providers

Any model of Google Gemini, OpenAI, Anthropic Claude, xAI Grok, Groq, OpenRouter, or a server with OpenAI's API. An administrator enters provider, key, model, price and route; the provider confirms that
the model exists. Pictures need a model that accepts them. Speech: Parakeet 0.6B v2 and 110M (English, tested) and 0.6B v3 (25 European languages, not tested).
Keys and models can change without new clients.

## 17. Costs

₹500 a month for everybody at first; also per user, per day and per question, with a warning before the limit. The bill of the provider needs
[a limit of its own](release/costs.md#at-the-provider).

## 18. Tests

| Tests | Result |
|---|---|
| `npm run check`: 28 checks, with 379 + 397 backend, 103 admin, 180 website, 232 extension, 61 + 44 desktop tests | All passed |
| Extension in Chromium, Chrome 159, Edge 159 | 89 passed in each for 0.13.0. For 0.14.0 the tests of text, pictures and meetings again, in Chromium: 42 passed. For 0.17.0 all of them in Chromium, now 107 with the three display scales. For 0.18.0 those of the session and of plans: 21 passed. For 0.18.1 all ten files in Chromium, with the new one for the box on the page: 113 passed. For 0.18.2 all ten files again, the meeting with a computer voice included: 117 passed. Chrome and Edge themselves not again |
| Website in Chromium with the real backend, as a customer goes through it | 20 passed for 0.18.0, for 0.18.1 on 25 December at 23:09, and for 0.18.2 on 26 December at 17:04 |
| Paying in the real test window of Razorpay | 6 passed on 24 December at 20:03. From 20:34 Razorpay answered to that test key as to one that does not exist, so the finished 0.18.0 was never paid with. With a second pair of test keys: 6 passed for 0.18.1 on 25 December at 23:07. The window of the new account offers other banks at the width of a phone than in the wide window, and the test now takes IDBI in the wide window and SBI at the width of a phone |
| Windows application with the real backend | 62 passed, 2 left out: pixels of a capture and pasting need the visible screen and clipboard. Both passed in phase 9. For 0.18.0 those of the session and of the bar: 30 passed. For 0.18.1, with the changed panel and the new colours of the Windows application: session, asking, capture and the bar, 41 passed, 2 left out. For 0.18.2 all six files: 62 passed, 2 left out. Not tested: chosen keys pressed by hand while other programs are in front |
| Installer | 6 passed for 0.13.0. Not run since: it refuses to replace a program that is installed already |
| Speech with a computer voice | 5 passed |
| Paid providers | **Not run** |

## 19. Performance

First words 48 ms plus the provider's time; 25 people at once without an error; the program starts in 0.6 s; a sentence is text
0.7 to 0.9 s after its last word. [All measurements](release/performance.md).

## 20. Security

No open weakness of high severity was found. [Audit and what remains](security/security-audit.md). An outside test has not been made.

## 21. Known limitations

[Not verified](PHASE_COMPLETION_REPORT.md#not-verified), [limitations](PHASE_COMPLETION_REPORT.md#limitations), [compatibility](release/compatibility.md).

## 22 to 24. Installing, developing, building

| | |
|---|---|
| 22. Install and upgrade | [Server and packages](release/release.md), [Windows](desktop/installation.md), [Chrome and Edge](extension/chrome-installation.md) |
| 23. Development commands | [Local development](development/local-development.md) |
| 24. Production build | `npm run check`, then `npm run release` |

## 25. Git checkpoints

`phase-0-foundation` to `phase-13-desktop-bar`, then `part-1-extension`, `part-2-desktop` (phase 14), `phase-15-product`, `keys-and-colours` (0.17.0), `paying-and-website` (0.18.0), `answer-box` and `black-and-white` (both 0.18.1), on `main`. The packages of 0.18.1 are made from the commit after them, `49a87c0`. Those of 0.18.2 have no tag yet; `RELEASE.txt` beside them names their commit. Since 25 December the repository is on GitHub: `origin` is `https://github.com/TheParthi/party_ai`, public and under a proprietary licence ([LICENSE](../LICENSE)), with `develop` (daily work), `main` (moves only when every check on GitHub is green), the parked branch `whisper-unfinished` and every tag: [branches, checks, releases and deployment](development/git-workflow.md).
Go back to one with `git switch --detach <tag>`, and return with `git switch develop`.
