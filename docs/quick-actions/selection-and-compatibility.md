# Selected text and compatibility

How the Windows application gets the text you have selected, and in which programs it can. Nothing is read before you press a shortcut.

## The three ways, in this order

1. **UI Automation**, the interface of Windows for screen readers. It gives the selection without touching anything.
2. **The text box itself**, for the plain boxes of older programs that do not take part in UI Automation.
3. **Copying**, when "Copy when there is no other way" is on. Party presses Ctrl+C for you, reads the text, and puts back what was
   on the clipboard, in all formats it can copy. If something else arrives on the clipboard meanwhile, that stays.

The clipboard is opened only in step 3 and when you press Paste. It is never watched. Windows' own clipboard history (Win+V), when it is on,
notes the copy of step 3; switch the option off if you do not want that.

Never done:

| Case | Instead |
|---|---|
| Password fields | Refused with a message |
| Ctrl+C in a terminal, where it would end the running program | Step 3 is left out |
| Programs that run as administrator | Windows keeps them apart from normal programs. The message says to copy and paste |
| A locked screen | No keys are sent |
| Ctrl+C is a shortcut of Party itself | Party gives it back to Windows while it copies |

At most 50,000 characters are taken.

## Compatibility

There is no method that works in every program. **Tested** means an automated test read a real selection there. **Expected** means the program
documents the interface that is used, but it has not been tried with Party.

| Program | Way | State |
|---|---|---|
| Web pages in Chromium, through the extension | Selection of the page | **Tested** |
| Web pages in Edge, through the extension | Selection of the page | **Tested** |
| Plain text boxes of Windows programs (`Edit`) | Text box | **Tested** |
| Rich text boxes of Windows programs (`RichEdit`) | UI Automation | **Tested** |
| Password boxes | Refused | **Tested** |
| Notepad, WordPad | UI Automation | Expected |
| Word, Outlook | UI Automation | Expected |
| Excel, PowerPoint | Text while a cell or box is edited; otherwise copying | Expected |
| Chrome, Edge, Firefox without the extension | UI Automation, else copying | Expected |
| PDF in Edge or Chrome | Copying. In the extension a shortcut cannot read the browser's PDF viewer: the box says so when Chrome calls the shortcut there, and a captured area is answered, both **tested** in Chromium without a key pressed and without text selected in the PDF. Its right-click menu is expected to answer too: a test ran what the menu calls, and nobody pressed Chrome's own menu on a PDF | Expected |
| Adobe Acrobat Reader | UI Automation or copying, unless the document forbids it | Expected |
| VS Code and other Electron programs | Copying. VS Code copies the whole line when nothing is selected | Expected |
| JetBrains programs | Copying | Expected |
| Windows Terminal, Command Prompt | UI Automation only | Expected |

**Not supported**

| Program | Reason | What to do |
|---|---|---|
| Programs run as administrator | Windows blocks access | Copy, then Paste under Text |
| Terminals that offer no UI Automation (mintty, PuTTY, the terminal in VS Code) | Ctrl+C would stop a program | Copy, then Paste |
| Remote desktops and virtual machines | The text is on the other computer | Copy, if the clipboard is shared |
| Games, scanned PDFs, pictures, videos | There is no text | Capture part of the screen |
| Programs that forbid copying | Party does not work around it | None |

Step 3 itself was tested with a real clipboard that belongs to the test. The key press in it has not been tested end to end, because that needs the
visible screen: see the [phase report](../PHASE_COMPLETION_REPORT.md#phase-10-shortcuts-and-quick-actions).
