"""Who the user is, for answers that fit their field."""

from app.ai.prompts.base import Template, wrap_material

READ_RESUME = Template(
    "background.read",
    1,
    "Read this résumé.",
    "Fill in this form from the résumé and write nothing else:\n"
    "FIELD: the profession or field of study, with its main specialities, in at most ten words\n"
    "BACKGROUND:\n"
    "at most 14 short lines that begin with a hyphen: experience and what was achieved, each project with its technologies, "
    "skills, education\n"
    "Copy facts exactly and add none. Leave out the name, address, date of birth and everything else that is only personal. If the text is "
    "no résumé, write only NONE.",
    is_bare=True,
)


def background_rule(field: str, background: str) -> str:
    """Puts words with several meanings into the user's field. It never keeps the user from asking about something else."""
    rule = (
        "The user has said who they are, below. A term, an abbreviation or a question that means different things in different fields "
        "is meant as in the user's field: for a software developer, ACID properties are atomicity, consistency, isolation and "
        "durability, not chemistry, and DSA is data structures and algorithms. Answer that meaning only, and do not mention the others. "
        "Where words were misheard or misread, take the nearest term of that field. A question that can only belong to another "
        "field is answered as it stands. Use the background when the question is about the user, their work or their projects, and "
        "never add to it. Do not mention that you were told any of this."
    )
    about = "\n".join(part for part in (f"Field: {field}" if field else "", background) if part)
    return f"{rule}\n{wrap_material('who the user is', about)}"
