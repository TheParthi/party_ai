"""Reads the form of a text: what kind of question it looks like, and how sure that is.

Signs from different sources add up: marks, options, tables, formulas, judges' headings, error traces, whether the
lines are code and whether a parser accepts them, the script and the commonest words. Single words alone are never sure.
"""

import re
from dataclasses import dataclass
from functools import partial

from app.ai.code_check import parses
from app.schemas.asks import QuestionKind

SURE = 0.7
"""From here on the form of a text decides by itself."""
READ_CHARS = 6_000

K = QuestionKind
_find = partial(re.compile, flags=re.IGNORECASE | re.MULTILINE)

_MARKS = _find(r"[\[(]\s*(\d{1,2})\s*m\s*[\])]|\b(\d{1,2})\s*-?\s*(?:marks?\b|mks\b|(?-i:M)\s*$)")
_MARK_WORDS = _find(r"\b(one|two|three|four|five|six|eight|ten|twelve|fifteen)[\s-]marks?\b")
_NUMBERS = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "eight": 8,
    "ten": 10,
    "twelve": 12,
    "fifteen": 15,
}
_OPTIONS = _find(r"^\s*(?:\(?([a-d])[).]|([a-d])\s*[:)])\s+\S")
_INLINE_OPTIONS = _find(r"\(?\ba\)\s*\S.*\bb\)\s*\S.*\bc\)")
_BLANK = _find(r"_{3,}|\.{5,}|\btrue\s*(?:or|/)\s*false\b|\bfill in the blank")

_TRACE = _find(
    r"traceback \(most recent call|^\s+at [\w.$<>]+\([^)\n]*(?::\d+)?\)|^\s*file \"[^\"]+\", line \d+"
    r"|exception in thread|^\s*(?:uncaught )?[\w.]*(?:error|exception)\b\s*(?:\[\w+\])?:|:\d+(?::\d+)?: (?:fatal )?error\b"
    r"|\berror (?:CS|TS|C|E)\d{3,}|\bORA-\d+|segmentation fault|undefined reference to|cannot find symbol"
)
_WRONG = _find(
    r"\b(?:fix|debug|bugs?|not work(?:ing)?|does ?n[o']t work|fails?|failing|wrong|incorrect|crash(?:es)?|"
    r"error|exception|expected .{1,60}\b(?:but|got)|instead of|find the (?:mistake|problem))\b"
)
_ASKS_WHAT_CODE_DOES = _find(
    r"\b(?:what (?:does|is|will|would)\b.{0,60}\b(?:do|print|output|return|display|result)|output of|explain (?:this|the) "
    r"(?:code|program|function|query|snippet)|predict the output|how does (?:this|the) (?:code|function|program))"
)
_WRITE_PROGRAM = _find(
    r"\b(?:write|implement|create|develop|design|code|complete|build)\b.{0,60}\b(?:program|function|method|class|script|"
    r"algorithm|api|module|code|routine|procedure)\b"
)
_JUDGE = _find(
    r"^\s*(?:input|output|constraints|explanation|example \d+|sample (?:input|output)|follow[- ]up|note|function description)\b"
    r"[^\n]{0,30}:|^\s*-?\s*-?\d+\s*(?:<=|≤|<)\s*\w[\w.\[\]]*\s*(?:<=|≤|<)|\b10\^\d|\b(?:time|space) complexity\b"
)
_STRUCTURES = _find(
    r"\b(?:given|you are given|there (?:is|are))\b.{0,80}\b(?:array|strings?|integers?|matrix|linked list|binary (?:search )?tree|"
    r"tree|graph|list|grid|stack|queue|nums|intervals|substring|subarray|sequence|characters)\b"
)
_RETURN = _find(r"\breturn (?:the|true|false|an?|all|any|its|it|-1|their|how)\b")
_SQL_WORDS = _find(
    r"\b(?:sql|mysql|postgres(?:ql)?|oracle|query|queries|inner join|left join|group by|primary key|foreign key|table named)\b"
)
_SQL_TABLE = _find(r"^\s*table:?\s+\w+|^\s*\+-{2,}.*\+\s*$|^\s*\|\s*column name\s*\|")
_SQL_WANTS = _find(r"\b(?:write|find|list|get|display|retrieve|fetch|report|show|count|which)\b")
_SQL_CODE = _find(
    r"^\s*(?:select\b.+?\bfrom\b|insert into|update \w+ set|delete from|create (?:table|view|index)|with \w+ as \()",
    flags=re.I | re.M | re.S,
)

