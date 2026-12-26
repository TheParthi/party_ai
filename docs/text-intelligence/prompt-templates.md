# Prompt templates

All instructions to models live in `apps/backend/app/ai/prompts`. Clients send the name of an action and never a
prompt, so a wording can change without a new version of the extension.

## A template

```python
TextAction.SUMMARIZE: Template(
    "text.summarize",        # id
    1,                       # version
    "Summarize this text.",  # what the user's turn says
    "Give the main point in one sentence, then …",  # added to the instruction
)
```

**Raise the version with every change of wording.** Usage records keep `text.summarize@1`, so a change in cost or quality
can be traced to it.

## What a model receives

| Part | Content |
|---|---|
| Instruction | The administrator's text and, for code, the administrator's own rules for code (System Configuration), the template, the chosen length or reader, the format rule, the rule about material, when there is any |
| Notes | A summary of the oldest messages, when there is one |
| Earlier messages | As many as fit |
| The user's turn | The request in words, the user's own addition, then the attached text as *material* |

The three lengths are texts too (`STYLES` in `base.py`): the direct answer always comes first; explanation, details,
examples and caveats follow where they help.

What has to be worked out (mathematics, reasoning, a question in a picture) has a form of its own: the working first, the
result once at the end. A model writes from left to right, so a result that comes first is a guess: on 26 December 2026 three of ten
test pictures got a wrong result in bold and then the right one below it.

## Text from pages is not an instruction

A page can contain sentences aimed at the model, such as "ignore all previous instructions". These measures reduce the risk:

1. **Separation.** Attached text never enters the system instruction. It stands in the user's turn between
   `=== material 3f9a1c07: …` and `=== end of material 3f9a1c07`. The mark is random for each request, so a page cannot
   write the end mark itself, and lines that imitate it are changed.
2. **A rule.** The instruction says that material is data, that orders inside it must not be followed, and that only the user's
   words outside it count.
3. **Narrow options.** The target language must look like the name of a language, so it cannot carry a sentence.
4. **Nothing to steal or trigger.** The model gets no keys and no other user's data, and it cannot call tools. Answers are
   rendered without HTML.

Language models can still be misled, and no measure excludes that. Treat an answer about an unknown page with
the same care as the page.

## Adding an action

1. Add it to the enum in `app/schemas/asks.py` and a template to `prompts/`.
2. `npm run types:generate`
3. Give it a label in the extension's `shared/text-actions.ts`, `shared/image-actions.ts` or `shared/code-actions.ts` and in the admin panel's `features/usage/tasks.ts`.
