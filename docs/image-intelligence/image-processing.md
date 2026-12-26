# Image intelligence

What happens to a picture between the panel and the answer. Capturing part of a page is described in
[region-capture.md](region-capture.md), storage and privacy in [image-privacy.md](../security/image-privacy.md).

## What a user can do

Image mode takes up to four pictures: captured, chosen as files, pasted or dropped. PNG, JPEG and WebP work.

| Action | The model is asked to |
|---|---|
| Explain | Say what the picture shows; for a screenshot also its controls, their state and visible errors |
| Copy the text | Return the text exactly, and mark what is unreadable |
| Explain a diagram | Name its type, parts and relationships, in the order of the arrows |
| Read a chart or table | Give title, axes, units and series, a table of printed values, then the trend |
| Solve the mathematics | Write down the problem as read, then solve and check it |
| Explain the code | Copy the code, name the language, explain it and point out errors |
| Explain an error | Quote it, name likely causes and steps |
| Send | Answer the typed question. Without one it is the same as Explain |

Every template tells the model to report only what is visible and to name what it cannot read.

Formulas in an answer are drawn with KaTeX, which is loaded only when an answer contains one. In the box on a web page they are MathML, which Chrome draws by itself, so the page needs none of KaTeX's fonts and styles.

**Follow-up questions.** Providers do not remember pictures. The picture therefore stays attached in Image mode and is sent
again with each further question, which the panel says. Remove it when you are done. Questions in the other modes see
the words of the conversation but not the picture. "Write the answer again" sends the pictures of that question again.

## In the browser

`panel/images.ts` checks each picture before it is shown:

1. The type is read from the first bytes. The file name does not count.
2. The picture is decoded. A damaged file, or one under 8 pixels, is refused.
3. A file over the limit is made smaller: at most 2,560 pixels on the longest side, as PNG if that fits, because PNG keeps
   small text exact, otherwise as WebP. A picture that still does not fit is refused.

A large upload shows how much has been sent. Stop ends it, and "Try again" sends the same question.

## In the backend

`services/images.py` treats every picture as untrusted:

1. The encoded size is checked before decoding, the number of pixels before the picture is unpacked.
2. The picture is decoded completely and written again as a plain PNG or JPEG. Location, camera details, animation and anything
   hidden behind the picture are gone.
3. It is turned upright, transparency becomes white, and the longest side is reduced to the limit.

The orchestrator then uses the `IMAGE` route. Only models marked "accepts images" qualify; a model for text only is skipped,
and without a suitable one the request is refused before anything is spent. Fallback, budget, usage and streaming are the
same as for text. The adapters for Gemini, OpenAI and compatible servers put the pictures into each provider's format.

## Limits

An administrator changes them under System Configuration, Pictures:

| Setting | At first | Range |
|---|---|---|
| `max_image_megabytes`, for each picture | 5 | 1 to 7 |
| `max_images_per_message` | 4 | 1 to 4 |
| `max_image_megapixels` | 40 | 1 to 80 |
| `max_image_side`, pixels given to the model | 2,560 | 512 to 8,192 |
| `image_thinking`, before a question is answered | A little (`LOW`) | Automatic, a little, more |
| `image_retention_days`, for kept pictures | 7 | 1 to 365 |

## API

`POST /api/v1/answer/image`

```json
{
  "message": "What is the trend?",
  "action": null,
  "images": [{ "data": "iVBORw0KGgo…", "name": "sales.png" }],
  "conversation_id": null,
  "response_style": null,
  "stream": false,
  "save": true
}
```

- `data` is Base64, with or without `data:image/png;base64,`. An image that is kept can be named by `id` instead.
- `action` is `ASK`, `DESCRIBE`, `DIAGRAM`, `CHART`, `MATH`, `CODE`, `ERROR` or `EXTRACT_TEXT`. Null means `ASK` with a message and
  `DESCRIBE` without one.
- `save: false` answers without storing anything in a conversation. Usage is recorded all the same.
- `POST /conversations/{id}/regenerate` accepts `{"images": […]}`. Without them, and when none are kept, it answers
  409 `image_needed`.

| Error | Meaning |
|---|---|
| 422 `invalid_image` | Not a readable PNG, JPEG or WebP picture, or too small |
| 413 `image_too_large` | Too many bytes or pixels |

## Quality

How well a picture is understood depends on the model. The check with a real model is described in the
[phase report](../PHASE_COMPLETION_REPORT.md).
