"""Finds questions in what is said, by the form of the sentences. No model is asked, so this costs nothing.

Speech has few question marks, so the beginning of a sentence counts as much. Small talk is left out.
"""

import re
from dataclasses import dataclass
from difflib import SequenceMatcher
from functools import partial

from app.schemas.meeting import QuestionCategory

_find = partial(re.compile, flags=re.IGNORECASE)

C = QuestionCategory

_LEAD = _find(
    r"^(?:(?:so|and|okay|ok|now|well|right|great|alright|all right|then|but|also|um+|uh+|hi|hello|thanks|thank you|yeah|yes|"
    r"please|actually|maybe|sorry|next question|my question is|the question is|quick question|one more question|first of all|first|"
    r"\w+(?=,? (?:can|could|would) you\b))[\s,.:-]+)+"
)
_ASKS = _find(
    r"^(?:(?:what|why|when|where|who|whose|which|how)(?:'s|'re|'d)?\b|"
    r"(?:in|on|at|for|to|from|with|by|under) (?:what|which|whom)\b|"
    r"(?:can|could|would|will|do|does|did|are|is|was|were|have|has|had|should|may|might|am|don't|doesn't|didn't|isn't|aren't|"
    r"wasn't|won't|wouldn't|couldn't|haven't|hasn't) (?:you|we|i|they|he|she|it|there|this|that|these|those|the|a|an|your|our|"
    r"my|any|anyone|anybody|someone|somebody|everyone|\w+)\b)"
)
_REQUESTS = _find(
    r"^(?:(?:can|could|would|will) you (?:please |just |maybe |briefly |quickly )*|please |let's |i(?:'d| would) like (?:you )?to |"
    r"i want (?:you )?to |we(?:'d| would) like (?:you )?to )?"
    r"(?:tell (?:me|us)|explain|describe|walk (?:me|us) through|talk (?:me|us) through|talk about|give (?:me|us) (?:an?|some|the)|"
    r"compare|define|elaborate|clarify|summari[sz]e|show (?:me|us) how|introduce yourself|hear (?:about|how|why|what)|"
    r"know (?:about|how|why|what|if|whether)|understand (?:how|why|what)|write (?:an?|the|some) |implement |design )\b"
)
_MISHEARD = _find(
    # "Canan you explain", "can uh you tell me": a stumble at the beginning must not hide a request.
    r"^(?:ca|kan|cu|cou|kou|wou|wi)\w* (?:\w+ ){0,2}you (?:\w+ )?(?:tell (?:me|us)|explain|describe|define|compare|give (?:me|us)|walk (?:me|us)|"
    r"show (?:me|us)|write|talk about|clarify|summari[sz]e|elaborate)\b"
)
_WONDERS = _find(
    r"\b(?:i(?:'m| am| was)? (?:wonder(?:ing)?|curious)|do you (?:know|think)|any idea|what do you think|how about|what about)\b"
)
_SMALL_TALK = _find(
    r"^(?:(?:can|could) (?:you|everyone|everybody|anyone|anybody|we) (?:all )?(?:hear|see|start|begin|mute|unmute|repeat|wait|hold)\b|"
    r"can i (?:share|start|begin)|"
    r"(?:is|are) (?:everyone|everybody|anyone|you guys|you all|you|we) (?:there|here|ready|on mute|muted|good|okay|ok|all here)\b|"
    r"how (?:are|is) (?:you|everyone|everybody|it going|things)\b(?! (?!doing)\w+ing\b)|how(?:'s| is) it going|how do you do|what's up|"
    r"(?:is|does|do|are) (?:that|this|it|you) (?:okay|ok|fine|good|make sense|work for you|all right)\b|"
    r"(?:shall|should|can) we (?:start|begin|move on|get started|continue|wrap)|"
    r"(?:am|can) i (?:audible|be heard)|is my (?:screen|audio|mic\w*|video) |can you (?:see|hear) (?:my|me)|"
    r"any(?:one)? (?:else|questions)|do(?:es)? any(?:one|body) have (?:any )?(?:questions|comments)|will do\b|did you (?:sleep|have a good))"
)
_NOT_ASKED = _find(
    r"^(?:what (?:a|an) \w+|(?:when|while|where|which|who|what|how) (?:we|i|you|they|he|she|it)\b(?!.*\?)(?!.*\b(?:do|does|did|is|are|can|should|would)\b)|"
    r"which (?:is|was|means|makes|will|has|would) |that is why|"
    r"(?:do|have|is|are|was|were|has|had|will|did) (?:not|to|been|be)\b|have (?:an?|fun)\b|"
    # The rest of a sentence that was cut: "the migration" and then "is almost finished".
    r"(?:is|are|was|were|has|have|had) (?:almost|already|just|still|also|very|really|going|being|done|finished|ready)\b|"
    r"when (?:it|we|you|i|they|the)\b[^?]*$)"
)

