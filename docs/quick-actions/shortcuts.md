# Shortcuts and the quick panel

Select a question anywhere, press a shortcut, and the answer appears in a small panel. The Windows application and the browser
extension each have shortcuts of their own and do not need one another.

## In every program (Windows application)

They are **off until you turn them on** under Shortcuts, because Windows then takes these keys away from all other programs.

| Action | Keys at first |
|---|---|
| Answer the selected question | Ctrl+Shift+A |
| Explain, Summarize, Rewrite, Translate the selected text | Ctrl+Shift+E, S, R, T |
| Write a program, Find the problem in the selected code | None |
| Capture part of the screen | Ctrl+Shift+I |
| Explain the captured picture | None |
| Ask in the quick panel | Ctrl+Shift+Space |
| Hide the quick panel, show it again | Ctrl+Shift+H, Ctrl+Shift+U |
| Stop the answer | Esc, only while an answer is being written |
| New conversation in the quick panel | None |

Every action can get other keys or be switched off. **Try the shortcuts** shows a tick for each one you press and does nothing else.
**Reset all keys** restores the table above. Everything is kept in the settings file of the program.

What happens with keys that cannot be used:

| Case | Result |
|---|---|
| No Ctrl or Alt, except for function keys and Esc for stopping | Refused, with the reason |
| Combinations with the Windows key, F12, and what Windows needs, such as Ctrl+Alt+Del or Alt+F4 | Refused |
| Keys of another action | Refused, and the other action is named |
| Keys that another program has registered | Windows refuses them. The row says so and the others keep working |
| Keys that browsers or Office use, such as Ctrl+Shift+T | Accepted. A note says what they do elsewhere |

QuickAssist asks Windows for exactly these combinations (`RegisterHotKey`). It installs no keyboard hook, so it cannot see any other key.

## In the browser (extension)

| Command | Keys at first |
|---|---|
| Open the assistant | Alt+Space |
| Capture part of the page | Alt+Shift+S |
| Ask about the selected text | Alt+Shift+Q |
| Open coding mode | Alt+Shift+K |
| Answer, Explain, Summarize, Rewrite, Translate the selection; write a program; find the problem; explain the picture; show or hide the panel; stop; new conversation | None |

Chrome gives keys to at most four commands of an extension, so the others start without. Set and change them in
`chrome://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`); Settings, Shortcuts opens that page. Chrome itself refuses duplicates.

When both the application and the extension are used, keep the application's keys different from those of the browser.

## The quick panel

A window of 420 by 600 pixels, resizable down to 320 by 240, that remembers its place. It appears without taking the keyboard from
the program you work in, and it has its own name and icon in the taskbar.

| Control | Effect |
|---|---|
| Kind, length and language under the answer | Answers again as chosen, for example as ten marks or in Python |
| Copy, answer again, stop | As in the main window |
| Pin | Stays in front of other windows. Off at first |
| Open in the main window | The same conversation, with everything around it |
| Close | Hides it. The show shortcut and the tray icon bring it back with its content |

It is an ordinary window: it can be seen in screen sharing and recordings like any other.
