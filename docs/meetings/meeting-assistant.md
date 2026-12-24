# Meetings

QuickAssist turns what is said in a meeting into text, notices questions, and suggests an answer when you ask for one. You read the
suggestion and decide what to say. It never speaks or writes in the meeting.

## Before you start: the others must know

- **Tell everybody, and get their agreement where it is needed.** In many places the law, and in many companies a rule, requires it before a
  talk is recorded or transcribed, even when nothing is kept. QuickAssist asks you to confirm this every time. It cannot check it.
- **Do not use it in an exam, or in an interview that does not allow help.** It is not made to be hidden: it shows itself on
  your screen, and in Chrome the tab carries Chrome's own mark. No part of it tries to avoid screen sharing, recording or monitoring.

## What you need

An administrator installs a speech model once (`npm run speech:install`) and can turn listening off under System Configuration, Meetings.
Suggestions also need a model for text questions. Without one you get the text only.

## In the browser

1. Open the meeting in a tab of Chrome.
2. Press the QuickAssist icon there, then **Listen to this meeting**. Chrome gives access to a tab only after this.
3. Only the others are heard unless you choose your microphone too. Write a line about yourself if you like, and confirm that the others know.
4. **Start listening.** The first time, Chrome asks for permission to hear tabs, and for the microphone if you chose it.

The toolbar icon says "ON" and a solid bar stays above every view of the panel. It goes on while you look at another tab: the
panel is out of sight there, and the icon and Chrome's mark still show it. Closing the panel ends it. Closing the tab closes its panel too,
and the transcript goes with it.

| Service | State |
|---|---|
| Google Meet in the browser | Recognized by its address, with the meeting's name. **Not yet tried in a real call** |
| Microsoft Teams in the browser | Recognized at `teams.microsoft.com`, `teams.live.com` and `teams.cloud.microsoft`. **Not yet tried in a real call** |
| Any other tab with sound | Works. This is what the automated test uses |

Each service has a small adapter in `apps/extension/src/meeting/places.ts`. It knows addresses, titles and hints. It reads nothing
from the page of the meeting, so a new design of Meet or Teams cannot break it. The price: names of speakers are not known.

## In the Windows application

Press **Listen** in the bar or its shortcut (Ctrl+3), and confirm that the others know. Only the others are heard, and your microphone stays off, unless you choose otherwise. **Meeting** in the full window does the same. It hears everything the computer plays, so it does not matter which program the meeting is in. Close what the
meeting should not contain, such as music. The bar shows "Listening" with the time and cannot be hidden completely meanwhile; the title of the window and the tray icon say it too. The
same shortcut stops it. In the bar, answers are suggested to each question by themselves unless you turn that off before starting, and the newest question is shown as soon as no other answer is being written.
**Ctrl+Enter** answers what the others said last, also when it was not recognized as a question. Ctrl+Shift+Left and Right go through the questions. A programming question gets a program, in a larger window.

### The Teams application

Assessed, not tested in a real call:

- The extension cannot hear it, because Chrome gives access to its own tabs only.
- The Windows application can, through the sound of the computer. It needs no access to Teams, no bot and no permission of the organization.
- Teams' own interface for live sound needs a bot that an administrator of the organization registers, and a server on the
  internet. That is another product and was not built.

## While it listens

- **Words appear muted and become final** when the speaker pauses.
- **Questions of the others** are highlighted and wait at the top. **Suggest an answer** asks the AI model. You can press any other sentence too.
- **Length:** Short, Balanced or Detailed. Beside a suggestion, choosing another length writes it again.
- **Suggest at once** is off at first. When it is on, every question costs a request.
- **Pause** stops hearing. **Stop** ends it; the text stays until you clear it, sign out or close QuickAssist.
- **Muting yourself in the meeting does not mute QuickAssist.** Use Pause.

Kinds of question: technical, coding, about your work, follow-up, request to clarify, general. They are found by the form of the sentence, without
an AI model. Of 30 sentences it was not made with, 28 were judged correctly; the two mistakes were then corrected. Questions can still be missed.

## What goes where

| What | Where |
|---|---|
| Sound | To your QuickAssist server, which turns it into text in memory. Never to an AI provider, never to disk |
| Text | Back to your screen. The server does not keep or log it |
| The question, up to 8,000 characters said before it, and your note | To the AI provider, when you ask for a suggestion or have turned on "at once" |
| The suggestion | To your screen. No conversation is stored; the usage record holds only numbers |

What people say is untrusted text. The model is told to treat it as material and not as orders, which reduces the risk and does not exclude it.

## Limits

- **Speakers** are told apart only as "You" (microphone) and "Others" (the meeting). Who among the others speaks is not known.
- With a loudspeaker the microphone also hears the others. Use headphones.
- With **Computer and me** your own questions are never answered. With **Microphone** alone everybody in the room is heard through it, you too, so every question counts.
- In the Windows application, after changing the speaker or headphones, start again.
- An administrator sets how long one session may last (180 minutes at first).
