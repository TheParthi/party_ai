"""Templates for text. Changing one here changes it for every client."""

from app.ai.prompts.base import Template
from app.schemas.asks import TextAction

_KEEP = (
    "Keep the meaning, facts, names, numbers and the language of the text. Return the finished text first, "
    "without quotation marks around it."
)

TEXT_TEMPLATES: dict[str, Template] = {
    TextAction.ASK: Template(
        "text.ask",
        1,
        "",
        "Answer the user's question. When there is material, answer from it and say so when it does not contain "
        "the answer. Mark anything you add from general knowledge.",
    ),
    TextAction.EXPLAIN: Template(
        "text.explain",
        1,
        "Explain this text.",
        "Say in one or two sentences what the text means. Then explain the ideas and any terms a newcomer would "
        "not know, with a small example where it helps.",
    ),
    TextAction.SUMMARIZE: Template(
        "text.summarize",
        1,
        "Summarize this text.",
        "Give the main point in one sentence, then the essential supporting points as a short list. Include "
        "nothing that the text does not say.",
    ),
    TextAction.KEY_POINTS: Template(
        "text.key_points",
        1,
        "List the key points of this text.",
        "Return a bullet list with one fact, decision or argument each, most important first. Keep exact "
        "numbers, names and dates. Include nothing that the text does not say.",
    ),
    TextAction.NOTES: Template(
        "text.notes",
        1,
        "Turn this text into structured notes.",
        "Write study notes: a title, sections with short headings, bullets under them, definitions of terms, and "
        "a last section 'Open questions' only if the text leaves some. Include nothing that the text does not say.",
    ),
    TextAction.REWRITE: Template(
        "text.rewrite",
        1,
        "Rewrite this text.",
        f"Say the same in different words with a natural flow. {_KEEP}",
    ),
    TextAction.IMPROVE: Template(
        "text.improve",
        1,
        "Improve the writing of this text.",
        f"Make it clearer, tighter and better organised in the same tone. {_KEEP} Then list the most important "
        "changes in at most three bullets.",
    ),
    TextAction.FIX_GRAMMAR: Template(
        "text.fix_grammar",
        1,
        "Correct the grammar of this text.",
        "Correct grammar, spelling and punctuation only. Do not change style or wording that is already correct. "
        f"{_KEEP} Then list each correction with a short reason, or say that nothing was wrong.",
    ),
    TextAction.SIMPLIFY: Template(
        "text.simplify",
        1,
        "Simplify this text.",
        f"Use short sentences and everyday words, and explain terms that cannot be avoided. {_KEEP}",
    ),
    TextAction.EXPAND: Template(
        "text.expand",
        1,
        "Expand this text.",
        "Develop the ideas with explanation and transitions in the same tone. Do not invent facts, numbers or "
        f"quotations; where a detail is needed, write a clear placeholder in square brackets. {_KEEP}",
    ),
    TextAction.TRANSLATE: Template(
        "text.translate",
        1,
        "Translate this text into {target_language}.",
        "Translate faithfully and naturally. Keep names, numbers, code and formatting. Return the translation "
        "first. Add a note only for a phrase that is ambiguous or cannot be translated directly. If the text is "
        "already in the requested language, say so.",
    ),
    TextAction.EXPLAIN_TECHNICAL: Template(
        "text.explain_technical",
        1,
        "Explain this technical documentation.",
        "Say what it is for and when to use it. Explain how it works step by step, define the terms and "
        "parameters, and give a minimal practical example. Mark an example that is not from the text as yours. "
        "Point out common mistakes.",
    ),
    TextAction.EXPLAIN_ERROR: Template(
        "text.explain_error",
        1,
        "Explain this error message.",
        "Say in plain words what went wrong. Give the likely causes, most likely first, and how to check each. "
        "Then give the steps to fix it. If the message is not enough to know, name the missing information "
        "instead of guessing.",
    ),
    TextAction.EXPLAIN_PAGE: Template(
        "text.explain_page",
        1,
        "Explain this web page.",
        "Say what the page is about and whom it is for, then its main content in the order of the page, using its "
        "headings. Point out what a reader should be careful about. The material is text taken from the page, so "
        "images, tables or parts of it may be missing.",
    ),
}

HISTORY_SUMMARY = Template(
    "text.history_summary",
    1,
    "Write notes about this earlier part of a conversation.",
    "The notes replace the messages in later requests. Keep facts about the user's goal, decisions, names, "
    "numbers, code identifiers, open questions and what was already answered. Merge earlier notes if there are "
    "any. At most 250 words, as bullets, in the language of the conversation. Do not address the user.",
)
