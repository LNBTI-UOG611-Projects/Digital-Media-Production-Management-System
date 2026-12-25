"""Match a question to an FAQ article, with a small pure-Python TF-IDF (standard library only).

    best = best_match("how much is the deposit?")   # -> Match(article, confidence) or None
    if best and best.confidence >= threshold(): ...

Each article is indexed from its question and keywords (twice: they are written for matching) plus its category.
The confidence is the cosine similarity of the question and the article (0 to 1), with a small boost when one of the
article's keyword phrases appears word for word. Change the cut-off with settings.CHATBOT_FAQ_THRESHOLD.
"""
import math
import re
from collections import Counter
from dataclasses import dataclass

from django.conf import settings

DEFAULT_THRESHOLD = 0.25
PHRASE_BOOST = 0.15  # per keyword phrase (two words or more) found in the question, at most two

STOPWORDS = frozenset("""
a about am an and any anything are as at be been but by can could did do does doing for from get got had has have
hello hi hey how i i'm if in into is it its just let me more much my of on or our please so some still tell than
thank thanks that the their them then there these they this those to too up us want was we what when where which
who why will with would you your yours
""".split())

# Words people use for the same thing. Both sides are normalised before the lookup.
SYNONYMS = {
    "cost": "price", "costs": "price", "fee": "price", "fees": "price", "rate": "price", "rates": "price",
    "pricing": "price", "charge": "price", "charges": "price", "expensive": "price", "cheap": "price",
    "edit": "revision", "edits": "revision", "change": "revision", "changes": "revision", "amend": "revision",
    "redo": "revision", "fix": "revision", "tweak": "revision",
    "deadline": "turnaround", "delivery": "turnaround", "deliver": "turnaround", "long": "turnaround",
    "ready": "turnaround", "wait": "turnaround",
    "advance": "deposit", "upfront": "deposit", "downpayment": "deposit",
    "cancel": "cancellation", "cancelling": "cancellation", "canceling": "cancellation", "refund": "cancellation",
    "postpone": "reschedule", "move": "reschedule",
    "open": "hours", "opening": "hours", "close": "hours", "closing": "hours", "weekend": "hours",
    "phone": "contact", "email": "contact", "call": "contact", "reach": "contact", "address": "contact",
    "located": "location", "where": "location",
    "photo": "photography", "photos": "photography", "photographer": "photography", "pictures": "photography",
    "video": "videography", "videos": "videography", "videographer": "videography", "film": "videography",
    "voiceover": "voice", "narration": "voice", "narrator": "voice",
    "presenter": "presenting", "host": "presenting", "mc": "presenting", "anchor": "presenting",
    "link": "link", "links": "link", "download": "link", "files": "file",
    "freelance": "freelancer", "freelancing": "freelancer", "join": "freelancer", "career": "job", "careers": "job",
    "jobs": "job", "vacancy": "job", "vacancies": "job",
}

_TOKEN = re.compile(r"[a-z0-9]+")


def _stem(word: str) -> str:
    """A very light stemmer: enough to match "packages" with "package" and "booking" with "book"."""
    for suffix, keep in (("ies", "y"), ("ing", ""), ("ed", ""), ("es", ""), ("s", "")):
        if len(word) > len(suffix) + 3 and word.endswith(suffix):
            if suffix == "es" and not word.endswith(("ses", "xes", "ches", "shes")):
                continue
            return word[: -len(suffix)] + keep
    return word


def normalise(text: str) -> str:
    """Lower case, straight quotes, "voice-over" -> "voiceover", runs of spaces collapsed."""
    text = text.lower().replace("’", "'").replace("‘", "'")
    text = re.sub(r"(\w)-(\w)", r"\1\2", text)
    return re.sub(r"\s+", " ", text).strip()


def tokens(text: str) -> list[str]:
    out = []
    for word in _TOKEN.findall(normalise(text).replace("'", "")):
        if word in STOPWORDS or len(word) < 2:
            continue
        word = SYNONYMS.get(word, word)
        out.append(SYNONYMS.get(_stem(word), _stem(word)))
    return out


def keyword_phrases(article) -> list[str]:
    return [normalise(k) for k in (article.keywords or "").split(",") if k.strip()]


def _doc_tokens(article) -> list[str]:
    keyword_text = " ".join(keyword_phrases(article))
    return 2 * tokens(article.question) + 2 * tokens(keyword_text) + tokens(article.category or "")


@dataclass
class Match:
    article: object
    confidence: float


def threshold() -> float:
    return float(getattr(settings, "CHATBOT_FAQ_THRESHOLD", DEFAULT_THRESHOLD))


def rank(text: str, articles) -> list[Match]:
    """Every article with a score above zero, best first."""
    articles = list(articles)
    query = Counter(tokens(text))
    if not query or not articles:
        return []
    docs = [Counter(_doc_tokens(a)) for a in articles]
    n = len(docs)
    df = Counter(t for d in docs for t in d)
    idf = {t: math.log((n + 1) / (df.get(t, 0) + 1)) + 1 for t in set(df) | set(query)}

    def vector(counts):
        return {t: (1 + math.log(c)) * idf[t] for t, c in counts.items()}

    q = vector(query)
    q_norm = math.sqrt(sum(v * v for v in q.values()))
    plain = " " + normalise(re.sub(r"[^a-z0-9\s'-]", " ", text.lower())) + " "
    out = []
    for article, doc in zip(articles, docs):
        d = vector(doc)
        dot = sum(v * d.get(t, 0.0) for t, v in q.items())
        if not dot:
            continue
        cosine = dot / (q_norm * math.sqrt(sum(v * v for v in d.values())))
        phrases = sum(1 for p in keyword_phrases(article) if " " in p and f" {p} " in plain)
        out.append(Match(article, min(1.0, cosine + PHRASE_BOOST * min(phrases, 2))))
    out.sort(key=lambda m: (-m.confidence, getattr(m.article, "sort_order", 0), m.article.pk or 0))
    return out


def active_articles():
    from apps.chatbot.models import FaqArticle
    return FaqArticle.objects.filter(is_active=True)


def best_match(text: str, articles=None) -> Match | None:
    """The best article, whatever its confidence (compare with threshold() before using it)."""
    ranked = rank(text, active_articles() if articles is None else articles)
    return ranked[0] if ranked else None
