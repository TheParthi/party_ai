import pytest

from app.ai.code_check import check_answer, overall
from app.models.enums import CodeCheckStatus as Status


def fenced(code: str, tag: str = "python") -> str:
    return f"Text\n\n```{tag}\n{code}\n```\n"


@pytest.mark.parametrize(
    "comment",
    [
        "// implement the rest here",
        "// TODO: implement this",
        "# ... existing code ...",
        "/* your logic */",
        "# Your code here",
        "-- add the remaining columns here",
        "// rest of the code",
        "# same as before",
    ],
)
def test_placeholders_are_found(comment: str) -> None:
    [check] = check_answer(fenced(comment, "java"), None)
    assert check.is_incomplete and check.line == 1


@pytest.mark.parametrize(
    "comment",
    [
        "# implement a stack with two queues",
        "// the rest of the array is already sorted",
        "# add the current number to the sum",
        "// TODO is a status here",
        "# handle other values first",
    ],
)
def test_ordinary_comments_are_not_placeholders(comment: str) -> None:
    [check] = check_answer(fenced(comment), None)
    assert not check.is_incomplete


def test_languages_and_uncertainty() -> None:
    text = (
        fenced("fn main() {", "rust")
        + fenced("SELECT FROM WHERE (", "sql")
        + fenced("x = 1", "")
        + fenced("$ ls", "bash")
        + fenced("const x: number = 1", "ts")
    )
    checks = check_answer(text, "Python")
    assert [(c.language, c.status) for c in checks] == [
        ("rust", Status.NOT_CHECKED),
        ("sql", Status.NOT_CHECKED),
        ("python", Status.SYNTAX_OK),
        ("typescript", Status.SYNTAX_OK),
    ]
    assert overall(checks) is Status.NOT_CHECKED
    assert check_answer("No code", "Python") == [] and overall([]) is None


def test_an_unfinished_block_and_huge_input_do_no_harm() -> None:
    assert check_answer("```python\nprint(1)", None) == []
    assert check_answer(fenced("x = 1\n" * 40_000), None)[0].status is Status.NOT_CHECKED
    assert check_answer(fenced("(" * 50_000), None)[0].status is Status.SYNTAX_ERROR
    assert len(check_answer(fenced("x = 1") * 30, None)) == 10
