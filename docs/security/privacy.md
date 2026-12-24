# What goes where

Nothing is sent before the user does something: presses Send, an action or a shortcut, or starts listening.

## To the AI provider

Requests go from your server to the provider of the model that an administrator chose. They contain:

| When you | The provider receives |
|---|---|
| Ask | The question, earlier messages of this conversation or notes about them, and the administrator's instruction |
| Work with selected text | The text. From a web page also the paragraphs around it, its title and address; "Show all that is sent" shows them |
| Send a page | The text of the page, which you can read first |
| Send a picture | The picture, written again without location and camera details |
| Work with code | The code, the error message and your preferred language |
| Ask for a suggestion in a meeting | The question, up to 8,000 characters said before it, and your note. Never sound |
| Upload your resume under Settings | Its text, once, without e-mail addresses, phone numbers and links. A name in it is sent. The file is not stored |
| Ask anything afterwards, except for translating, rewriting and summarizing | Also your field and what answers know about you, as Settings shows it. Remove takes both away |

**Never:** the name of your account, your email address or account number, your password, provider keys of others, the clipboard, sound, or anything from other conversations.
The provider sees the address of your server, not yours. Its own rules decide how long it keeps texts and whether it trains with them; free tiers often do.

## On your server

| Data | How long |
|---|---|
| Conversations | Until the owner deletes them, or for as many days as an administrator sets (System Configuration, Conversations) |
| Pictures | Gone after the answer. With "Keep pictures", 7 days at first |
| Sound and text of meetings | Never stored |
| Usage records: time, model, tokens, cost, kind | Always. No content |
| Plans, orders and what was used of them | Always. No card or bank data: people pay outside Party |
| Audit log: sign-ins and changes by administrators | Always. No content |
| Logs | Identifiers and times. No content |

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
| Remove what is on this computer | Sign out |
| Stop AI for everybody | An administrator: "Turn off AI" |
