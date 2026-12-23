# Permissions

What Chrome allows the extension to do, and why it needs it.

| Permission | Used for |
|---|---|
| `activeTab` | Reading the selection, or capturing part of the page, in the tab where you just clicked the icon, a menu entry or a shortcut. It ends when you leave the page |
| `scripting` | Running the script that reads the selection or lets you choose an area |
| `sidePanel` | The side panel |
| `contextMenus` | The entries in the right-click menu |
| `storage` | Server address, session and shortcuts and preferences of the bar on selected text |
| Access to the backend's address | Requests to your QuickAssist server. It is the only site in `host_permissions` |

The commands that can get [shortcuts](../quick-actions/shortcuts.md#in-the-browser-extension) need no permission of their own.

Chrome shows no warning about reading your websites at installation, because the extension cannot.

## Asked for later, by your choice

| Permission | When |
|---|---|
| One site, or all sites | You turn on answers beside selected text, in the panel or under Settings. The bar and your own shortcuts have to be there before you click anything, so `activeTab` is not enough. Without this, the right-click menu, Chrome's shortcuts and the toolbar icon still work with selected text |
| Another server's address | You change the server under Settings |
| `tabCapture` | You start listening to a [meeting](../meetings/meeting-assistant.md) in a tab. Chrome's text for it is broad ("Read and change all your data on all websites"), because sound can come from any site. QuickAssist uses it for the sound of the tab where you pressed the icon, and only while the bar "Listening" is shown |
| Microphone | You choose to have your own voice in the transcript. Chrome asks in a tab of its own, because it cannot ask in a side panel |

Chrome asks each time, and you can take it back under Settings or in `chrome://extensions`.

## Not requested

`tabs`, `history`, `cookies`, `webRequest`, `clipboardRead`, `desktopCapture` and `<all_urls>` at installation.
Because `tabs` is missing, the extension does not know the address of a page it has no access to.
