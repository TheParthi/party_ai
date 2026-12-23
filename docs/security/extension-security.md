# Extension security

What the Chrome extension may do, what it never does, and what remains a risk. Permissions are explained in
[permissions.md](../extension/permissions.md), sessions in [authentication.md](../extension/authentication.md).

## Rules and how they are kept

| Rule | How |
|---|---|
| No provider key in the extension | The backend has no endpoint that returns one. A browser test looks for the key in storage and requests |
| Nothing is read or sent without an action | Selected text is read after a click or a shortcut. The bar under a selection sends nothing until a button in it is pressed |
| A whole page is shown before it is sent | "Show all that is sent" opens the text, title, address and surrounding paragraphs |
| No hidden capture | A screenshot needs an area that the user confirmed in a selection this extension started, in the tab on screen. See [image privacy](image-privacy.md) |
| No hidden listening | The user starts it, confirms that the others know, and sees a solid bar at the top, the badge "ON" and Chrome's own mark on the tab. Leaving or closing the tab ends it |
| Web pages cannot give orders | `readMessage` checks the extension's identity, the kind of sender and every field. Our script in a page can send only the types listed for it; renewing the session is not one of them. It never receives a token |
| Web pages cannot press our buttons | They sit in a closed shadow root and ignore clicks and keys that did not come from the user. The page cannot read the answer in it either |
| Web pages cannot read tokens | Storage is limited to the extension's own pages |
| Answers cannot run code | Markdown is rendered without HTML, in the panel and in a page, and formulas without links or pictures. Links open in a new tab without `opener`. The content policy allows only the extension's own scripts and no frames |
| The shortcuts see little | On allowed sites the script compares keys pressed with Ctrl, Alt or a function key to your list. It stores and sends none |
| Small reach | At installation the extension can contact one site: its backend |

Errors are logged to the extension's console with a short label. Text, images and tokens are not logged.

## Known limitations

- Someone who controls the browser profile or the computer can use the session, as with any website.
- The content policy allows connections to any `http` and `https` address, because the server's address can be changed. Chrome
  still blocks addresses the user has not allowed unless that server permits it.
- The CSRF token is stored on disk unencrypted. Alone it does nothing.
- A page can notice that something was added to it while our bar, answer or area selection is shown.
- No external review of the extension has been made.
