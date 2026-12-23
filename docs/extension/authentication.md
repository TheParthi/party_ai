# Signing in from the extension

The extension uses the same accounts and sessions as the admin panel.

| Piece | Where it lives | Who can read it |
|---|---|---|
| Password | Nowhere. It is sent once, at sign-in | |
| Access token (15 minutes) | `chrome.storage.session`, in memory until the browser closes | Panel, popup and service worker |
| Refresh token (single use) | `HttpOnly` cookie `qa_ext_refresh` of the backend | No script |
| CSRF token | `chrome.storage.local`, on disk | Panel, popup and service worker. Useless without the cookie |

Both storage areas are limited to `TRUSTED_CONTEXTS`: scripts inside web pages cannot read them. A browser test checks
that.

## Flow

```mermaid
sequenceDiagram
  participant P as Panel or popup
  participant W as Service worker
  participant B as Backend
  P->>B: POST /auth/login with X-QA-Client: extension
  B-->>P: access token and CSRF token, refresh token as a cookie
  P->>B: requests with the access token
  B-->>P: 401 when it has expired
  P->>W: renew the session
  W->>B: POST /auth/refresh with the cookie and X-CSRF-Token
  B-->>W: new access token, CSRF token and cookie
  W-->>P: done, the token is in session storage
```

- **`X-QA-Client: extension`** gives the extension a cookie of its own. Cookies ignore ports, so without it signing in
  here would end the admin panel's session on the same host. It cannot read cookies, so the CSRF token comes in the body.
- **Only the service worker renews.** The backend accepts each refresh token once and treats a second use as theft. The
  popup may close in the middle of a renewal, which lost the session in an early version. Pages that ask at the
  same time share one renewal.
- **After a browser restart** the cookie and the CSRF token are still there, so the first page that opens renews the session.
- **Signing out** ends the session on the server and empties both stores. Other open panels follow at once.
- **When a session ends** the panel shows the sign-in form and keeps an unsent question for the same person. For
  another person it starts empty.
- **Changing the server** signs out first. Addresses must use `https`, except on this computer.

An extension's requests carry the cookie although it is `SameSite=Strict`, because Chrome treats an extension
with host permission for the backend as same-site. This was tested in Chromium with the backend on `http://localhost`. In
production the backend must use `https` and `COOKIE_SECURE=true`.
