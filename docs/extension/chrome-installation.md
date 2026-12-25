# Installing the extension in Chrome

You need Chrome 120 or later and the address of a running Party backend.

## Install

1. Build it: `npm run build:extension`. For a server other than `http://localhost:8200`, set its address first:

   ```sh
   VITE_BACKEND_URL=https://assistant.example.com npm run build:extension
   ```

   In PowerShell: `$env:VITE_BACKEND_URL = 'https://assistant.example.com'; npm run build:extension`
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Press **Load unpacked** and choose the folder `apps/extension/dist`. Chrome notes that Party can read and change data on all
   websites: that is what lets the shortcuts work on every page from the start. Nothing is read before you press a key or a
   button, see [permissions](permissions.md).
4. Pin Party: puzzle icon in the toolbar, then the pin.
5. Click the icon, then **Open the assistant**, and sign in. An administrator creates accounts in the admin panel
   under Users.

Chrome loads the extension from that folder every time it starts, so do not move or delete it.

## Update

Build again, then press the round arrow on the Party card in `chrome://extensions`. Reload pages that were open.

## Shortcuts

| Action | Windows | Mac, Linux |
|---|---|---|
| Open the assistant | Alt+Space | Alt+Shift+Space on Mac, Alt+Space on Linux |
| Ask about the selected text | Alt+Shift+Q | Alt+Shift+Q |
| Capture part of the page | Alt+Shift+S | Alt+Shift+A |
| Open the Code tab | Alt+Shift+K | Alt+Shift+C |
| Close a menu, a capture or the panel | Escape | Escape |

Chrome on Windows refuses Alt+Shift+A and Alt+Shift+C for extensions, so Windows gets other keys. A shortcut also stays
unset when another extension uses its keys, and a program such as PowerToys may take Alt+Space first. Settings in the
panel shows which shortcuts are set; change them at `chrome://extensions/shortcuts`.

## Microsoft Edge

The extension uses only interfaces that Edge has too, and no address or name of Chrome is required for it to work.
Load the same folder at `edge://extensions`. All browser tests pass in Edge 159 on Windows. Chrome's own dialogs, menus and keys cannot be pressed by a test in either.

## When something does not work

| What you see | What to do |
|---|---|
| "The server does not answer" | Start the backend, or correct the address under Settings, Server |
| "Chrome has not given Party access to this page yet" | Click the toolbar icon while the page is open. If it keeps coming: in `chrome://extensions`, Party's site access was limited; set it back to "On all sites" |
| "Chrome does not let extensions read this page" | Browser pages, the Chrome Web Store and some documents are protected from every extension |
| No answer under selected text | Under Settings, "Answers under selected text" must be on and the site not hidden. A page that was open before the installation needs a reload |
| No bar under selected text | It is off at first: Settings, "Show a bar when I select text" |
| "… are not set up on this server yet" | An administrator chooses a model under Model Routing |
