"""Templates for questions from a meeting. The user reads the suggestion and decides what to say."""

from app.ai.prompts.base import Template

_RULES = (
    "The user is in a meeting and was just asked a question. It stands in the material, with what was said before it. Answer that "
    "one question. Speech recognition makes mistakes: read past misheard words, and if the question can be meant in two ways, say which one "
    "you answer. Begin with the direct answer in one sentence that can be said aloud. Use short, spoken sentences. Never invent "
    "facts about the user, their work, their employer or their project. Use what they wrote about themselves; where something "
    "personal is missing, put a hint such as [your example] in its place. Do not mention the transcript."
)

MEETING_TEMPLATE = Template(
    "meeting.answer", 1, "Suggest what I can answer to the question from my meeting.", _RULES
)

MEETING_CODE_TEMPLATE = Template(
    "meeting.code",
    1,
    "Suggest what I can answer to the programming question from my meeting.",
    f"{_RULES} Then give the program in one code block, with its time and space complexity in one line.",
)
