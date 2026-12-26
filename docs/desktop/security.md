# Security of the Windows application

| Risk | What is done |
|---|---|
| Provider keys on the computer | There are none. Only the backend has them |
| Reading the session from disk | The refresh token is in Windows Credential Manager, encrypted for the Windows account. The access token is in memory only. Neither is given to the page as a stored value or written to a log |
| Text from a model that contains a script | Markdown is rendered without HTML. The page may load scripts from the program only, and may connect to nothing but the native part |
| A page misusing the native part | Commands are listed one by one in `capabilities/`. The layer for capturing gets only the four it needs. The bar has the menu with the settings, so it may change them; the layer for capturing may not. Requests reach only the chosen server and `/api/v1/` |
| Signing in through the browser | The secret for picking up the session stays in the native part and is never in an address. Only a page of the website that the chosen server names is opened. The page and the program show the same code, so that nobody agrees to the sign-in of somebody else |
| Links in answers | Open in the browser. The window itself shows the program's own pages only |
| Secret pictures | The screen is read once for each press of the shortcut or button for it, never by itself. The whole screen is taken without a layer; the bar goes away for a moment and shows the picture with the answer. For a part, the user draws or confirms the area while visible layers say what is going on |
| Clipboard | Read when the user presses Paste, and, if the option is on, for a moment when a shortcut finds no other way to the selected text. What was on it is put back. It is not watched |
| Selected text of other programs | Read only after a shortcut the user has turned on. Never from password fields. See [selected text](../quick-actions/selection-and-compatibility.md) |
| Being used unseen by others | The bar and the window are ordinary windows. They appear in shared screens, recordings and the Task Manager. There is no code that excludes them, and none will be accepted |
| Seeing the keyboard | Windows reports only the exact combinations that are switched on. There is no keyboard hook |
| Microphone | Used while the user runs the test in Speech, with a visible level, or listens to a meeting. The sound is not kept |
| Listening to a [meeting](../meetings/meeting-assistant.md) | Starts only with a button, after the user has confirmed that the others know. A solid bar at the top, the window's title and the tray say that it is on. Closing the window or signing out ends it. Sound goes to the chosen server only, and never into a file |

## Limits

- Windows can lose a change to Credential Manager when several programs change it in the same moment. Every change is read back and repeated, which makes
  this very unlikely but not impossible. At worst you sign in again. Signing out also ends the session on the server, so an entry left behind is useless.
- Another program running as the same Windows user can read Credential Manager entries of that user. Windows offers no protection against it.
- An installer without a signature cannot prove where it comes from. See [signing](packaging.md#signing).
- Plain `http` is accepted for this computer only. Other servers need `https`.
