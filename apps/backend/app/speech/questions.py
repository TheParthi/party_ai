"""Finds questions in what is said, by the form of the sentences. No model is asked, so this costs nothing.

Speech has few question marks, so the beginning of a sentence counts as much. Small talk is left out.
"""

import re
from dataclasses import dataclass, replace
from functools import partial

from app.schemas.meeting import QuestionCategory

_find = partial(re.compile, flags=re.IGNORECASE)

C = QuestionCategory

_LEAD = _find(
    r"^(?:(?:so|and|okay|ok|now|well|right|great|alright|all right|then|but|also|um+|uh+|hi|hello|thanks|thank you|yeah|yes|"
    r"please|kindly|actually|maybe|sorry|good|nice|perfect|cool|fine|oh|hmm+|again|just|next|first of all|first|"
    r"(?:next|last|another|quick|one more|one last) question|(?:my|the) (?:\w+ )?question is|"
    # "In Java, how do you start a thread".
    r"(?:in|on|with|for|about|regarding) (?!what|which|whom)\w+(?: \w+){0,2}(?=,)|"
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
    r"^(?:(?:can|could|would|will) you (?:please |just |maybe |briefly |quickly )*|please |let's |help (?:me|us) |"
    r"i(?:'d| would) like (?:you )?to |i want (?:you )?to |we(?:'d| would) like (?:you )?to )?"
    r"(?:tell (?:me|us|something|about)|say (?:something|a few words) about|explain|describe|(?:walk|talk|take|run) (?:me|us) through|"
    r"talk about|brief (?:me|us)|give (?:(?:me|us) )?(?:an?|some|any|one|two|three|the)|compare|define|elaborate|clarify|summari[sz]e|"
    r"differentiate|distinguish|justify|trace the|dry run|go (?:a (?:bit|little) )?deeper|"
    r"share (?:your|some|an?|one) (?:\w+ )?(?:experience|thoughts|opinion|approach|views?|challenge|example|situation|instance|incident|story)|"
    r"(?:name|list)(?: out)? (?:some|any|a few|two|three|four|five|six|all|the)|mention (?:some|any|a few|two|three|four|five)|"
    r"show (?:me|us) how|(?:introduce|rate) yourself|hear (?:about|how|why|what)|know (?:about|how|why|what|if|whether)|"
    r"understand (?:how|why|what)|help (?:me|us) understand|write (?:(?:me|us) )?(?:an?|the|some) (?!e?mail\b|message\b|note\b)|write down (?:an?|the) (?:pseudo ?)?(?:code|query)|"
    r"(?:draw|sketch)(?: out)? (?:an?|the) |implement |design (?!looks|is|was|patterns?|team|review|docs?\b))\b"
)
_DIRECT = _find(
    # What can follow a comma: "You have two tables, write a query", "I see you know Java, how do you start a thread".
    r"^(?:(?:can|could|would|will) you\b|tell (?:me|us)\b|give (?:me|us) (?:an?|some|any|one|two|three)\b|explain\b|i(?:'d like| want) you to\b|"
    r"write (?:an?|the) (?:\w+ )?(?:query|function|program|code|method|class|script|algorithm)\b|"
    r"(?:what|why|how) (?:do|does|did|would|will|can|could|should|is|are|was|were|have) (?:you|we|i|it|the|an?|your|this|that)\b)"
)
_ASPECTS = (
    r"(?:types?|kinds?|ways|steps|stages|phases|layers|levels|principles|properties|features|characteristics|(?:dis)?advantages|benefits|"
    r"drawbacks|limitations|differences?|pros|uses|applications|examples?|concepts|components|reasons|(?:time|space) complexity)"
)
_ASPECT = _find(
    # "State the ACID properties", and "Difference between a list and a tuple" without a verb.
    rf"^(?:(?:give|tell|name|list|mention|state|discuss|outline)\b(?: \w+){{0,4}} {_ASPECTS}\b|"
    r"(?:one|an|any|another|some)(?: more)?(?: \w+)? examples?\b|"
    rf"(?:the |what |main |key |basic )*{_ASPECTS} (?:between|of|in)\b(?!.*\b(?:is|are|was|were|has|have|had|will|can|should|looks?|makes?|depends?)\b))"
)
_WORK = (
    r"(?:reverse|sort|find|print|check|count|swap|merge|remove|convert|calculate|detect|rotate|delete|search|solve|optimi[sz]e|add|insert|"
    r"traverse|generate|return)\b"
)
_EXERCISE = _find(
    # "Reverse a linked list": a task from an interview or a lesson, given in one sentence.
    rf"^(?:(?:can|could|would) you |i(?:'d like| want) you to |try to )?(?:{_WORK}.*\b(?:arrays?|strings?|linked lists?|(?:binary|search) trees?|"
    r"nodes|matri(?:x|ces)|palindromes?|anagrams?|sub(?:string|array)s?|fibonacci|factorials?|primes?|vowels?|two sum|(?:two|three) numbers|"
    r"number is|(?:largest|smallest|maximum|minimum|missing|common|repeated) (?:number|element|value|character|word)s?|"
    r"this (?:code|query|function|list|problem|program))|(?:create|build|make) an? (?:\w+ )?(?:class|function|program|query)|"
    r"(?:take|read|accept) an? (?:number|string|array|list|integer|sentence|word|matrix)|"
    r"(?:modify|change|improve|extend|rewrite|refactor) (?:your|the|this) (?:solution|code|query|function|program|approach)|"
    r"(?:sort|reverse|solve|optimi[sz]e|rewrite|write|do) (?:it|this|that) (?:without|using|in (?!the\b|an?\b|my\b|your\b)))\b"
)
_GIVEN = _find(
    # "Given an array of numbers, return the two that add up to ten".
    rf"^(?:given|consider|suppose|assume|imagine|let's (?:say|assume)|you (?:have|are given|get)|there (?:is|are))\b.*, (?:please |now )?{_WORK}"
)
_TASK = _find(
    # Something to do after or beside the talk, not something to say.
    r"\b(?:tomorrow|later|tonight|next week|after (?:the|this) (?:call|meeting)|in the (?:chat|ticket|doc\w*|sheet|config|mail|email))$|"
    r"^give (?:(?:me|us) )?(?:(?:a|one|two|five|ten|some|the) )?(?:more )?(?:seconds?|secs?|minutes?|moment|time|link|file|access|call|hand|thumbs up)\b|"
    r"^give\b.*\b(?:seconds|minutes|hours|days)\b"
)
_NOTHING = (
    r"(?:the|an?|your|my|our|his|her|their|its|it|this|that|these|those|them|him|me|us|you|we|they|he|she|i|why|how|what|when|where|"
    r"which|who|if|is|are|was|to|and|or|of|in|on|at|for|with|about|by|so|not|up|out|down|now|then|here|there|new|next|wrong|going|"
    r"happening|left|more|else|good|best|better|missing|different|pending|needed|later|today|tomorrow|again|first|exactly|\w+ly)$"
)
"""Last words that do not say what is asked about."""
_SHORT = _find(
    # "Explain closures", "What's polymorphism?": two words are enough when the second one names something.
    rf"^(?:(?:explain|describe|define|implement|what's) (?!{_NOTHING})\S+|design (?-i:[A-Z])\S+|\S+ or (?-i:[A-Z])\S+|"
    r"(?:explain|describe|clarify|summari[sz]e|prove|optimi[sz]e) (?:it|that|this|them)|compare (?:both|them|these|those)|"
    r"(?:introduce|describe) yourself|elaborate(?: please)?|go deeper|name (?:some|a few|two|three|four|five)|(?:time|space) complexity|"
    r"which one|then what|and (?:why|how))$"
)
_SHORT_MARKED = _find(
    rf"^(?:why us|what else|and then|meaning|(?:what|where|when|why|how) exactly|(?:why|and|okay,? and|so,? and) (?!{_NOTHING})[^\s,]+)$"
)
_ECHO = _find(
    # "You there?", "All good?", "Next slide?": the mark alone does not make a question of two words.
    rf"\b(?:{_NOTHING}|(?:how's|why|and|you|everyone|everybody|anyone|anybody|guys|we|i|he|she|they|it|this|that|one|else|all|good|okay|ok|"
    r"right|correct|fine|clear|sense|sure|really|serious|ready|done|sorry|hello|hi|hey|yes|no|yeah|not|slide|screen|now|today|tomorrow|"
    r"minutes?|seconds?|again|here|there|new|up|next|questions?|doubts?|please|coffee|lunch|morning|evening)\b)"
)
_MISHEARD = _find(
    # "Canan you explain", "can uh you tell me": a stumble at the beginning must not hide a request.
    r"^(?:ca|kan|cu|cou|kou|wou|wi)\w* (?:\w+ ){0,2}you (?:\w+ )?(?:tell (?:me|us)|explain|describe|define|compare|give (?:me|us)|walk (?:me|us)|"
    r"show (?:me|us)|write|talk about|clarify|summari[sz]e|elaborate)\b"
)
_WONDERS = _find(
    r"\b(?:i(?:'m| am| was)? (?:wonder(?:ing)?|curious)|do you (?:know|think)|any idea|what do you think|how about|what about)\b"
)
_WANTS = _find(r"\b(?:i|we)(?:'d| would)? (?:want|like|love) to (?:know|understand)\b")
_SMALL_TALK = _find(
    r"^(?:(?:can|could|will|would) (?:you|anyone|anybody|we) (?:(?:all|please|just|also|now) )*(?:hear|see|start|begin|mute|unmute|repeat|wait|"
    r"hold|share (?:your|the|my) screen|turn (?:on|off)|speak (?:up|louder|slowly|slower)|join (?:the|us|again|back|from|on))\b|"
    r"(?:can|could|will|would) (?:everyone|everybody)\b|can i (?:share|start|begin)|"
    r"(?:is|are) (?:everyone|everybody|anyone|you guys|you all|you|we) (?:there|here|ready|on mute|muted|good|okay|ok|all here)\b|"
    r"are you (?:kidding|joking|serious)\b|can you (?:guys |all )?believe\b|is (?:this|it|that) (?:working|on|visible|audible)\b|"
    r"how (?:are|is) (?:you|everyone|everybody|it going|things)\b(?! (?!doing)\w+ing\b)|how(?:'s| is) it going|how do you do|what's up|"
    r"how (?:is|was) your (?:day|lunch|dinner|weekend|morning|evening|holidays?|vacation|trip|journey)\b|"
    r"(?:is|does|do|are) (?:that|this|it|you) (?:okay|ok|fine|good|make sense|work for you|all right)\b|"
    r"(?:shall|should|can|why don't) we (?:start|begin|move on|get started|continue|wrap|take a|go (?:ahead|on|back|to))\b|"
    r"(?:am|can) i (?:audible|be heard)|is my (?:screen|audio|mic\w*|video) |can you (?:see|hear) (?:my|me)|"
    r"any(?:one)? (?:else|questions)|do(?:es)? any(?:one|body) have (?:any )?(?:questions|comments)|will do\b|did you (?:sleep|have a good))"
)
_STATEMENT = _find(
    # "What we usually do is deploy", "How it works is that": the answer is in the sentence.
    r"^(?:(?:what|how|why|where|when) (?:i|we|you|he|she|they|it|this|that|these|those) (?:(?:usually|really|actually|also|just|always|all|basically) )*"
    r"(?!(?:is|are|am|was|were|will|would|can|could|should|have|has|had|may|might|think|feel|believe)\b)[\w']+"
    r"(?: (?!(?:if|when|while|after|where|what|why|how|that (?!is\b|was\b))\b)[\w']+){0,6} (?:is|was)\b|"
    r"(?:what|how|why|where|when) (?:the|our|your|my|i'm|we're|you're|they're|we|you|they|i)\b(?: [\w']+)*? (?:do|does|did|doing|matters|happens?|"
    r"works?|worked|said|building|using|handled?|stores?)(?: (?!(?:if|when|while|after|where|what|why|how|that)\b)[\w']+){0,4} (?:is|was)\b|"
    r"what (?:happens|happened|matters)(?: now| then| here)? (?:is|was)\b|what (?:\w+ ){1,3}(?:me|us)(?: most)? (?:is|was)\b|"
    r"how to(?: (?!(?:if|when|whether|that|where)\b)\w+){1,6} (?:is|was)\b|how \w+ ever\b|(?:what|how|why|where|when)\b.*\bdepends on \w|"
    r".*\bis (?:because|something)\b)"
)
_NOT_ASKED = _find(
    r"^(?:what (?:a|an) \w+|(?:when|while|where|which|who|what|how) (?:we|i|you|they|he|she|it)\b(?!.*\?)"
    r"(?!.*\b(?:do|does|did|is|are|can|should|would|will|could|have)\b)|"
    r"which (?:is|was|means|makes|will|has|would|reminds) |that is why|who (?:knows|cares)(?:,|$)|(?:what|how) about (?:it|that|this)$|"
    r"tell me about it\b|(?:describe|define|explain|compare|design) (?:is|are|was|were|has|means)\b|"
    r"don't (?!(?:you|we|they|i|the|your|these|those|people)\b)|"
    r"do (?:the needful|(?:stay|let|join|come|note|remember|share|send|check|keep|take|call|try|mention|update)\b)|"
    # "Will send you the invite", "Could have been worse": a question names somebody after the first word.
    r"(?:will|would|could|should|might|may) (?:have|be|love|like|need|send|share|get|let|try|take|come|call|check|update|ping|say)\b|"
    r"(?:do|have|is|are|was|were|has|had|will|did) (?:not|to|been|be)\b|have (?:an?|fun)\b|"
    # The rest of a sentence that was cut: "the migration" and then "is almost finished".
    r"(?:is|are|was|were|has|have|had) (?:almost|already|just|still|also|very|really|going|being|done|finished|ready|what|why|how|where|when|because)\b|"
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
    r"timeline|release|roadmap|sprint|milestone|budget)|projects? (?:that |which )?you|you (?:worked|work|built|build|led|contributed|achieved)|challenges? (?:you|did you)|"
    r"(?:about|introduce|describe|rate) yourself|strengths?|weakness(?:es)?|why should we|why do you want)\b"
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
_ADDED = _find(
    # "What is a closure? Give an example.": says nothing without the question before it, so it belongs to that one.
    r"^(?:(?:with|without|using|in|for) \S+(?: \S+){0,3}|(?:an?|one|any|some) (?:\w+ )?examples?(?: please)?|"
    r"(?:(?:can|could) you )?(?:(?:give|show|tell|take) (?:(?:me|us) )?(?:an?|one|some|any|two|the) (?:\w+ ){0,3}examples?|"
    r"(?:explain|elaborate|describe|justify|clarify)(?: (?:it|that|this|them|why|how|briefly|in|with|clearly|properly|more)\b.*)?)|"
    r"(?:why|how|where|when|which one|what else)(?: exactly| so| not)?|"
    r"(?:what|why|how|when|where|which|who|is|are|does|do|did|can|could|would|should)\b.* (?:it|its|them|those|these|they|both)\b.*)$"
)
_UNFINISHED = _find(
    r"\b(?:is|are|the|a|an|and|or|if|whether|your|my|our|(?<!proud |aware |think |heard )of|because|um+|uh+)$"
)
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
    whole = sentence.strip(" ,.?!")
    bare = _LEAD.sub("", whole).strip(" ,.")
    has_mark = sentence.rstrip().endswith("?")
    if _SMALL_TALK.search(bare):
        return False
    if _SHORT.search(bare) or _SHORT.search(whole):
        return True
    if len(bare.split()) < 3:
        return has_mark and _is_asked_shortly(whole, bare)
    if has_mark:
        return True
    is_request = any(form.search(bare) for form in (_REQUESTS, _MISHEARD, _ASPECT, _EXERCISE))
    if is_request and _ENDS_WITH_IS.search(bare):
        return True
    if _UNFINISHED.search(bare) or (is_request and _TASK.search(bare)):
        return False
    is_asked = is_request or _ASKS.search(bare) or _WONDERS.search(bare)
    if is_asked and not _NOT_ASKED.search(bare) and not _STATEMENT.search(bare):
        return True
    return bool(_WANTS.search(bare) or _GIVEN.search(bare)) or any(map(_is_direct, _clauses(bare)))


def _is_asked_shortly(whole: str, bare: str) -> bool:
    if _FOLLOW_UP.search(bare) or _SHORT_MARKED.search(whole) or _SHORT_MARKED.search(bare):
        return True
    return len(bare.split()) == 2 and not _ECHO.search(bare)


def _clauses(sentence: str) -> list[str]:
    """What follows each comma."""
    return [_LEAD.sub("", sentence[comma.end() :]) for comma in re.finditer(", ", sentence)]


def _is_direct(clause: str) -> bool:
    is_asked = len(clause.split()) >= 3 and _DIRECT.search(clause)
    return bool(is_asked) and not _SMALL_TALK.search(clause) and not _TASK.search(clause)


def categorize(question: str, *, is_soon_after_another: bool = False) -> QuestionCategory:
    bare = question.strip().rstrip("?!. ")
    if _CLARIFY.search(bare):
        return C.CLARIFICATION
    task = _LEAD.sub("", bare)
    if _CODING.search(bare) or _EXERCISE.search(task) or _GIVEN.search(task):
        return C.CODING
    if is_soon_after_another and _FOLLOW_UP.search(bare):
        return C.FOLLOW_UP
    if _PROJECT.search(bare):
        return C.PROJECT
    if _TECHNICAL.search(bare):
        return C.TECHNICAL
    return C.GENERAL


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
        found: list[Found] = []
        for position, sentence in enumerate(sentences):
            if found and _ADDED.search(_LEAD.sub("", sentence.strip()).strip(" ,.?!")):
                found[-1] = replace(found[-1], text=f"{found[-1].text} {sentence}")
                continue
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
