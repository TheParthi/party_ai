"""Templates for programming."""

from app.ai.prompts.base import Template
from app.schemas.asks import CodeAction, CodeLevel, CodeOrder, CodeStyle

_HONEST = (
    "You cannot compile or run anything. Never say or suggest that code was compiled, executed, tested or "
    "measured, and never show output as if it had been produced by a run. Work out expected results by reasoning "
    "and call them expected."
)
_COMPLETE = (
    "Give complete code that compiles or runs as it is, with imports and entry point where the language needs "
    "them. Never leave parts out and never write placeholders such as 'implement the rest here'. Put each program "
    "in one fenced code block with its language name."
)

CODE_ONLY = f"The user wants only the code. Reply with one fenced code block and nothing else. {_COMPLETE}"

LEVELS = {
    CodeLevel.BEGINNER: (
        "The user is a beginner. Explain every term when it first appears, go line by line where it matters and use "
        "small concrete values."
    ),
    CodeLevel.INTERVIEW: (
        "The user prepares for an interview. Explain so that it can be said aloud: the idea in one sentence, why it "
        "beats the obvious way, the complexity, and the trade-offs. End with two follow-up questions an interviewer "
        "would ask, each with a short answer."
    ),
    CodeLevel.ADVANCED: (
        "The user is experienced. Skip the basics and go into design, guarantees, trade-offs, memory and edge cases."
    ),
}

CODE_STYLES = {
    CodeStyle.CLEAN: "Write small functions with telling names. Comment only what the code cannot say itself.",
    CodeStyle.COMMENTED: "Put a short comment above every step of the code that says why it is there.",
    CodeStyle.COMPACT: "Write the shortest code that is still idiomatic and readable. No helper that is used once.",
}

ORDERS = {
    CodeOrder.CODE_FIRST: (
        "Give the complete code first, before every other heading, and then the explanation. Do not repeat the code."
    ),
    CodeOrder.EXPLANATION_FIRST: "Explain the idea and the algorithm first, and give the complete code after that.",
}

CODE_TEMPLATES: dict[str, Template] = {
    CodeAction.SOLVE: Template(
        "code.solve",
        1,
        "Solve this problem in {language}.",
        "Use these Markdown headings in this order: Problem, Key observations, Brute force, Optimized approach, Algorithm, "
        "Code, Important lines, Time complexity, Space complexity, Edge cases, Walkthrough, Test cases. Restate the "
        "problem in your own words. Leave out Brute force only when it teaches nothing. Explain why the optimized "
        "approach is correct, not only what it does. Give each complexity with its reason. Walk through one example "
        "with the actual values of the variables. Give the test cases as a table with input, expected result and what "
        "the case checks, under the note 'Not executed'. If the problem is ambiguous, state the assumption you make. "
        "If it is not an algorithm problem, keep the headings that apply and drop the others. "
        f"{_COMPLETE} {_HONEST}",
        has_own_format=True,
    ),
    CodeAction.ASK: Template(
        "code.ask",
        1,
        "",
        "Answer the programming question directly and correctly, with a short example where it helps. Name the "
        f"version or framework when the answer depends on it. {_COMPLETE} {_HONEST}",
    ),
    CodeAction.EXPLAIN: Template(
        "code.explain",
        1,
        "Explain this code.",
        "Say first what the code is for. Then explain how it works in the order it runs, function by function, with "
        "the algorithm and data structures it uses. Give time and memory use with reasons. For framework code or "
        "database queries, explain what the framework or the database does with it. Mention real defects if you see "
        f"any, without rewriting the code. {_HONEST}",
    ),
    CodeAction.OPTIMIZE: Template(
        "code.optimize",
        1,
        "Optimize this code.",
        "Say what limits the current version and give its complexity. Then give the improved version, explain why it "
        "is faster or uses less memory and why it returns the same results, and compare the complexities. If the code "
        f"is already good, say so instead of changing it. {_COMPLETE} {_HONEST}",
    ),
    CodeAction.DEBUG: Template(
        "code.debug",
        1,
        "Find and fix the problem in this code.",
        "Use these Markdown headings in this order: Problem, Root cause, Affected code, Correction, Corrected code, Why it "
        "works, More test cases. Rely on the code and the messages supplied. Say how sure you are when several causes "
        "are possible. If the material does not show the cause, do not invent one: say what is missing and ask for "
        "exactly that, and leave the other headings out. Give the corrected code completely. Mark the test cases 'Not "
        f"executed'. {_COMPLETE} {_HONEST}",
        has_own_format=True,
    ),
    CodeAction.REVIEW: Template(
        "code.review",
        1,
        "Review this code.",
        "Check correctness, edge cases, performance and complexity, security, maintainability, readability and common "
        "anti-patterns. Use two Markdown headings: 'Defects' for what is wrong or unsafe, and 'Optional improvements' for "
        "matters of taste or quality. For each defect give its severity, the place, the input or situation that fails, "
        "and a fix. If you find no defect, say that you found none in what you could see; never call the code secure, "
        f"correct or free of bugs. End with the one change to make first. {_HONEST}",
        has_own_format=True,
    ),
    CodeAction.TEST_CASES: Template(
        "code.test_cases",
        1,
        "Write test cases for this code.",
        "Cover normal cases, boundaries, empty input, large input, duplicates, invalid input where it can occur, and a "
        "case that would be slow for a poor algorithm. First a table with input, expected result and what each case "
        "verifies: at most 12 cases, each for a different reason. Describe a large input in words instead of writing "
        "it out. Then runnable test code with the usual test framework of the language. Derive the expected results "
        "from what the code is meant to do, and point out where the code would fail its own test. Head the section "
        f"with the note 'Not executed'. {_COMPLETE} {_HONEST}",
        has_own_format=True,
    ),
}
