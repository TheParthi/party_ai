# Extension architecture

The Chrome extension (Manifest V3, React, TypeScript, Vite, Tailwind) is the application for end users. It holds no
AI logic, no provider names and no provider keys: every question goes to the Party backend.

## Parts

```mermaid
flowchart LR
  subgraph Page[Web page]
    selection[Bar under selected text, shortcuts]
    answer[Answer below the text]
    region[Area selection]
  end
  subgraph Extension
    popup[Popup]
    worker[Service worker]
    panel[Side panel]
    session[(chrome.storage.session<br/>access token, waiting intent)]
    local[(chrome.storage.local<br/>server address, CSRF token)]
  end
  backend[Party backend]
  selection -->|typed message| worker
  answer <-->|port: text, words of the answer| worker
  region -->|typed message| worker
  popup -->|intent| session
  worker -->|intent| session
  session --> panel
  worker <-->|renew the session, answers beside the text| backend
  panel <-->|API and streamed answers| backend
  popup -->|configuration| backend
```

| Folder in `apps/extension/src` | Responsibility |
|---|---|
| `background/` | Service worker: shortcuts, right-click menu, screenshots, registration of the bar on selected text, and the answers shown in a page (`answer.ts`) |
| `content/` | The scripts that run inside a page: `selection` (bar and shortcuts), `answer` (loaded when the first answer is asked for), `formulas` (loaded for the first answer that has one) and `region`. Each is built into one file of plain ASCII, because Chrome refuses a script with certain characters. `anchor.ts` decides on which side of the text the box goes |
| `platform.ts` | What the shared assistant needs from Chrome: storage, session, page text, capture |
| `popup/` | The small menu behind the toolbar icon |
| `shared/` | Message and intent types with their checks, storage, page access, geometry |
| `e2e/` | Browser tests with a real Chromium and the real backend |

The side panel's content (conversation, ways to ask, history, settings, session and streamed answers) is in `packages/assistant`, which the
[Windows application](../desktop/architecture.md) uses too. Components and colours come from `packages/ui`, which the admin panel also uses.

## Two kinds of message

- **Messages** (`shared/messages.ts`) go to the service worker. `readMessage` checks the sender and every field.
  Our script in a web page may send only its own types, and from a frame inside the page only three of them: what is set up, a command,
  and the text selected there. Our own pages may only start or cancel a capture, run a command for a tab, and ask for a new session.
- **Intents** (`shared/intents.ts`) tell the side panel what the user asked for. The panel may still be closed, so an
  intent waits in `chrome.storage.session` under the tab's number until the panel of that tab takes it.
- **An answer beside selected text** goes over a port. The page sends the text once and receives only the words of the answer; the
  service worker holds the session and makes the request. Closing the box closes the port, which stops the request.

## Keys on a page

`content/keys.ts` gives a key that the user chose to Party alone. The script is registered at `document_start`, so it hears a key before the scripts
of the page do, and in every frame, because editors often write in one. For a key of ours it stops the press, its repeats and the release: the
page sees nothing, and Chrome does not do what it otherwise would, such as printing with Ctrl+P. Chrome presses an element with a matching
`accesskey` whatever becomes of the event, so these attributes are taken off while the key is down and put back when it comes up.

A frame has no room for an answer. It sends its text and the place of the selection, and the page around it opens the box there. Most frames are
advertisements, so a frame asks for the keys only when the mouse or the keyboard comes in.

Chrome never hands over some keys, such as Ctrl+T, Ctrl+N and Ctrl+W. `shared/key-rules.ts` lists them, and what the others do elsewhere, so that the
settings can refuse the first and say the second.

## One panel for one tab

The manifest names no side panel. `shared/panel.ts` gives a tab its own panel when the user opens it there, so other tabs show none. Chrome
keeps the panel while the user looks at another tab and shows it again as it was. The panel knows its tab from its address (`panel.html?tab=…`).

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
panel. Three things of Chrome cannot be pressed by a test: its right-click menu, its own shortcuts and its permission
dialog. The shortcuts of the extension on a page are pressed for real. For the first two the tests call the same handlers Chrome calls. For the third they use a copy of the
extension that already has the permission.

They need the browser once: `npx playwright-core install chromium`.
