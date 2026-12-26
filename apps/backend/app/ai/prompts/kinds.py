"""Templates for questions that were classified, and for classifying them."""

from app.ai.prompts.base import Template
from app.schemas.asks import QuestionKind

_ANSWER = (
    "The user wants an answer to the question or exercise. When it is part of a longer text, answer the question and "
    "use the text for it. Follow the format of the exercise if it has one, such as options to choose from. If "
    "something needed is missing, say what, and answer as far as possible."
)


_LONG = {QuestionKind.TEN_MARK, QuestionKind.MATH, QuestionKind.LOGIC}
"""These need more room than a normal answer, also because models that think count their thoughts as output."""

_VERSIONS = {QuestionKind.LOGIC: 2}


def _kind(kind: QuestionKind, instruction: str) -> Template:
    return Template(
        f"answer.{kind.lower()}",
        _VERSIONS.get(kind, 1),
        "Answer this question.",
        f"{instruction} {_ANSWER}",
        has_own_format=True,
        long_answer=kind in _LONG,
    )


KIND_TEMPLATES: dict[QuestionKind, Template] = {
    kind: _kind(kind, instruction)
    for kind, instruction in {
        QuestionKind.FACT: "Give the fact directly in one or two sentences. Add nothing that was not asked for.",
        QuestionKind.ONE_MARK: (
            "This is worth one mark. Give only the answer: a word, a value, the letter and text of the right option, or "
            "one sentence. No heading, no introduction and no explanation."
        ),
        QuestionKind.TWO_MARK: (
            "This is worth two marks. Answer in two or three sentences, or one sentence and two important points. No "
            "headings."
        ),
        QuestionKind.FIVE_MARK: (
            "This is worth five marks. Begin with a definition or the main statement. Then give about five points, each "
            "with a sentence of explanation, and a relevant example. About 150 to 250 words, in a clear structure."
        ),
        QuestionKind.TEN_MARK: (
            "This is worth ten marks. Write a complete answer under Markdown headings: an introduction with the "
            "definition, the main part with the key points explained one by one, examples where they are relevant, "
            "a comparison or a table where it helps, and a short conclusion. About 400 to 600 words."
        ),
        QuestionKind.MATH: (
            "Solve this step by step. Write what is given and what is asked, name the rule or formula of each step, show "
            "every calculation, and check the result. Use $...$ and $$...$$ for formulas. End with the result in bold."
        ),
        QuestionKind.LOGIC: (
            "Solve this by reasoning. List what is known, then the steps that lead from it to the answer, ruling out the "
            "other possibilities. Do not name an answer before the steps. End with it in bold. Say so when the "
            "information allows several answers."
        ),
        QuestionKind.GENERAL: (
            "If the text asks something, answer it directly and then explain as much as it needs. If it asks nothing, "
            "say in a few sentences what it is and what it means."
        ),
    }.items()
}

EXPECTED: dict[QuestionKind, str] = {
    QuestionKind.FACT: "a short fact",
    QuestionKind.ONE_MARK: "an answer worth one mark",
    QuestionKind.TWO_MARK: "an answer worth two marks",
    QuestionKind.FIVE_MARK: "an answer worth five marks",
    QuestionKind.TEN_MARK: "an answer worth ten marks",
    QuestionKind.PROGRAMMING: "a programming problem, solved with a complete program",
    QuestionKind.DEBUGGING: "code or an error message that has to be fixed",
    QuestionKind.SQL: "a problem that is answered with an SQL query",
    QuestionKind.MATH: "a problem of mathematics",
    QuestionKind.LOGIC: "a problem of reasoning",
}
"""How an image is described that the user means to capture. The other kinds say nothing useful about one."""

CLASSIFY = Template(
    "question.classify",
    1,
    "Which kind is this text? The user reads {target_language}.",
    "Choose the one kind that says best how the text should be answered. Reply with its name in capital letters and "
    "nothing else.\n"
    "FACT: asks for a name, date, place, number or other single fact\n"
    "ONE_MARK: multiple choice, true or false, fill in the blank, or an exam question answered in a few words\n"
    "TWO_MARK: an exam question for a definition or a short statement\n"
    "FIVE_MARK: an exam question that needs an explanation with some points\n"
    "TEN_MARK: an exam question for an essay or a detailed discussion\n"
    "PROGRAMMING: a problem to be solved by writing a program or a function\n"
    "DEBUGGING: code or a message about an error that has to be fixed\n"
    "SQL: a question to be answered with a database query\n"
    "MATH: a calculation, an equation, a proof or a word problem with numbers\n"
    "LOGIC: a puzzle, a series, an arrangement, or conclusions from statements\n"
    "SUMMARY: a long text without a question\n"
    "TRANSLATION: a text in a language the user does not read, without a question to answer\n"
    "CODE_EXPLANATION: working code without a question, or a question about what code does\n"
    "GENERAL: anything else",
    is_bare=True,
)
