# Architecture of the Windows application

A Tauri 2 program: the interface is a web page in WebView2, and a small Rust program gives it what a page cannot have. It uses the
same backend, account, conversations, preferences and budgets as the extension, and stores none of them itself.

```mermaid
flowchart LR
  subgraph App[Party]
    page[Interface<br/>React] -->|commands| rust[Native part<br/>Rust]
    rust -->|events, answer stream| page
  end
  rust --> vault[(Windows Credential Manager<br/>refresh token)]
  rust --> file[(settings.json<br/>no secrets)]
  rust -->|HTTPS, one address only| backend[Party backend]
  ext[Chrome extension] --> backend
```

## Shared and separate

| Place | Content |
|---|---|
| `packages/assistant` | The assistant itself: conversation, Text, Image and Code, history, models, usage, settings. Used by both apps |
| `packages/assistant/src/platform.ts` | What an app must provide: requests, session, storage, capture, extra views. No component asks which app it is in |
| `apps/extension/src/platform.ts` | The same, made with `chrome.*` |
| `apps/desktop/src` | The Windows version of it, the bar, the wide window with its list, welcome, and settings of this computer |
| `apps/desktop/src-tauri/src` | Session, requests, windows, tray, screen, clipboard, microphone |

## Session

The page never sees the refresh token. Rust signs in, keeps the token in Credential Manager, and renews the access token; two renewals at
once would end the session, so they wait for each other. The desktop has a refresh cookie of its own name, so it and a browser on the
same computer do not sign each other out. Changing the server ends the session.

**Continue with Google** goes [through the website](../plans/google-sign-in.md), so the program never sees a password or anything of Google.
`session.rs` asks the server for a sign-in, opens the page in the browser, and asks every two seconds whether the person has agreed there. The page
of the program gets nothing but the code that both places show: the secret that picks up the session stays in Rust, as the tokens do. Only a page
of the website that the server names in `/public/site` is opened. One sign-in waits at a time, and it ends with Cancel, after ten minutes, or
when the server is changed. Meanwhile the card of the bar shrinks to a pill. It lies over everything, and would cover the page to sign in on.

## Requests

The page asks Rust to send a request. Rust accepts only paths under `/api/v1/` of the chosen server, adds the access token, and passes the
answer on piece by piece. Stop closes the connection, and the backend then stops the provider.

## Capturing the screen

From the bar, Capture takes the whole monitor with the window that is being used, at one press and without a layer (`whole` in `capture.rs`). It is
sent at once, unless the user has turned that off.

For a part of the screen, and for a picture in a question field, the user chooses. Our windows go out of the way and each monitor gets a dimmed layer with instructions. Only when the user
confirms an area do the layers disappear and does Rust read exactly that area. The picture goes to the preview, never to disk, and is sent with the
question only. Escape at any time takes nothing.

For a part taken from the bar, and unless the user has turned it off, drawing the area is the confirmation: letting go of the mouse takes the picture and sends it (`at_once` in
`capture.rs`, `answer` in the intent). The layer says so. A capture in a question field always waits to be sent.

An area layer appears only when it can react to Escape.

Instead of drawing, the user can click a window. Rust tells the layers only where windows are, not what they are called or contain. A window
across two monitors is cut at the edge of the one it was clicked on. What covers the window is in the picture too.

## Listening

`listening.rs` records the microphone and what the computer plays (WASAPI loopback), turns both into 16 kHz, and sends them over a WebSocket
that Rust opens itself, so the token does not reach the page. It connects again after a break, up to eight times, with a new
token when needed. Sound older than 20 seconds is dropped. See [the speech engine](../meetings/speech-engine.md).

Through the internet it takes a second or two to connect. What is said meanwhile is kept, the newest 15 seconds of it, and goes to the server first.
Until 26 December it was thrown away: with the server in Mumbai the first 1.4 seconds after the button were lost, and everything said while a broken
connection was made again. What the server had not yet written down when a connection broke is still lost.

Windows gives no sound at all while the computer plays nothing, not even silence. The server hears the end of a sentence by the silence after
it, so `listening.rs` adds up to one second of silence when a source stops. After that it sends nothing, and a quiet computer uses up nothing.

## The bar and shortcuts

`shortcuts.rs` has a thread of its own that registers the keys with Windows. `selection.rs` reads the selected text, and `panel.rs` keeps the
bar: a second window without a frame, always in front, whose page is in `apps/desktop/src/overlay`. It uses the conversation, meeting and settings of
`packages/assistant` and draws only the bar, menu and cards itself. The page measures what it has drawn and `panel_fit` gives the window exactly
that size, so it never covers the screen around it. A shortcut becomes an *intent*, the same kind of message the extension
uses, and waits until the bar's page is ready. When a conversation is saved in one window, the other refreshes its list. All windows are shown and hidden through `windows.rs`, because
Tauri cannot show a window without giving it the keyboard. See [shortcuts](../quick-actions/shortcuts.md).

The second line of the pill says what is left of the [plan](../plans/plans-and-limits.md) (`left.tsx`): "17 text, 1 picture, 12 min left". It is read
again after every answer, every minute while it listens, and when the bar gets the keyboard. Where an answer is refused because nothing is left,
the plans stand in its place, with a button that opens the payment in the browser.

## Design

The desktop inherits the [design system](../development/design-system.md). At 900 pixels and wider the conversations stand in a list on the left,
and the current one is joined to the sheet it opens. Narrower, the window has the same layout as the side panel, down to 380 pixels.

## Decisions

| Decision | Reason |
|---|---|
| Tauri, not Electron | A 3.4 MB installer, and native calls in a language that checks memory use |
| Requests in Rust, not in the page | The page has no network access at all, so injected content could not send anything anywhere |
| Installs for one user | No administrator rights, no service, nothing that runs for other accounts |
| No automatic update | It needs a place to publish to, which this project does not have |
