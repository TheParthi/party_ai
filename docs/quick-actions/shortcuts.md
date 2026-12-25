# Shortcuts and the bar

Select a question anywhere, press a shortcut, and the answer appears below the bar. The Windows application and the browser
extension each have shortcuts of their own and do not need one another.

## In every program (Windows application)

The first start asks whether to use them, because Windows then takes these keys away from all other programs. Turn them on or off at any
time under Settings, **Edit shortcuts**.

| Action | Keys at first |
|---|---|
| Hide or show | Ctrl+1 |
| Capture the whole screen and answer the question on it | Ctrl+2 |
| Capture a part of the screen: drag over it | Ctrl+Shift+2 |
| Listen, stop listening | Ctrl+3 |
| Hide or show the answer | Ctrl+4 |
| New conversation | Ctrl+5 |
| Move the bar | Ctrl+Alt+arrows. They can be held |
| Scroll the answer | Ctrl+Shift+Up, Down, only while an answer is open. They can be held |
| Earlier, later answer; while listening, the question before or after | Ctrl+Shift+Left, Right, only while an answer is open |
| Send the captured picture, or answer what the others said last | Ctrl+Enter, only while a picture waits or it listens |
| Answer the selected question | Ctrl+Shift+A |
| Explain, Summarize, Rewrite, Translate the selected text | Ctrl+Shift+E, S, R, T |
| Write a program, Find the problem in the selected code | None |
| Explain the captured picture | None |
| Ask a question | Ctrl+Shift+Space |
| Show again, pause listening | None |
| Stop the answer | Esc, only while an answer is being written |

Every action can get other keys or be switched off. **Try the shortcuts** shows a tick for each one you press and does nothing else.
**Reset all keys** restores the table above. Everything is kept in the settings file of the program.

What happens with keys that cannot be used:

| Case | Result |
|---|---|
| No Ctrl or Alt, except for function keys and Esc for stopping | Refused, with the reason |
| Combinations with the Windows key, F12, and what Windows needs, such as Ctrl+Alt+Del or Alt+F4 | Refused |
| Keys of another action | Refused, and the other action is named |
| Keys that another program has registered | Windows refuses them. The row says so and the others keep working |
| Keys that other programs use, such as Ctrl+1 to Ctrl+3 (tabs of the browser), Ctrl+J or Alt with a letter | Accepted. A note says what stops working elsewhere |

Letters, digits, marks such as the comma, function keys, Space, arrows and editing keys can all be chosen.

**A key that Party has does only that.** Windows gives it to Party and to no other program, also while it is held down. Two cases need care:
Ctrl+C may be a shortcut although Party sometimes copies a selection with it, so Party gives it back for that moment. And letting go of Alt after a
shortcut such as Alt+J could open the menu of the program in front; Party sends a key without a meaning in between, which prevents it. That last part has
only been tested up to the moment of sending, because it needs the visible screen.

Party asks Windows for exactly these combinations (`RegisterHotKey`). It installs no keyboard hook, so it cannot see any other key.

## In the browser (extension)

The shortcuts work on every site from installation. Select text on any page and press one. Selecting alone shows nothing. Under Settings,
**answers under selected text** can be switched off, or turned off on single sites. The answer opens below the text, in a wider box when it contains a program. Drag it by
its title. Alt+H hides it, also while it is being written, and brings it back; the cross or Esc closes it.

**Where the box goes.** Its left edge is that of the text. Without enough room below, it goes above the text; beside a text that is as high as the
window, such as a problem next to an editor, it takes the room beside it. It covers the text only when there is no room anywhere: less than 180 pixels above and below it and less than 440 pixels beside it. **Make bigger** in
its title puts it in the middle of the window at its largest size, and the same button puts it back. In a dialog of the page it is in front, and it stays when the page closes the dialog;
it stays in front of menus and banners of the page too. Formulas are drawn as formulas.

**In a PDF** Chrome does not tell an extension which text is selected, and the keys of Party are not heard while the PDF has the keyboard. The
right-click menu of the selected text answers it, and so does a captured area: the box that says this has a button **Capture part of the page**. The
same button is in the box whenever nothing was selected, for text that cannot be selected, such as a picture or the code in some editors.

**Show a bar when I select text**, in Settings, adds a bar with **Answer**, **Explain**, **Summarize**, **Code** and more under every selection. It is off at first.

