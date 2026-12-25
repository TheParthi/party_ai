# Privacy of pictures

A screenshot can show more than its owner noticed. These rules keep it under the user's control.

| Rule | How |
|---|---|
| No capture in secret | A screenshot needs a selection that this extension started and an area the user has drawn. A page's script cannot start one |
| Only the chosen area leaves the service worker | The rest of the screenshot is dropped at once |
| Seen before it is sent | In the panel the picture can be enlarged, and no upload starts before Send or an action. After the shortcut the drawn area is sent when the mouse is let go, as the text above the page says |
| Not kept | The server drops pictures after the answer. The conversation keeps only name and size |
| Kept only on request | Settings, "Keep pictures with conversations". It is off at first and belongs to the account |
| Deleted on time | Kept pictures expire after the administrator's limit (7 days at first). An expired one cannot be read, and an hourly job deletes it |
| Deleted on request | One picture, all pictures, the conversation, or all conversations |
| Only the owner | `GET /images/{id}` answers 404 to everybody else, administrators included |
| Nothing hidden inside | Every picture is decoded and written again, without location, camera details or extra data |
| Not in logs | Logs hold sizes and identifiers. Request bodies are never logged |
| Not in the extension's storage | A captured picture passes through session storage, which is in memory, until the panel takes it or its answer on the page is complete. At the latest it goes with the tab |

## Protection of the server

- Only signed-in users can send the larger requests that pictures need (up to 40 MB, on three addresses: a question about pictures, the same question answered again, and a résumé, which its own address limits to 5 MB). Everything else stays at 256 KB.
- Pixels are counted before unpacking, and at most two pictures are unpacked at the same time, so a small file that
  unpacks to a huge picture does no harm.
- Only PNG, JPEG and WebP are decoded, chosen by content. SVG, which can carry scripts, is refused.
- Text inside a picture can try to instruct the model. The instruction says that it is material. As with web pages, this
  reduces the risk and does not exclude it.

## What remains

- **The provider receives the picture.** Its data policy applies, and free tiers may use pictures for training.
- **Kept pictures are not encrypted by the application.** They are in PostgreSQL, like conversations, and in its backups until those
  expire.
- The words of the answer stay in the conversation and may repeat what the picture showed.
