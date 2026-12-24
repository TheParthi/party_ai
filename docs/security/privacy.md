# What goes where

Nothing is sent before the user does something: presses Send, an action or a shortcut, or starts listening. Customers read the same in plain words on the
website under **Privacy**; when something here changes, [that page](../plans/website.md#pages-in-your-name) changes with it.

## To the AI provider

Requests go from your server to the provider of the model that an administrator chose. They contain:

| When you | The provider receives |
|---|---|
| Ask | The question, earlier messages of this conversation or notes about them, and the administrator's instruction |
| Work with selected text | The text. From a web page also the paragraphs around it, its title and address; "Show all that is sent" shows them |
| Send a page | The text of the page, which you can read first |
| Send a picture | The picture, written again without location and camera details |
| Work with code | The code, the error message and your preferred language |
| Ask for a suggestion in a meeting. The Windows app asks by itself for every question it hears, unless that is turned off before the start | The question, up to 8,000 characters said before it, and your note. Never sound |
| Upload your resume under Settings | Its text, once, without e-mail addresses, phone numbers and links. A name in it is sent. The file is not stored |
| Ask anything afterwards, except for translating, rewriting and summarizing | Also your field and what answers know about you, as Settings shows it. Remove takes both away |

**Never:** the name of your account, your email address or account number, your password, provider keys of others, the clipboard, sound, or anything from other conversations.
The provider sees the address of your server, not yours. Its own rules decide how long it keeps texts and whether it trains with them; free tiers often do.

## To others

| Who | What | When |
|---|---|---|
| Razorpay, from the browser | Name, email address, plan and price. It asks for the mobile number and for card, bank or UPI details itself | Somebody presses Pay |
| Razorpay, from the server | The price and the number of the order. Afterwards the server only asks for the state of the payment | Somebody presses Pay, and until the payment is found |
| Your mail server | The email address, and a link that works once | Somebody asks for a new password |

Razorpay [shows you](https://razorpay.com/docs/api/payments/entity/) the mobile number, the email address and how somebody paid: the UPI ID, the bank, or the name and the last four digits of a card. It never
shows a whole card number, its code or a PIN. The server receives the same with the state of a payment, keeps its number and forgets the rest.

The website loads its fonts, pictures and code from your own server, counts no visits, and has no advertising. Its only cookies are the two of the session. The script of Razorpay is
loaded when somebody pays, and the content security policy allows no other.

## On your server

| Data | How long |
|---|---|
| Name, email address, password (Argon2id), settings | Until the account is deleted |
| Conversations | Until the owner deletes them, or for as many days as an administrator sets (System Configuration, Conversations) |
| Pictures | Gone after the answer. With "Keep pictures", 7 days at first |
| Sound and text of meetings | Never stored |
| Usage records: time, model, tokens, cost, kind | Always. No content |
| Orders | Always, with the number of the payment. No card or bank data |
| Plans, extras and what was used of them | Until the account is deleted |
| Sessions: network address and browser | 30 days after they end, or until the account is deleted |
| Audit log: sign-ins, orders, and changes by administrators | Always. No content. Failed sign-ins with an address that has no account: 30 days |
| Logs | Identifiers and times. No content. The web server also notes network addresses. With Docker at most 30 MB for each part, then they are overwritten |

**When somebody deletes their account**, conversations, pictures, sessions, plans, extras and counters are deleted. The account itself becomes an empty shell named "Deleted account", so that
orders, usage figures and the audit log still fit together: name, email address and network addresses are taken out of all of them.

Backups of the database keep deleted data until they expire.

## On the user's computer

| Data | Where |
|---|---|
| Session | The browser's extension storage, or Windows Credential Manager |
| Settings | The same storage, or `settings.json`. Nothing secret |
| Captured pictures and transcripts | Memory only, until sent, cleared or closed |

Neither client writes pictures, sound or texts to disk. The clipboard is read when you press Paste, and for a moment when a shortcut finds no other way to the
selected text. Nothing runs in the background except what is visible: the tray icon, and the bar while listening.

## Stopping and clearing

| You want to | Do this |
|---|---|
| Stop an answer | Stop, or the shortcut |
| Stop hearing for a moment, or for good | Pause or Stop in the bar |
| Forget a meeting | The bin above the transcript |
| Delete conversations or pictures | Conversations; Settings |
| Delete the whole account | The website: Your account, Settings |
| Remove what is on this computer | Sign out |
| Stop AI for everybody | An administrator: "Turn off AI" |
