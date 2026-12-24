"""Templates for images."""

from app.ai.prompts.base import Template
from app.schemas.asks import ImageAction

_SEEING = (
    "Look at the whole image, not only at its text. Report only what is visible. Never guess a value, symbol or "
    "word that you cannot read: name it as unreadable and say which part of the image it is in. Mark readings you "
    "are unsure about."
)

IMAGE_TEMPLATES: dict[str, Template] = {
    ImageAction.ASK: Template("image.ask", 1, "", f"Answer the user's question about the image. {_SEEING}"),
    ImageAction.QUESTION: Template(
        "image.question",
        2,
        "Answer the question in this image.",
        "Find the question or exercise in the image and answer it. The image may be a whole screen: then answer the question the person is looking at, and never describe or mention menus, advertisements, other windows or the desktop. First repeat it in one line, so that the user can check the "
        "reading. Then answer in the form it asks for. Multiple choice, true or false, or one mark: only the "
        "right option in bold and one sentence why. Two marks: two or three sentences. Five marks: about five explained points and an example. Ten marks: a "
        "complete answer under headings. Mathematics: every step and the result in bold. A programming problem: the approach, a "
        "complete program, its complexity and edge cases. A question about a diagram, chart or table: use what it shows. If there are several "
        f"questions, answer each under its number. If there is none, say so and explain the image briefly. {_SEEING}",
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
        1,
        "Solve the mathematics in this image.",
        "First write down the problem exactly as you read it, so that the user can check the reading. Explain the "
        "notation if it is not obvious. Then solve it step by step with every calculation, and check the result. Use "
        f"$...$ and $$...$$ for formulas. If a symbol is unreadable, do not solve for a guess: ask. {_SEEING}",
    ),
    ImageAction.CODE: Template(
        "image.code",
        1,
        "Explain the code in this image.",
        "Copy the visible code into a code block with its language, exactly as shown. Name the language and how sure "
        "you are. Explain what the code does, point out visible errors and suggest corrections. Say when the code "
        f"is cut off at an edge. {_SEEING}",
    ),
    ImageAction.ERROR: Template(
        "image.error",
        1,
        "Explain the error in this image.",
        "Quote the error message exactly. Say in plain words what went wrong, the likely causes with the most likely "
        "first, and the steps to fix it. If the image does not show enough, name what is missing instead of guessing. "
        f"{_SEEING}",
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
