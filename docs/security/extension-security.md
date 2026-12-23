# Extension security

What the Chrome extension may do, what it never does, and what remains a risk. Permissions are explained in
[permissions.md](../extension/permissions.md), sessions in [authentication.md](../extension/authentication.md).

## Rules and how they are kept

| Rule | How |
|---|---|
| No provider key in the extension | The backend has no endpoint that returns one. A browser test looks for the key in storage and requests |
| Nothing is read or sent without an action | Selected text is read after a click or a shortcut. The button beside a selection sends nothing until it is pressed |
| A whole page is shown before it is sent | "Show all that is sent" opens the text, title, address and surrounding paragraphs |
| No hidden capture | A screenshot needs an area that the user confirmed in a selection this extension started, in the tab on screen. See [image privacy](image-privacy.md) |
| No hidden listening | The user starts it, confirms that the others know, and sees a solid bar at the top, the badge "ON" and Chrome's own mark on the tab. Leaving or closing the tab ends it |
| Web pages cannot give orders | `readMessage` checks the extension's identity, the kind of sender and every field. Page scripts can send three message types; renewing the session is not one of them |
| Web pages cannot press our buttons | They sit in a closed shadow root and ignore clicks that did not come from the user |
| Web pages cannot read tokens | Storage is limited to the extension's own pages |
| Answers cannot run code | Markdown is rendered without HTML, and formulas without links or pictures. Links open in a new tab without `opener`. The content policy allows only the extension's own scripts and no frames |
| Small reach | At installation the extension can contact one site: its backend |

Errors are logged to the extension's console with a short label. Text, images and tokens are not logged.

## Known limitations

- Someone who controls the browser profile or the computer can use the session, as with any website.
- The content policy allows connections to any `http` and `https` address, because the server's address can be changed. Chrome
  still blocks addresses the user has not allowed unless that server permits it.
- The CSRF token is stored on disk unencrypted. Alone it does nothing.
- A page can notice that something was added to it while our button or area selection is shown.
- No external review of the extension has been made.
