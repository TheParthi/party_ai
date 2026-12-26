# The website

`apps/website` is the public site: what Party does, prices, signing up and in, the account with its receipts, the downloads, and the pages that
every shop needs. It is an application of its own. The admin panel is not linked from it.

## Run it

```sh
npm run dev:website     # http://localhost:5200, needs the backend
npm run check website   # tests, lint, types, build
npm run test:journey    # the way of a customer in a real browser, with the real backend: signing up, paying, leaving
npm run test:payment    # paying in the real test window of Razorpay, with the test keys from .env
```

| Setting in `.env` | Meaning |
|---|---|
| `WEBSITE_URL` | Its address. Both programs open the prices there, and links in emails lead there. Building the website reads it too: [search engines](#search-engines-and-shared-links) |
| `DOWNLOADS_DIR` | The folder with one folder for each version, as `npm run release` makes it. Without this setting: `release` |
| `MAIL_HOST` and the four after it | The mail server: [emails](#emails) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | [Signing in with Google](google-sign-in.md) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | [Paying on the website](plans-and-limits.md#paying-on-the-website) |

## What only you can enter

In the admin panel under **Website**. All of it is empty at first. The pages then say that it is missing, so that no placeholder looks like an answer.

| Field | Where people see it |
|---|---|
| Your name or the name of your business | At the foot of every page, and in About, Contact, Terms, Privacy and every receipt |
| Postal address | About, Contact, Terms, Privacy, receipts |
| Email address for questions, phone number | Contact, Refunds, Help, receipts, and wherever a payment can go wrong |
| Who takes complaints | Contact, as your grievance officer |
| Days to ask for a refund | Refunds. 7 at first |
| New accounts | Off: only you can add people |
| Page in the Chrome Web Store | Download then leads there instead of giving a file |

The first five are more than politeness: shops in India [have to show them](https://www.lkslaw.com/insights/news/e-commerce-consumer-protection-e-commerce-rules-2020-notified),
and Razorpay [looks at these pages](https://razorpay.com/docs/payments/dashboard/account-settings/business-website-details.md) before you may take real money.

## Pages in your name

Terms (`/terms`), Privacy (`/privacy`), Refunds (`/refunds`), Contact and About describe what the program really does. **No lawyer wrote or checked them. Read
them before you sell, and let somebody look at them who knows the law.** These parts are promises, not facts, and you can decide otherwise:

| Promise | Page |
|---|---|
| Customers are 18 or older; the law of India applies | Terms, Privacy |
| At most, you pay for damage what the customer paid in the last twelve months | Terms |
| If you close an account that broke no rule, or stop Party, the unused part of a plan is paid back | Terms, Refunds |
| Money comes back when somebody was charged twice, when a plan did not start, and when Party does not do what the website says and you cannot repair it | Refunds |
| Questions about money are answered and complaints confirmed within 48 hours; both are settled within a month | Refunds, Contact |
| People get a copy of their data when they ask, and hear from you when somebody got at it who should not | Privacy |
| Old backups are deleted when newer ones take their place. Until then they also hold what people have deleted | Privacy |

The texts are in `apps/website/src/features/reading`. Change the date in the same file with them.

The names of the AI companies, how long conversations and pictures are kept, and whether people pay here come from your settings and are always right. These facts do not, so
look at Privacy when you change them: `REFRESH_TOKEN_DAYS` (the page says 14 days), how long logs are kept (`docker-compose.yml`), and anything that loads something from another company or
counts visits.

## Accounts

`POST /auth/register` makes an ordinary user and signs in. Passwords have at least 12 characters. One internet address can make ten accounts in an hour. The website keeps its session in
a cookie of its own, apart from the admin panel, so signing in to one does not sign in to the other.

- **With Google:** one button on the pages for signing in and signing up, and in both programs, which open the website for it. [Set it up](google-sign-in.md).
- **Forgotten password:** a link by email. It works once and for 30 minutes, and the new password signs the account out everywhere. The page says the same whether or not
  there is an account. Without a mail server it says whom to write to, and an administrator sets a new password: Users, the person, **New password**.
- **Leaving:** people delete their account in its settings, with their password. Whoever has none signs in with Google again first. Conversations, pictures, settings, sessions, plans and extras go at once.
  Orders and usage figures stay without a name, because your books and budgets need them. The email address is free again. Administrators cannot delete themselves.
- **Receipts:** every paid order has one, to print or to save as PDF. It is no tax invoice.

**Not there yet:** confirming the email address of an account that was made with a password.

## Emails

Party sends one kind: the link for a forgotten password. Any mail server that takes a name and a password will do. In `.env`, then start the backend again:

```ini
MAIL_HOST=smtp.gmail.com
MAIL_PORT=587
MAIL_USER=you@gmail.com
MAIL_PASSWORD=the app password, without spaces
MAIL_FROM=you@gmail.com
```

With Gmail the password is not the one of your account but an [app password](https://support.google.com/accounts/answer/185833), which you make at
[myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords). It needs 2-Step Verification, and it ends when you change the password of your Google account.
Every customer sees this address, so use one that you do not mind showing. For many customers take a service for such emails and an address at your own domain.

**Website, Emails** in the admin panel signs in to the mail server and says whether it takes the password. The reason for a failure is in the log of the backend as `mail_failed`.

## Search engines and shared links

What they read is written when the website is built, from `WEBSITE_URL`:

| `WEBSITE_URL` | `robots.txt` | Also |
|---|---|---|
| `https://` and a public name | Everything but accounts may be listed | `sitemap.xml`, and a card with a picture when somebody shares a link |
| Anything else, such as `http://localhost:5200` | Search engines are asked to stay away | Nothing |

After changing the address, build the website again; `docker compose --profile full up -d --build` does. The picture is `apps/website/public/preview.png`.
`npm run preview:picture --workspace @quickassist/website` makes it anew after the design has changed.

## Downloads

Only signed-in people can download. The server sends the newest `Party_<version>_x64-setup.exe`, `party-extension-chrome-<version>.zip` and
`party-extension-edge-<version>.zip`, and nothing else in that folder: the package of the server can never be fetched. The page shows size and SHA-256.

A browser does not install an extension from a ZIP file with one click. The page explains "Load unpacked". Publish it in the Chrome Web Store for real customers, and enter its
address in the admin panel under Website: the website then links there.

## Which computers

| Device | Party |
|---|---|
| Windows 10 and 11 | Windows app, and the extension in Chrome and Edge |
| Mac, Linux | The extension in Chrome and Edge. Expected to work, not tested |
| Mac app | Does not exist: [what it would need](#a-mac-app) |
| iPhone, iPad | Not possible as an app like this one: iOS lets no app read or cover the screen of others, and Chrome there has no extensions |

## A Mac app

It could be offered on the website alone, without the App Store and without an Apple Developer account.

- **A Mac to build and test on**, bought or rented. The parts that read the screen, the keys, the selected text and the sound are written for Windows
  and have to be written again.
- **Without an Apple Developer account** the Mac blocks the first start, and everybody has to allow it under System Settings, Privacy & Security,
  [Open Anyway](https://support.apple.com/en-au/102445). A signature that costs nothing is enough for that.
- **With the paid account** Apple checks the program before you offer it, and that block does not appear.

Windows needs no store or account either. Without a certificate it shows a similar warning: [installation](../desktop/installation.md).
The extension is different: Chrome lets ordinary users install one only [from its own store](https://developer.chrome.com/docs/extensions/how-to/distribute).
From the website it can only be loaded in developer mode.

## Before it is public

1. A server, and a domain with TLS: [install a server](../release/release.md#install-a-server). `ENVIRONMENT=production`, and `WEBSITE_URL` with `https`.
2. `FORWARDED_ALLOW_IPS` names the proxy. Otherwise everybody shares one address, and the limit on new accounts stops real people.
3. Everything [only you can enter](#what-only-you-can-enter), and [your pages](#pages-in-your-name) read and checked.
4. A mail server, and one link for a forgotten password tried out.
5. [Signing in with Google](google-sign-in.md), if you want to offer it.
6. [Live keys of Razorpay](plans-and-limits.md#go-live), and one real payment tried out and sent back.
7. A [signed installer](../desktop/packaging.md#signing), and the extension in the Chrome Web Store.
8. Enough [budget](../release/costs.md) in the admin panel and at the AI companies.
