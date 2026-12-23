# Coding intelligence

What happens to a problem, a piece of code or an error message between the panel and the answer. Why code is never run is
explained in [code-execution-security.md](code-execution-security.md).

## What a user can do

Code mode has a programming language and a choice of who the answer is explained for: any level, beginners, interviews or experts. Both are
remembered with the account, as are the style of the code and whether code or explanation comes first (Settings, Code). The language is not asked for while code or an error is attached, because that has one already.

| Action | The model is asked for |
|---|---|
| Solve | A complete solution under twelve headings, listed below |
| Only the code | One code block and nothing else |
| Explain | Purpose, flow, algorithm and data structures, time and memory; for database queries and framework code also what those do with it |
| Fix | Problem, root cause, affected code, correction, corrected code, why it works, more test cases. If the cause cannot be seen, what is missing instead of a guess |
| Optimize | What limits the current version, a better one, and why it gives the same results |
| Review | Defects with severity, place and a fix, kept apart from optional improvements. It never calls code secure |
| Test cases | A table of cases and what each verifies, then test code, marked "Not executed" |
| Send | An answer to the typed question |

**Solve** uses these headings: Problem, Key observations, Brute force, Optimized approach, Algorithm, Code, Important lines, Time
complexity, Space complexity, Edge cases, Walkthrough, Test cases. Brute force is left out when it teaches nothing. The
instruction forbids placeholders such as "implement the rest here".

The text comes from typing, pasting, or a selection on the page. An error message pasted after the code is sent along
with it, whatever the action. Under an answer that contains a program, Explain, Optimize, Review, Test cases and "Fix an error" work on that program.

## From a picture

1. Capture part of the page, or choose or paste a picture.
2. "Read the text" copies code, a problem or an error. "Describe the diagram" turns a flowchart or class diagram into words.
3. The result appears in a field. **The user checks and corrects it.** Nothing goes on by itself.
4. "Use this text" makes it the problem, and all actions above work with it.

Reading uses the `IMAGE` route and is not saved as a conversation. It is recorded as usage. Without a model for pictures,
the buttons for them are not shown.

## Models

Coding has its own route, `CODING`, with a primary model and up to four fallbacks, chosen under Model Routing. Capabilities, retry, fallback,
budget, streaming, history and cost work as for text: [AI orchestration](../architecture/ai-orchestration.md).

An administrator changes these under System Configuration, Code:

| Setting | At first | Meaning |
|---|---|---|
| `coding_languages` | Java, Python, C, C++, JavaScript, TypeScript, SQL, Go | What people can choose, up to 40. The first is chosen at the start |
| `coding_max_output_tokens` | 4,096 | Longest answer. A model with a lower limit keeps its own |
| `coding_instruction` | Empty | Your own rules, added to every coding template |

The templates themselves are in `app/ai/prompts/code.py`; see [prompt templates](../text-intelligence/prompt-templates.md).
An added language needs no code. Without a parser for it, its code is not checked.

If an answer reaches the longest length, the panel says that it was cut off.

## API

| Endpoint | Actions |
|---|---|
| `POST /answer/code` | `SOLVE` (also without an action), `ASK`, `EXPLAIN`, `OPTIMIZE` |
| `POST /answer/code/debug` | Needs `source`, `error_output` or `message` |
| `POST /answer/code/review` | Needs `source` or `message` |
| `POST /answer/code/test-cases` | Needs `source` or `message` |

```json
{
  "action": "SOLVE",
  "message": "Return the indices of the two numbers that add up to a target.",
  "source": null,
  "language": "Java",
  "error_output": "",
  "level": "BEGINNER",
  "code_only": false,
  "conversation_id": null,
  "stream": false
}
```

- `source` is `{"kind": "CODE", "text": "…"}`; the kinds `SELECTION`, `PASTED` and `PAGE` work too.
- `language` must be in the configured list. Without it, the user's preference counts, then the first of the list.
- `error_output` is the message of a compiler, a failed run or a test. All four endpoints accept it.
- `level` is `BEGINNER`, `INTERVIEW`, `ADVANCED` or null.
- The answer has `code_checks`, one for each code block: `language`, `status` (`SYNTAX_OK`, `SYNTAX_ERROR`, `NOT_CHECKED`), `line` and
  `is_incomplete`.

## Usage

Every request is recorded with user, action, language, provider, model, tokens, time, cost and `code_check`, the result of the
syntax check. Usage & Billing shows them and filters by action.

## Quality

A correct syntax does not mean a correct program, and the quality of an answer depends on the model. What was tried with a real model is in
the [phase report](../PHASE_COMPLETION_REPORT.md).
