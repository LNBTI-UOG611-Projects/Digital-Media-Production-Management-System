"""Work out what a chat message is asking for, with an ordered list of rules: the first rule that matches wins.

    detect_intent("where are my photos?")   # -> "deliverable_status"
    detect_intent("how do I pay?")          # -> None: not a rule intent, so the engine tries the FAQ next

To add an intent: add a Rule to RULES (order matters: put specific rules before general ones) and a test in
tests/test_intents.py. "faq" and "unknown" are not rules: the engine sets them after FAQ matching.
"""
import re
from dataclasses import dataclass, field

from .matching import normalise

FAQ = "faq"
UNKNOWN = "unknown"
GREETING = "greeting"
THANKS = "thanks"
TALK_TO_HUMAN = "talk_to_human"
INVOICE_BALANCE = "invoice_balance"
DELIVERABLE_STATUS = "deliverable_status"
PROJECT_STATUS = "project_status"
AVAILABILITY = "availability"
START_ENQUIRY = "start_enquiry"
PACKAGES_PRICING = "packages_pricing"

ALL_INTENTS = (FAQ, PACKAGES_PRICING, AVAILABILITY, START_ENQUIRY, PROJECT_STATUS, INVOICE_BALANCE,
               DELIVERABLE_STATUS, TALK_TO_HUMAN, GREETING, THANKS, UNKNOWN)
PERSONAL_INTENTS = (PROJECT_STATUS, INVOICE_BALANCE, DELIVERABLE_STATUS)  # need a signed-in client

# "my", "our", "i owe": the person is asking about their own records, not how things work in general.
_MINE = r"\b(my|mine|our|ours|i owe|we owe|i have to pay|do i owe)\b"


@dataclass
class Rule:
    intent: str
    any_of: list[str]                                 # one of these patterns must match
    all_of: list[str] = field(default_factory=list)   # and every one of these
    none_of: list[str] = field(default_factory=list)  # and none of these
    max_words: int | None = None                      # only short messages (for greetings and thanks)

    def matches(self, text: str) -> bool:
        if self.max_words is not None and len(text.split()) > self.max_words:
            return False
        return (any(re.search(p, text) for p in self.any_of)
                and all(re.search(p, text) for p in self.all_of)
                and not any(re.search(p, text) for p in self.none_of))


RULES: list[Rule] = [
    Rule(TALK_TO_HUMAN, [
        r"\b(human|real person|live person|an agent|live agent|staff member|team member|customer service)\b",
        r"\b(speak|talk|chat)\s+(to|with)\s+(a|an|the|your|someone|somebody|manager|staff|team)\b",
        r"\bcall me( back)?\b", r"\bcontact me\b", r"^(agent|human|operator)$",
    ], none_of=[r"\bhow (do|can) i (contact|reach|call)\b"]),
    Rule(INVOICE_BALANCE, [
        r"\b(invoices?|balance|outstanding|amount due|owe|unpaid|overdue|bill)\b",
    ], all_of=[_MINE], none_of=[r"\bhow (do|can|should) (i|we) pay\b"]),
    Rule(INVOICE_BALANCE, [r"\b(how much|what) do (i|we) (still )?owe\b", r"\boutstanding balance\b", r"\bmy balance\b"]),
    Rule(DELIVERABLE_STATUS, [
        r"\b(photos?|pictures?|videos?|footage|files?|deliverables?|proofs?|final link|edits?|recording|voiceover)\b",
    ], all_of=[_MINE, r"\b(where|when|ready|status|done|finished|received|get|progress|been)\b"]),
    Rule(PROJECT_STATUS, [
        r"\b(projects?|bookings?|shoots?|jobs?|orders?)\b",
    ], all_of=[_MINE, r"\b(status|stage|progress|update|updates|going|where|when|how is|how's|what's happening|show|list|see|check|view|track)\b"],
        none_of=[r"\b(cancel\w*|reschedule|change|move|postpone)\b"]),
    Rule(PROJECT_STATUS, [r"\bproject status\b", r"\bstatus of (my|our)\b"]),
    Rule(AVAILABILITY, [
        r"\b(available|availability|free|vacant|booked up|fully booked|slots?)\b",
        r"\bcheck (a |the |my |another )?dates?\b",
    ], none_of=[r"\bfree (quote|quotation|consultation)\b", r"\b(hours|opening hours)\b",
                r"\bfreelanc", r"\bopen (roles?|jobs?|positions?|vacanc)"]),
    Rule(START_ENQUIRY, [
        r"\b(start|make|send|submit|place|open)\b.{0,20}\b(an? )?(enquiry|inquiry|booking|request)\b",
        r"\b(get|need|want|request|like) (a |an )?(quote|quotation|estimate)\b",
        r"\b(i'd|i would|we'd|we would|i want|we want|i need|we need|can i|could i|can we|could we|help me|i'm ready|ready) (to |like to |want to )?(book|hire|reserve)\b",
        r"^(book|book now|enquire|enquiry|start an enquiry|get a quote)$",
    ]),
    Rule(PACKAGES_PRICING, [
        r"\b(packages?|prices?|pricing|costs?|how much|rates?|fees?|compare|comparison|vs|versus|add ?ons?|addons?|extras)\b",
    ], none_of=[r"\b(deposit|refund|cancel\w*|revisions?|late|overdue)\b"]),
    Rule(GREETING, [r"^(hi|hello|hey|hiya|howdy|ayubowan|good (morning|afternoon|evening)|greetings)\b"], max_words=4),
    Rule(THANKS, [r"\b(thanks|thank you|thank u|thx|ty|cheers|appreciate it|great help)\b"], max_words=8),
]


def prepare(text: str) -> str:
    """Lower case, hyphens joined, punctuation dropped (apostrophes kept)."""
    text = normalise(text)
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s']", " ", text)).strip()


def detect_intent(text: str) -> str | None:
    """The first rule intent that matches, or None (then the engine tries the FAQ)."""
    text = prepare(text)
    for rule in RULES:
        if rule.matches(text):
            return rule.intent
    return None