_QUANTITY = _find(
    r"\b(?:solve|evaluate|integrate|differentiate|derivative|integral|simplify|factori[sz]e|probability|percent(?:age)?|"
    r"ratio|average|mean|median|interest|speed|distance|km|km/h|triangle|circle|area|volume|perimeter|radius|angle|sum of|"
    r"product of|how many|how much|how long|how old|how far|prove that|find the value|equation|matrix|determinant|limit|"
    r"profit|loss|discount|cost price|train|pipes?|permutations?|combinations?|lcm|hcf|gcd)\b"
)
_FORMULA = _find(
    r"\d\s*[+*/×÷·^=]\s*-?\s*[\da-z(]|\b[a-z]\s*[\^²³]\s*\d?|\b[xyzn]\s*[+=−-]\s*\d|\d[xyz]\b|[∫∑∏√∂∞≤≥≠π∠∆]|\\(?:frac|int|sum|sqrt|lim)\b"
    r"|\$[^$\n]+\$|\b(?:sin|cos|tan|log|ln)\s*[(\dxθ]"
)
_SERIES = _find(r"(?:\b-?\d+\s*,\s*){3,}(?:\?|_+|\.{3}|…|x\b)|(?:\b[A-Z]{1,4}\s*,\s*){3,}(?:\?|_+|\.{3}|…)")
_PUZZLE = _find(
    r"\bstatements?\s*:|\bconclusions?\s*:|\ball \w+ are \w+|\bsome \w+ are \w+|\bno \w+ (?:is|are) \w+|"
    r"\b(?:sit(?:s|ting)?|seated|standing)\b.{0,60}\b(?:row|circle|circular|left|right|between|facing|opposite|next to)\b|"
    r"\b(?:to the )?(?:immediate )?(?:left|right) of\b|pointing (?:to|at) (?:a|an|the)\b|\bis (?:coded|written) as\b|"
    r"\bodd one out\b|\bblood relation|\bnext (?:number|term|letter)|\bwho (?:owns|lives|sits|is lying|tells the truth)\b|"
    r"\b(?:always|only) (?:lies|tells the truth)\b|\bis to \w+ as\b"
)

_QUESTION = _find(
    r"\?|^\s*(?:q(?:uestion)?\s*\.?\s*\d+|\d+\s*[.)])?\s*(?:what|who|whom|whose|when|where|which|why|how|is|are|does|do|did|can|"
    r"define|state|name|list|explain|describe|discuss|compare|differentiate|distinguish|elaborate|illustrate|mention|"
    r"enumerate|justify|outline|analy[sz]e|examine|give|write|find|calculate|solve|prove|draw|expand)\b"
)
_ONE_FACT = _find(
    r"\b(?:who|when|where|whose|whom)\b|\bwhich (?:year|country|city|state|river|planet|element|person|scientist|date|day|month)\b|"
    r"\bwhat (?:is|was|are) the (?:capital|name|date|year|height|population|currency|symbol|unit|value|full form|"
    r"chemical|largest|smallest|highest|longest|boiling|atomic|national)\b|\bhow (?:old|tall|many|far|high|long)\b|\bfull form of\b"
)
_SHORT = _find(
    r"\b(?:define|state|name|what is (?:meant|an?)|what are|list (?:any )?(?:two|2)|mention (?:any )?(?:two|2)|expand)\b"
)
_MEDIUM = _find(
    r"\b(?:explain|describe|compare|differentiate|distinguish|why|how do(?:es)?|write (?:a )?short notes?|illustrate|advantages)\b"
)
_LONG = _find(
    r"\b(?:discuss|elaborate|essay|in detail|detailed|critically|analy[sz]e|examine|evaluate the (?:role|impact|importance)|"
    r"with (?:a )?neat (?:diagram|sketch)|with (?:suitable|relevant) examples)\b"
)