_CLARIFY = _find(
    r"\b(?:what (?:do|did) you mean|could you (?:clarify|elaborate|rephrase)|can you (?:clarify|elaborate|rephrase|be more specific)|"
    r"what exactly|in other words|did you mean|do you mean|not sure i (?:follow|understand)|say (?:that|it) again|clarify|elaborate)\b"
)
_CODING = _find(
    r"\b(?:(?:write|implement|code|program|reverse|sort|find|print|refactor|debug|optimi[sz]e)\b.{0,50}\b(?:function|program|"
    r"method|class|algorithm|query|script|array|string|list|tree|graph|linked list|number|code|duplicates?)|"
    r"time complexity|space complexity|big o|pseudo ?code|sql query|write (?:the |some |a )?code|leetcode)\b"
)
_PROJECT = _find(
    r"\b(?:(?:your|the|this|our|that) (?:\w+ ){0,2}(?:projects?|role|team|experience|resume|cv|background|internship|company|portfolio|deadline|"
    r"timeline|release|roadmap|sprint|milestone|budget)|you (?:worked|work|built|build|led|contributed|achieved)|challenges? (?:you|did you)|"
    r"about yourself|introduce yourself|strengths?|weakness(?:es)?|why should we|why do you want)\b"
)
_TECHNICAL = _find(
    r"\b(?:race conditions?|postgres(?:ql)?|mysql|mongo(?:db)?|redis|kafka|linux|autoscal\w+|scale|api|apis|rest|graphql|http|https|tcp|udp|dns|database|databases|sql|nosql|index|indexes|indexing|query|queries|cache|caching|thread|"
    r"threads|process|processes|deadlock|mutex|concurrency|async|asynchronous|server|servers|client|cloud|aws|azure|docker|kubernetes|"
    r"container|containers|microservices?|monolith|architecture|deploy|deployment|pipeline|git|branch|java|python|javascript|"
    r"typescript|react|angular|node|spring|django|flask|c plus plus|golang|rust|class|classes|object|inheritance|polymorphism|"
    r"encapsulation|abstraction|interface|garbage collection|memory|heap|stack|queue|pointer|recursion|algorithm|data structures?|hash ?(?:map|table)|"
    r"linked list|binary|encryption|authentication|authorization|token|oauth|jwt|network|latency|throughput|scalab\w+|load balanc\w+|"
    r"machine learning|neural|model|training|dataset|regression|compiler|operating system|kernel|virtual|framework|library|"
    r"testing|unit tests?|transactions?|acid|normali[sz]ation|joins?|migration|schema|frontend|backend|browser|dom|css|html)\b"
)
_FOLLOW_UP = _find(
    r"^(?:and|but|so|then|also|okay|ok|right)[\s,]+(?:what|why|how|when|where|who|which|if|is|are|do|does|did|can|could|would)\b|"
    r"^(?:what|how) about\b|^why (?:is|was|does|did|do) (?:that|this|it|you say)\b|^(?:why|how so|how come|such as|like what)$|"
    r"\bwhat happens (?:when|if|then|after)\b|^(?:is|does|was|will|would|can) (?:that|this|it)\b|\banything else\b"
)
_UNFINISHED = _find(r"\b(?:is|are|the|a|an|and|or|if|whether|your|my|our|of|because)$")
_ENDS_WITH_IS = _find(r"\b(?:what|who|where|which|how)\b .+ (?:is|are)$")
"""``Tell me what a mutex is`` is complete."""
_SENTENCE = re.compile(r"(?<=[.?!])\s+")

JOIN_SECONDS = 2.5
"""A sentence can be cut by a breath. Two pieces this close may belong together."""
FOLLOW_UP_SECONDS = 120


@dataclass(frozen=True)
class Found:
    text: str
    category: QuestionCategory


def is_question(sentence: str) -> bool:
    words = _LEAD.sub("", sentence.strip()).strip(" ,.")
    bare = words.rstrip("?!. ")
    if len(bare.split()) < 3 and not (sentence.rstrip().endswith("?") and _FOLLOW_UP.search(bare)):
        return False
    if _SMALL_TALK.search(bare):
        return False
    if sentence.rstrip().endswith("?"):
        return len(bare.split()) >= 3 or bool(_FOLLOW_UP.search(bare))
    is_request = bool(_REQUESTS.search(bare) or _MISHEARD.search(bare))
    if is_request and _ENDS_WITH_IS.search(bare):
        return True
    if _NOT_ASKED.search(bare) or _UNFINISHED.search(bare):
        return False
    return bool(is_request or _ASKS.search(bare) or _WONDERS.search(bare))


def categorize(question: str, *, is_soon_after_another: bool = False) -> QuestionCategory:
    bare = question.strip().rstrip("?!. ")
    if _CLARIFY.search(bare):
        return C.CLARIFICATION
    if _CODING.search(bare):
        return C.CODING
    if is_soon_after_another and _FOLLOW_UP.search(bare):
        return C.FOLLOW_UP
    if _PROJECT.search(bare):
        return C.PROJECT
    if _TECHNICAL.search(bare):
        return C.TECHNICAL
    return C.GENERAL


def is_same(one: str, other: str) -> bool:
    """The microphone hears the speaker too, with a word or two misheard."""
    first, second = (re.findall(r"\w+", text.lower()) for text in (one, other))
    return SequenceMatcher(a=first, b=second, autojunk=False).ratio() >= 0.6


class QuestionFinder:
    """Reads the final texts of one source, in order."""

    def __init__(self) -> None:
        self._before = ""
        """The last piece, when it may be the beginning of the next."""
        self._ended = float("-inf")
        self._last_question = float("-inf")

    def read(self, text: str, start: float, end: float) -> list[Found]:
        sentences = [part for part in _SENTENCE.split(text.strip()) if part]
        if not sentences:
            return []
        found = []
        for position, sentence in enumerate(sentences):
            candidate = sentence
            if (
                position == 0
                and self._before
                and start - self._ended <= JOIN_SECONDS
                and not is_question(sentence)
            ):
                candidate = f"{self._before} {sentence}"
            if is_question(candidate):
                soon = start - self._last_question <= FOLLOW_UP_SECONDS
                found.append(Found(candidate, categorize(candidate, is_soon_after_another=soon)))
                self._last_question = end
        last = sentences[-1]
        # Only a fragment can go on: "So what I want to know is", then "how the cache works".
        self._before = "" if is_question(last) or (last[-1] in ".?!" and len(last.split()) > 3) else last
        self._ended = end
        return found