| Action | Keys at first |
|---|---|
| Answer the selected question | Alt+A |
| Explain, Summarize, Translate, Rewrite the selected text | Alt+E, S, T, R |
| Write a program for the selected problem | Alt+C |
| Ask about the selected text in the panel | Alt+W |
| Answer the whole page as a picture: what is visible in the tab is captured and answered at once, nothing to draw | Alt+X |
| Answer a part of the page as a picture: drag over it, and the answer comes when you let go | Alt+Shift+X |
| Hide or show the answer on the page | Alt+H |
| Hide or show the panel | Alt+Q |
| Find the problem in the selected code, Open the Code tab, Explain the captured picture, Stop, New conversation | None |

Change any of them under **Settings, Shortcuts**: click the keys shown in the row, then press the new ones. Backspace removes them, Esc keeps the old ones.
**Reset all keys** restores the table. A combination needs Ctrl or Alt, or a function key; keys that Chrome or Windows keeps, and keys of another action, are refused with the reason.
Changes work at once in pages that are open. These keys work on every site where answers under selected text are on, and in the panel. They cannot work on Chrome's own pages or in the Web Store.

**A key that Party has does only that.** Neither the page nor Chrome reacts to it, also while it is held down, while you type in a field, and inside
frames of the page. Ctrl+P can therefore answer a question instead of printing; the settings say what you give up. Where answers under selected text are off,
the key does what it always did. Ctrl+T, Ctrl+N, Ctrl+W, Alt+F4 and a few more are refused, because Chrome and Windows never hand them over.

Chrome also has a list of its own for every extension, which works also where answers under selected text are off. It gives Party Alt+Space (open the panel), Alt+Shift+S (capture part of the page),
Alt+Shift+Q (ask about the selected text) and Alt+Shift+K (the Code tab) when they are free at installation. Only Chrome can change those: Settings, Shortcuts has a button that opens
`chrome://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`).

**The panel belongs to the tab where you opened it.** Other tabs have none until you open it there. Hide it with Alt+Q, the cross at its top, or **Hide the assistant** behind the toolbar icon.

When both the application and the extension are used, keep the application's keys different from those of the browser.

## The bar

The Windows application is a small bar at the middle of the upper edge of the screen. It stays in front of other windows and appears
without taking the keyboard from the program you work in. Drag it to another place and it stays there; **More settings**, **Back to the top** returns it.

| In the bar | Effect |
|---|---|
| "Waiting for input", "Picture ready", "Listening" | What it is doing. Pressing it opens or closes the menu |
| Capture | **Takes a picture of the whole screen you are using and sends it at once.** Nothing has to be chosen, and the answer opens below the bar. Everything visible on that screen is sent, except Party itself, so close what is private or take a part |
| Take a part, in the menu | Dims the screen. Drag over the question: letting go of the mouse sends it. A click takes the whole window under the mouse. Esc before that sends nothing. The keyboard returns to the program you were in |
| Send | Only when a picture waits: with **Answer captures at once** turned off in More settings, or after a capture in the answer window. **Add** then takes another one for the same question |
| Listen | Asks whether the others know, then shows what is said and suggests answers. See [meetings](../meetings/meeting-assistant.md) |

| In the menu | Content |
|---|---|
| Home | The four main actions with their keys, and all shortcuts |
| Settings | Light, dark or as Windows; opacity from 20 to 100 percent; language, kind of question, programming language; an additional prompt of up to 1,500 characters. **More settings**: answer captures at once, length, level, order, style of code, start with Windows, place of the bar |
| Plans | What your plan allows, what you have used of it, and **See plans**, which opens the prices on the website |
| Profile | Your account, the full window, deleting pictures and conversations, the server, signing out |
| The button at the right | Ends Party |

**The answer** opens in a window below the bar. It is larger when it contains a program, and each of the two sizes is remembered when you drag its corner. The line under
the answer takes a follow-up question about it; the plus sign beside it opens all ways to ask. Every capture and every selected question starts a new conversation.

**Hide / show** makes the bar and everything below it disappear, and brings it back as it was. An answer that is being written goes on
meanwhile. The icon near the clock does the same. While Party listens, a small sign with the time stays on the screen, so that nobody forgets it.

**It is an ordinary window.** Others see it when you share or record your screen, and it is listed under its own name in the Task Manager.
Nothing in it avoids recording, monitoring or exam software, and hiding it is only for a clear view.