_CODE_LINE = _find(
    r"[;{}]\s*(?://.*)?$|^\s*(?:def|class|for|while|if|elif|else|try|except|return|import|from|with|print|public|private|protected|"
    r"static|const|let|var|func|function|fn|package|using|namespace|struct|switch|case|async|await|#include|#define|@\w+)\b"
    r".*[(:;{=<>\])\"']|^\s*[\w.\[\]]+\s*(?:=|\+=|-=|:=)\s*\S|^\s*[\w.]+\(.*\)\s*$|^\s*(?:#|//|/\*|\*|--)\s|=>|^\s*(?:return|break|continue|pass)\b"
)
_LANGUAGES: list[tuple[str, re.Pattern[str]]] = [
    (
        "Java",
        _find(
            r"\bpublic (?:static|class|int|boolean|string|void|list)\b|\bSystem\.out\b|\bimport java|^class Solution \{|\bArrayList<|\bpublic \w+(?:<.*>)?(?:\[\])* \w+\("
        ),
    ),
    (
        "C++",
        _find(
            r"#include\s*<(?:iostream|vector|string|bits/|map|algorithm|queue|unordered)|\bstd::|\bcout\b|\bvector<|\bclass \w+ \{\s*public:"
        ),
    ),
    ("C", _find(r"#include\s*<\w+\.h>|\bprintf\(|\bscanf\(|\bint main\(|\bmalloc\(|\bchar\s*\*")),
    ("Go", _find(r"^package \w+|\bfunc (?:\(\w+ \*?\w+\) )?\w+\(.*\).*\{|\bfmt\.Print|:=")),
    (
        "TypeScript",
        _find(
            r"\b(?:let|const|var|function)\b[^\n]*:\s*(?:number|string|boolean|void|any|\w+\[\])|^\s*interface \w+ \{|\bfunction \w+\(\w+\??: "
        ),
    ),
    (
        "Python",
        _find(
            r"^\s*def \w+\(.*\).*:|^\s*(?:from \w[\w.]* )?import \w+\s*$|\bself\b|^\s*(?:if|for|while|else|elif) ?.*:\s*$|\bprint\(|traceback \(most recent|\.py\b"
        ),
    ),
    (
        "JavaScript",
        _find(
            r"\bconsole\.log\(|\b(?:const|let|var) \w+ =|\bfunction\b.*\(|=>|\bdocument\.|\.js\b|\bvar \w+ = function"
        ),
    ),
    ("SQL", _SQL_CODE),
]
_FOREIGN_WORDS = {
    "Spanish": "el la los las que de en y es una por con para está pero como más muy",
    "French": "le la les des est une et que dans pour pas vous nous avec sur ce sont être",
    "German": "der die das und ist nicht ein eine mit für auf den von zu sich auch werden",
    "Italian": "il lo gli che di è una per con non sono della nel anche più questo",
    "Portuguese": "o os que de em um uma para com não por mais como está são também",
}
_ENGLISH_WORDS = frozenset(
    [
        "the",
        "of",
        "and",
        "to",
        "in",
        "is",
        "that",
        "it",
        "for",
        "was",
        "on",
        "are",
        "as",
        "with",
        "his",
        "they",
        "at",
        "be",
        "this",
        "have",
        "from",
        "or",
        "by",
        "not",
        "but",
        "what",
        "all",
        "were",
    ]
)


@dataclass(frozen=True)
class Guess:
    kind: QuestionKind
    confidence: float

    @property
    def is_sure(self) -> bool:
        return self.confidence >= SURE


