# Permissions

What Chrome allows the extension to do, and why it needs it.

| Permission | Used for |
|---|---|
| Every site, `<all_urls>` | The shortcuts and the bar on selected text, on every page from installation. They have to be there before you press anything, so `activeTab` is not enough. Chrome calls it "Read and change all your data on all websites"; what Party actually reads is below |
| `activeTab` | Reading the selection, or capturing the page, in the tab where you just clicked the icon, a menu entry or a shortcut, also where answers under selected text are off or the site is hidden |
| `scripting` | Running the scripts that read the selection, answer on the page, draw formulas or let you choose an area |
| `sidePanel` | The side panel |
| `contextMenus` | The entries in the right-click menu |
| `storage` | Server address, session, shortcuts and the preferences for answers under selected text |
| Access to the backend's address | Requests to your Party server |

The commands that can get [shortcuts](../quick-actions/shortcuts.md#in-the-browser-extension) need no permission of their own.

## What leaves a page

Nothing, until you press a shortcut, a button of the bar, an entry of the right-click menu or the Party icon. Then only the selected
text, the area you drew or the visible page goes to your Party server. Under Settings, answers under selected text can be switched off
or hidden on single sites; the right-click menu and the icon still work there.

## Asked for later, by your choice

| Permission | When |
|---|---|
| `tabCapture` | You start listening to a [meeting](../meetings/meeting-assistant.md) in a tab. Chrome's text for it is broad ("Read and change all your data on all websites"), because sound can come from any site. Party uses it for the sound of the tab where you pressed the icon, and only while the bar "Listening" is shown |
| Microphone | You choose to have your own voice in the transcript. Chrome asks in a tab of its own, because it cannot ask in a side panel |

Chrome asks each time, and you can take it back under Settings or in `chrome://extensions`.

## Not requested

`tabs`, `history`, `cookies`, `webRequest`, `clipboardRead` and `desktopCapture`.
Because `tabs` is missing, the extension sees the address of a page only where Chrome lets it in.
