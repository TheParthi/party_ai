"""Looks at the code in an answer without running it.

A parser reads each code block and reports syntax errors. That is all: nothing is compiled, imported or
executed, so this never shows that a program works. See docs/coding-intelligence/code-execution-security.md.
"""

import re
from functools import lru_cache

import tree_sitter_c
import tree_sitter_cpp
import tree_sitter_go
import tree_sitter_java
import tree_sitter_javascript
import tree_sitter_python
import tree_sitter_sql
import tree_sitter_typescript
from tree_sitter import Language, Node, Parser

from app.models.enums import CodeCheckStatus
from app.schemas.asks import CodeCheck

_GRAMMARS = {
    "c": tree_sitter_c.language,
    "cpp": tree_sitter_cpp.language,
    "go": tree_sitter_go.language,
    "java": tree_sitter_java.language,
    "javascript": tree_sitter_javascript.language,
    "python": tree_sitter_python.language,
    "sql": tree_sitter_sql.language,
    "typescript": tree_sitter_typescript.language_typescript,
}
_ALIASES = {
    "c++": "cpp",
    "js": "javascript",
    "ts": "typescript",
    "py": "python",
    "golang": "go",
    "python3": "python",
}
_UNCERTAIN = {"sql"}
"""SQL differs between databases, so an unknown construct is not proof of an error."""

_BLOCK = re.compile(r"^ {0,3}```([\w+#.-]*)[^\n]*\n(.*?)^ {0,3}```\s*$", re.MULTILINE | re.DOTALL)
_PLACEHOLDER = re.compile(
    r"(?://|#|--|/\*|\*)\s*(?:\.{3}|…"
    r"|(?:todo:?\s*)?(?:your|rest of|remaining|other|more|additional|existing)\s+(?:the\s+)?"
    r"(?:code|logic|implementation|methods?|functions?|cases)"
    r"|(?:todo:?\s*)?(?:implement|add|write|put|insert|complete|fill in)\b[^\n]*\bhere\b"
    r"|(?:todo:?\s*)?implement(?:ation)?\s+(?:this|the rest|goes here|omitted)"
    r"|same as (?:before|above))",
    re.IGNORECASE,
)
MAX_BLOCKS = 10
MAX_CHARS = 100_000


def grammar_name(language: str) -> str:
    name = language.strip().lower()
    return _ALIASES.get(name, name)


@lru_cache
def _language(name: str) -> Language:
    return Language(_GRAMMARS[name]())


def parses(code: str, language: str) -> bool:
    """Whether the code has no syntax error. False for a language without a parser."""
    name = grammar_name(language)
    if name not in _GRAMMARS or len(code) > MAX_CHARS:
        return False
    return not Parser(_language(name)).parse(code.encode()).root_node.has_error


def _first_problem(root: Node) -> Node:
    node = root
    while True:
        broken = next((child for child in node.children if child.has_error or child.is_missing), None)
        if broken is None or node.is_error or node.is_missing:
            return node
        node = broken


def _check(language: str, code: str) -> CodeCheck:
    name = grammar_name(language)
    placeholder = _PLACEHOLDER.search(code)
    result = CodeCheck(
        language=name,
        status=CodeCheckStatus.NOT_CHECKED,
        is_incomplete=placeholder is not None,
        line=code.count("\n", 0, placeholder.start()) + 1 if placeholder else None,
    )
    if name not in _GRAMMARS or len(code) > MAX_CHARS:
        return result
    root = Parser(_language(name)).parse(code.encode()).root_node
    if not root.has_error:
        result.status = CodeCheckStatus.SYNTAX_OK
    elif name not in _UNCERTAIN:
        result.status = CodeCheckStatus.SYNTAX_ERROR
        result.line = _first_problem(root).start_point[0] + 1
    return result


def check_answer(answer: str, language: str | None) -> list[CodeCheck]:
    """One result for each code block, in order. A block without a language is taken to be in ``language``."""
    found = []
    for tag, code in _BLOCK.findall(answer)[:MAX_BLOCKS]:
        name = tag or language or ""
        if name.lower() in {"", "text", "txt", "plaintext", "output", "console", "bash", "sh", "json"}:
            continue
        found.append(_check(name, code))
    return found


def overall(checks: list[CodeCheck]) -> CodeCheckStatus | None:
    """The least good result, for the usage record. ``None`` when the answer has no code."""
    for status in (CodeCheckStatus.SYNTAX_ERROR, CodeCheckStatus.NOT_CHECKED, CodeCheckStatus.SYNTAX_OK):
        if any(check.status is status for check in checks):
            return status
    return None