def _marks(text: str) -> int | None:
    if found := _MARKS.search(text):
        return int(found[1] or found[2])
    if found := _MARK_WORDS.search(text):
        return _NUMBERS[found[1].lower()]
    return None


def _kind_for_marks(marks: int) -> QuestionKind:
    return (
        K.ONE_MARK if marks <= 1 else K.TWO_MARK if marks <= 3 else K.FIVE_MARK if marks <= 7 else K.TEN_MARK
    )


def _is_foreign(text: str, reads: str) -> bool:
    """Whether most of the text is in another script or in another well-known language than the user reads."""
    letters = [letter for letter in text if letter.isalpha()]
    if len(letters) < 12:
        return False
    latin = sum(letter < "ɐ" for letter in letters) / len(letters)
    reads_latin = reads.isascii() and reads not in _OTHER_SCRIPTS
    if latin < 0.5:
        return reads_latin
    if not reads_latin:
        return False  # An English text may well be what a reader of Hindi wants answered.
    words = re.findall(r"[^\W\d_]+", text.lower())
    counts = {name: sum(word in common for word in words) for name, common in _COMMON.items()}
    name = max(counts, key=lambda name: counts[name])
    return (
        name != reads
        and counts[name] / max(len(words), 1) > 0.18
        and counts[name] > counts.get(reads, 0) * 1.5
    )


_COMMON = {name: frozenset(words.split()) for name, words in _FOREIGN_WORDS.items()} | {
    "English": _ENGLISH_WORDS
}
_OTHER_SCRIPTS = frozenset(
    [
        "Arabic",
        "Bengali",
        "Bulgarian",
        "Chinese",
        "Greek",
        "Gujarati",
        "Hebrew",
        "Hindi",
        "Japanese",
        "Kannada",
        "Korean",
        "Malayalam",
        "Marathi",
        "Persian",
        "Punjabi",
        "Russian",
        "Tamil",
        "Telugu",
        "Thai",
        "Ukrainian",
        "Urdu",
    ]
)


def _code_share(lines: list[str]) -> float:
    return sum(bool(_CODE_LINE.search(line)) for line in lines) / max(len(lines), 1)


def _split_code(text: str) -> tuple[list[str], str]:
    """The lines that look like code, and the rest as one text."""
    code: list[str] = []
    prose: list[str] = []
    for line in text.splitlines():
        if line.strip():
            (code if _CODE_LINE.search(line) else prose).append(line)
    return code, "\n".join(prose)


def programming_language(text: str) -> str | None:
    """The language a text names or is written in."""
    named = re.search(
        r"\b(?:in|using|with|write an?|the following|this|use)\s+(java(?:script)?|python|typescript|c\+\+|c#|golang|go|c|sql)(?![\w+#])",
        text,
        re.IGNORECASE,
    )
    if named and not (named[1] == "go" or named[1] == "c#"):
        names = {
            "java": "Java",
            "javascript": "JavaScript",
            "python": "Python",
            "typescript": "TypeScript",
            "c++": "C++",
        }
        return names.get(
            named[1].lower(), {"golang": "Go", "go": "Go", "c": "C", "sql": "SQL"}.get(named[1].lower())
        )
    return next((name for name, tells in _LANGUAGES if tells.search(text)), None)


