# Text intelligence

What happens to a text between the page and the answer. The wording of the instructions is in
[prompt-templates.md](prompt-templates.md).

## What a user can do

Text mode in the side panel works on selected text, on the whole page, on pasted text, or on what was typed:

| Group | Actions |
|---|---|
| Understand | Explain, Summarize, Key points, Notes, Explain by example (technical documentation), Explain the error, Explain the page |
| Write | Improve, Fix grammar, Rewrite, Simplify, Expand, Translate |
| Ask | Any question about the text, or without one |
| Answer | The text is itself a question or exercise: [how it is understood](../quick-actions/question-kinds.md) |

The panel puts a few actions first. It picks them from the look of the text (an error message, code, a letter, a page) with
rules in `shared/text-actions.ts`. This happens in the browser; nothing is sent to find out.

Under Settings, Answers, each user chooses concise, balanced or detailed answers and the language for translations.
Both are stored with the account.

## Reading a page

Nothing is read in advance. Pressing **Selection** or **This page** runs one function inside the page
(`shared/page.ts`), which reads and changes nothing.

**Selection** takes the text, the title and the address of the page. For a selection of up to 1,500 characters it also takes the
paragraph it is in and the ones before and after, so that a single word can be explained in its context. Password fields
are never read.

**This page** takes the readable text:

1. It starts from the longest `main` or `article`, or from the whole body when the page marks none.
2. It leaves out navigation, headers and footers of the site, sidebars, forms, dialogs, scripts, hidden elements, lists that
   are mostly links, and elements named like cookie banners, sharing buttons, advertisements or comments.
3. It keeps the structure: headings as `#`, lists as `-`, tables as rows, code as code.
4. It leaves out a paragraph that has already appeared.
5. It stops at the server's limit (`max_context_chars`, at first 20,000 characters), between two words.

**The user sees it first.** The text stays in the panel until an action is pressed, and "Show all that is sent" opens
everything that will leave the browser, with the title, the address and the surrounding paragraphs. A text that is
too long says how much of it will be sent.

Limits: text inside frames, images, canvas and closed shadow roots is not read. Pages without meaningful markup may
keep some boilerplate.

## Fitting the model

`app/ai/context.py` builds the request within `max_context_tokens` and the model's own window:

- The instruction and the question always go in. An attached text that is still too long loses its end, and the answer says so
  (`source_shortened`).
- The newest messages of the conversation follow until the room is used up.
- When messages no longer fit, the oldest are turned into notes in the background, after the answer. The notes take their
  place in later requests. This is an AI request of its own with the category `HISTORY_SUMMARY`; an administrator
  can turn it off (`summarize_history`). The messages themselves stay in the conversation.

## Usage

Every request is recorded with user, conversation, kind (`GENERAL_TEXT` and the action), template version, provider, model,
tokens, time, cost and result. Usage & Billing shows the kinds and can filter by them. The text is not part of it.

## API

`POST /answer/text` with `action`, `source`, `target_language` and `response_style`:

```json
{
  "action": "SUMMARIZE",
  "message": "",
  "source": {"kind": "SELECTION", "text": "…", "title": "…", "url": "https://…", "surrounding": "…"}
}
```

`source.kind` is `SELECTION`, `PAGE` or `PASTED`. Without a source the action works on `message`. With one, `message` is the
user's own addition.
