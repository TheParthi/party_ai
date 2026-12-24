# The website

`apps/website` is the public site: what Party does, prices, sign-up and sign-in, the dashboard of the signed-in person, and the downloads. It is an
application of its own. The admin panel is not linked from it.

## Run it

```sh
npm run dev:website     # http://localhost:5200, needs the backend
npm run check website   # tests, lint, types, build
npm run test:journey    # signing up, ordering, paying and downloading in a real browser, with the real backend
```

| Setting in `.env` | Meaning |
|---|---|
| `WEBSITE_URL` | Its address. Both programs open the prices there |
| `DOWNLOADS_DIR` | The folder with one folder for each version, as `npm run release` makes it. Without this setting: `release` |

## Accounts

`POST /auth/register` makes an ordinary user and signs in. Passwords have at least 12 characters. One internet address can make ten accounts in an hour. The website keeps its session in
a cookie of its own, apart from the admin panel, so signing in to one does not sign in to the other.

**Not there yet:** confirming the email address, and a link for a forgotten password. Both need an email service. Until then an administrator sets a new
password: Users, the person, **New password**.

## Downloads

Only signed-in people can download. The server sends the newest `Party_<version>_x64-setup.exe`, `party-extension-chrome-<version>.zip` and
`party-extension-edge-<version>.zip`, and nothing else in that folder: the package of the server can never be fetched. The page shows size and SHA-256.

A browser does not install an extension from a ZIP file with one click. The page explains "Load unpacked". Publish it in the Chrome Web Store for real customers, and enter its
address under Plans & Prices: the website then links there.

## Which computers

| Device | Party |
|---|---|
| Windows 10 and 11 | Windows app, and the extension in Chrome and Edge |
| Mac, Linux | The extension in Chrome and Edge. Expected to work, not tested |
| Mac app | Does not exist. It must be built, signed and tested on a Mac, with an Apple Developer account |
| iPhone, iPad | Not possible as an app like this one: iOS lets no app read or cover the screen of others, and Chrome there has no extensions |

## Before it is public

A domain with TLS, `ENVIRONMENT=production`, a signed installer, your own terms, privacy statement and refund rules, a support address, and enough budget at the providers.
`FORWARDED_ALLOW_IPS` must name the proxy, or everybody shares one address and the limit on new accounts stops real people.