def look(text: str, reads: str = "English") -> Guess:
    """Classify by form alone."""
    text = text.strip()[:READ_CHARS]
    lines = [line for line in text.splitlines() if line.strip()]
    words = len(text.split())
    code, prose = _split_code(text)
    share = _code_share(lines)
    language = programming_language(text)
    is_code = (share >= 0.6 and (len(code) > 1 or text.rstrip().endswith((";", "}", ")")))) or (
        len(code) >= 2 and language is not None and parses("\n".join(code), language)
    )
    is_code = is_code or bool(language == "SQL" and _SQL_CODE.search(text))
    asks = bool(_QUESTION.search(text))
    marks = _marks(text)
    options = len(_OPTIONS.findall(text)) >= 3 or bool(_INLINE_OPTIONS.search(text))
    formulas, numbers = len(_FORMULA.findall(prose or text)), len(re.findall(r"\d+(?:\.\d+)?", prose or text))

    scores: dict[QuestionKind, float] = {K.GENERAL: 0.4}

    def raise_to(kind: QuestionKind, score: float) -> None:
        scores[kind] = max(scores.get(kind, 0), score)

    # Programming. Judges' problem statements have several signs at once.
    judged = len(_JUDGE.findall(text))
    signs = min(judged, 4) * 0.2 + 0.3 * bool(_STRUCTURES.search(text)) + 0.2 * bool(_RETURN.search(text))
    if _WRITE_PROGRAM.search(prose):
        signs += 0.75
    is_problem = signs >= 0.5
    if is_problem:
        raise_to(K.PROGRAMMING, min(0.5 + signs / 2, 0.95))
    if _TRACE.search(text):
        raise_to(K.DEBUGGING, 0.9)
    elif is_code and not is_problem:
        if _ASKS_WHAT_CODE_DOES.search(prose):
            raise_to(K.CODE_EXPLANATION, 0.9)
        elif _WRONG.search(prose):
            raise_to(K.DEBUGGING, 0.85)
        elif language and not parses("\n".join(code), language) and share >= 0.8:
            raise_to(K.DEBUGGING, 0.6)
            raise_to(K.CODE_EXPLANATION, 0.55)
        else:
            raise_to(K.CODE_EXPLANATION, 0.8 if share >= 0.8 or not prose else 0.65)
    sql = (
        0.35 * bool(_SQL_WORDS.search(prose))
        + 0.45 * bool(_SQL_TABLE.search(text))
        + 0.4 * bool(_SQL_WANTS.search(prose))
    )
    if (
        sql >= 0.7
        and (_SQL_WORDS.search(prose) or _SQL_TABLE.search(text))
        and not (is_code and _WRONG.search(prose))
    ):
        raise_to(K.SQL, 0.96 if _SQL_TABLE.search(text) else 0.8)

    if not is_code and not is_problem:
        if _SERIES.search(text):
            raise_to(K.LOGIC, 0.85)
        puzzle = len(_PUZZLE.findall(text))
        if puzzle:
            raise_to(K.LOGIC, min(0.6 + 0.15 * (puzzle - 1), 0.9))
        quantity = bool(_QUANTITY.search(text))
        if formulas and quantity:
            raise_to(K.MATH, 0.9)
        elif (
            formulas >= 2
            or (formulas and words <= 12)
            or (quantity and numbers >= 2 and asks and marks is None)
        ):
            raise_to(K.MATH, 0.75)

        if marks is not None:
            raise_to(_kind_for_marks(marks), 0.88)
        elif options or _BLANK.search(text):
            raise_to(K.ONE_MARK, 0.82 if scores.get(K.LOGIC, 0) < 0.6 else 0.6)
        elif asks and words <= 60:
            if _LONG.search(text):
                raise_to(K.TEN_MARK, 0.6)
            elif _MEDIUM.search(text):
                raise_to(K.FIVE_MARK, 0.6)
            elif _ONE_FACT.search(text) and words <= 20:
                raise_to(K.FACT, 0.72)
            elif _SHORT.search(text):
                raise_to(K.TWO_MARK, 0.6)
        if not asks:
            if _is_foreign(text, reads):
                raise_to(K.TRANSLATION, 0.85)
            elif words >= 150:
                raise_to(K.SUMMARY, 0.75)
            elif words >= 60:
                raise_to(K.SUMMARY, 0.5)
        elif _is_foreign(text, reads):
            raise_to(K.TRANSLATION, 0.5)

    (kind, score), (_, second) = sorted([*scores.items(), (K.GENERAL, 0.0)], key=lambda item: -item[1])[:2]
    if score - second < 0.08:
        score = min(score, SURE - 0.1)  # Two readings are about as likely.
    return Guess(kind, score)
