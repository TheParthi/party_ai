# Extension architecture

The Chrome extension (Manifest V3, React, TypeScript, Vite, Tailwind) is the application for end users. It holds no
AI logic, no provider names and no provider keys: every question goes to the QuickAssist backend.

## Parts

```mermaid
flowchart LR
  subgraph Page[Web page]
    selection[Button on selected text]
    region[Area selection]
  end
  subgraph Extension
    popup[Popup]
    worker[Service worker]
    panel[Side panel]
    session[(chrome.storage.session<br/>access token, waiting intent)]
    local[(chrome.storage.local<br/>server address, CSRF token)]
  end
  backend[QuickAssist backend]
  selection -->|typed message| worker
  region -->|typed message| worker
  popup -->|intent| session
  worker -->|intent| session
  session --> panel
  worker <-->|renew the session| backend
  panel <-->|API and streamed answers| backend
  popup -->|configuration| backend
```

| Folder in `apps/extension/src` | Responsibility |
|---|---|
| `background/` | Service worker: shortcuts, right-click menu, screenshots, registration of the button on selected text |
| `content/` | The two scripts that run inside a page. Each is one file without dependencies |
| `platform.ts` | What the shared assistant needs from Chrome: storage, session, page text, capture |
| `popup/` | The small menu behind the toolbar icon |
| `shared/` | Message and intent types with their checks, storage, page access, geometry |
| `e2e/` | Browser tests with a real Chromium and the real backend |

The side panel's content (conversation, ways to ask, history, settings, session and streamed answers) is in `packages/assistant`, which the
[Windows application](../desktop/architecture.md) uses too. Components and colours come from `packages/ui`, which the admin panel also uses.

## Two kinds of message

- **Messages** (`shared/messages.ts`) go to the service worker. `readMessage` checks the sender and every field.
  A web page's script may send only its own three types, and only from the top frame of a tab. Our own pages may
  only start or cancel a capture and ask for a new session.
- **Intents** (`shared/intents.ts`) tell the side panel what the user asked for. The panel may still be closed, so an
  intent waits in `chrome.storage.session` under the window's number until the panel of that window takes it.

The service worker keeps nothing in memory that matters, because Chrome stops it when it is idle.

## A question

1. A mode in `packages/assistant/src/panel/modes/` turns what the user entered into a path and a body (`Outgoing`).
2. `Chat` in `panel/chat.ts` sends it and reads the events. It repaints at most once a frame.
3. The backend stores the question and the answer. The panel keeps only a copy for the screen, so conversations are
   the same after a restart and on another computer.

Stopping closes the connection; the backend then stops the provider and stores what had arrived.

## Adding a way to ask

Write a component in `packages/assistant/src/panel/modes/` that renders `<Composer>`, and add one entry to `modes/registry.ts`. The entry
names the task type; until an administrator has given that task a model, the panel says so instead of showing the field.

## Builds

`npm run build:extension` writes `apps/extension/dist`. `npm run dev:extension` does the same after every change;
reload the extension in `chrome://extensions` afterwards. Set `VITE_BACKEND_URL` to build for another server: it becomes
the default address and the only site the extension can reach at installation.

## Tests

| Command | What runs |
|---|---|
| `npm run test:extension` | Unit and component tests with a stand-in for `chrome.*` |
| `npm run test:browser` | The built extension in Chromium, with the backend, a temporary database and a scripted provider |

The browser tests press the toolbar icon through the DevTools protocol, which opens the real popup and the real side
panel. Three things of Chrome cannot be pressed by a test: its right-click menu, its shortcuts and its permission
dialog. For the first two the tests call the same handlers Chrome calls. For the third they use a copy of the
extension that already has the permission.

They need the browser once: `npx playwright-core install chromium`.
