# How a question is understood

"Answer" takes any text and finds out what it is, so that a one-mark question gets one line and a programming problem gets a program.

## Kinds

| Kind | Answer |
|---|---|
| Short fact | One or two sentences |
| One mark | The answer only |
| Two marks | A short explanation or two points |
| Five marks | A definition, about five explained points and an example; 150 to 250 words |
| Ten marks | Headings, key points, examples, a conclusion; 400 to 600 words |
| Mathematics, Reasoning | Step by step, with the result marked |
| Program, SQL query | Problem, approach, algorithm, full code, explanation, complexity, edge cases |
| Code to fix, Code to explain | As in [Coding](../coding-intelligence/coding-engine.md) |
| Summary, Translation | As in [Text](../text-intelligence/text-processing.md) |
| General answer | The answer first, then as much as it needs |

The kind stands under the answer. Choosing another one answers the same question again in that form.

## Finding the kind

1. **The form of the text** (`app/ai/question_form.py`). Many signs add up: marks, answer options, formulas, number series, headings such as Input
   and Constraints, error traces, whether the lines are code and whether a parser accepts them, the script and the commonest words of the language.
   Single words never decide alone. This takes 0.1 ms for a short question, 13 ms for 5,000 characters, and costs nothing.
2. **A model**, only when the form does not decide. It is asked for one word through the normal routing for text, with the same budget and records
   (category `CLASSIFY`), and gets 8 seconds. An administrator can switch it off (System Configuration, "Ask the model what kind a question is").
3. **The best guess** from step 1, when the model fails or is switched off.

The kind chooses one of the requests the assistant already had: text kinds use the `GENERAL_TEXT` route, code kinds the `CODING` route.

**Measured.** On the 36 labelled samples it was built with, the form gives the expected kind every time. On 20 other texts it decided 16, all
correctly, and left 4 to the model. The samples are short and in English; this shows the method works and is no measure for your material. How well a real model does step 2
has not been measured.

## Programming language

For a program: the language chosen for this answer, else the one the text asks for (unless "Use the language a question asks for" is off), else the
preferred one from Settings, else the first the administrator offers. Settings, Code also has:

| Setting | Choices |
|---|---|
| Level of explanation | Any level, beginners, interviews, experts |
| Style of the code | The model's choice, clear names with few comments, commented step by step, or as short as is readable |
| Order of the answer | The model's choice, code first or explanation first |

They are stored with the account and used by the extension and the Windows application.

## API

```json
POST /answer/auto
{"source": {"kind": "SELECTION", "text": "Define osmosis. (1 mark)"}, "message": "", "kind": null, "language": null, "stream": false}
```

`kind` null lets the server find out; `message` is what the user adds. The answer, and the `start` event of a stream, contain `kind`.
`POST /conversations/{id}/regenerate` accepts `kind`, `language` and `response_style` to answer the last question differently.
