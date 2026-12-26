# Signing in with Google

One button, **Continue with Google**, on the website, in the extension and in the Windows app. All three lead to the same account, and email with password stays possible
beside it. It costs nothing at Google. The button is not shown until the two values below are set.

## Set it up

In the [Google Cloud console](https://console.cloud.google.com/), signed in with the account that owns Party.

1. **Project:** choose it at the top, **New project**, name `Party`, **Create**, and select it.
2. **[Branding](https://console.cloud.google.com/auth/branding)**, **Get started**: the name `Party`, your email address for support, **External**, your email address for contact, agree, **Create**. Then on
   the same page: home page `https://partyai.pages.dev`, privacy `https://partyai.pages.dev/privacy`, terms `https://partyai.pages.dev/terms`. Leave the logo empty: with one, Google has to check the
   app first.
3. **[Audience](https://console.cloud.google.com/auth/audience)**: **Publish app**. While it says "Testing", only people on a list can sign in.
4. **[Clients](https://console.cloud.google.com/auth/clients)**, **Create client**, **Web application**, name `Party website`. Under **Authorized redirect URIs** add both, exactly like this:

   ```
   https://partyai.pages.dev/api/v1/auth/google/callback
   http://localhost:5200/api/v1/auth/google/callback
   ```

5. **Create** shows the ID and the secret. **Google shows the secret only now**: download the file or copy it to a safe place.
6. Put both into `.env` on the server as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and start the backend again. Never put the secret into code, a chat or an email.

The first address of step 4 is always `WEBSITE_URL` with `/api/v1/auth/google/callback` behind it. Another address of the website needs another line there. Google may take
some minutes, rarely hours, until a change works.

## What people see

- **Website:** the button leads to Google, they choose an account and are signed in.
- **Extension and Windows app:** the button opens the website. After signing in there, the page asks "Sign in to the Windows app?" and shows a code that the program shows as well. With **Yes, sign in** the
  program goes on by itself. Whoever is signed in on the website already only presses that.

Google's page names the address `partyai.pages.dev`. It shows the name and a logo only for apps whose brand Google has checked.

## Which account it is

| The address from Google | What happens |
|---|---|
| Was used here with Google before | That account, also when the address has changed since |
| Is new | A new account, unless new accounts are turned off |
| Belongs to an account with a password, and is a Gmail or Workspace address | The two become one. The old password ends, because it could be from somebody who only used the address. Administrators keep theirs |
| Belongs to an account with a password, and is of another company | They sign in with the password as before. Google does not run that mailbox and cannot vouch for it |

Party gets the name, the email address and Google's number for the account, and stores nothing else. Accounts without a password can set one in the settings of the account.
The admin panel is separate: it takes a password only.

## When it does not work

| Shown | Meaning |
|---|---|
| Google: `redirect_uri_mismatch` | The line in step 4 is not exactly the address of the website, or is too new |
| Google: access blocked, app is being tested | Step 3 is missing |
| Party: "Signing in with Google did not work" | The log of the backend says why, in a line that begins with `google_`. `google_refused` with `invalid_client` is a mistyped secret |
| Party: "Signing in with Google is not possible at the moment" | The same as no button |
| No button | One of the two values is missing, or the backend was not started again |
