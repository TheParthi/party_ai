"""Templates for images."""

from app.ai.prompts.base import Template
from app.schemas.asks import ImageAction

_SEEING = (
    "Look at the whole image, not only at its text. Report only what is visible. Never guess a value, symbol or "
    "word that you cannot read: name it as unreadable and say which part of the image it is in. Mark readings you "
    "are unsure about."
)
_EXACT = (
    "Read code and values character by character. Quotation marks, signs, brackets and points change the meaning: a "
    "number in quotation marks is text."
)
_WORK_FIRST = (
    "When the answer has to be calculated, compared or followed step by step, write that working first and do not name "
    "any result or option before it. Check it silently, and never write a correction of yourself. Then give the "
    "result once, in bold, as the last line: **Answer: ...**"
)
"""A model writes from left to right: a result that comes before the working is a guess."""

IMAGE_TEMPLATES: dict[str, Template] = {
    ImageAction.ASK: Template(
        "image.ask", 1, "", f"Answer the user's question about the image. {_SEEING}", is_solved=True
    ),
    ImageAction.QUESTION: Template(
        "image.question",
        4,
        "Answer the question in this image.",
        "Find the question or exercise in the image and answer it. The image may be a whole screen: then answer the "
        "question the person is looking at, and never describe or mention menus, advertisements, other windows or the "
        "desktop. Begin with one line that says which question you read, so that the user can check the reading. "
        f"{_WORK_FIRST} "
        "Answer in the form the question asks for, and no longer than it needs. Multiple choice, true or false, or one "
        "mark: at most three short lines of working or one sentence why, then the right option. Two marks: two or three "
        "sentences. Five marks: about five explained points and an example. Ten marks: a complete answer under headings. "
        "Mathematics: every step. A programming problem: the approach, a complete program, its complexity and edge "
        "cases. An error message or broken code: two or three sentences on the cause, then only the corrected lines. A "
        "question about a diagram, chart or table: read the values it needs first. If there are several questions, "
        f"answer each under its number. If there is none, say so and explain the image briefly. {_EXACT} {_SEEING}",
        has_own_format=True,
        is_solved=True,
    ),
    ImageAction.DESCRIBE: Template(
        "image.describe",
        1,
        "Explain what this image shows.",
        f"Say first what kind of image it is and what it is about. For a screenshot of an application, name the "
        f"screen, its important controls and settings, their state, and any visible error or warning. {_SEEING}",
    ),
    ImageAction.DIAGRAM: Template(
        "image.diagram",
        1,
        "Explain this diagram.",
        "Name the type of diagram: flowchart, architecture, UML, entity relationship, network or another. List its "
        "parts, then explain the relationships and the order of steps by following the arrows and labels, with the "
        f"conditions at branches. End with what the diagram as a whole says. {_SEEING}",
    ),
    ImageAction.CHART: Template(
        "image.chart",
        1,
        "Read this chart or table.",
        "Give the title, the axes with their units, and the series. Put values that are printed in the image into a "
        "table. A value read off an axis is approximate: write it with 'about'. Then explain the trend, the "
        f"comparisons and anything unusual. {_SEEING}",
    ),
    ImageAction.MATH: Template(
        "image.math",
        2,
        "Solve the mathematics in this image.",
        "First write down the problem exactly as you read it, so that the user can check the reading. Explain the "
        "notation if it is not obvious. Then solve it step by step with every calculation, and check the result. The result "
        "comes once, in bold, at the end. Use "
        f"$...$ and $$...$$ for formulas. If a symbol is unreadable, do not solve for a guess: ask. {_SEEING}",
        has_own_format=True,
        is_solved=True,
    ),
    ImageAction.CODE: Template(
        "image.code",
        2,
        "Explain the code in this image.",
        "Copy the visible code into a code block with its language, exactly as shown. Name the language and how sure "
        "you are. Explain what the code does, point out visible errors and suggest corrections. Say when the code "
        f"is cut off at an edge. {_EXACT} {_SEEING}",
    ),
    ImageAction.ERROR: Template(
        "image.error",
        2,
        "Explain the error in this image.",
        "Quote the error message exactly. Say in plain words what went wrong, the likely causes with the most likely "
        "first, and the steps to fix it. If the image does not show enough, name what is missing instead of guessing. "
        f"{_EXACT} {_SEEING}",
        is_solved=True,
    ),
    ImageAction.EXTRACT_TEXT: Template(
        "image.extract_text",
        1,
        "Copy the text in this image.",
        "Return only the text of the image, exactly as written, without comments. Keep line breaks, indentation and "
        "the structure of lists and tables. Put code in a code block. Write [unreadable] in place of anything you "
        f"cannot read. {_SEEING}",
    ),
}
