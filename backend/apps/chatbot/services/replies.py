"""The shape of a bot reply, and the wording the bot reuses."""
from dataclasses import dataclass, field

# Quick replies the widget shows as buttons. Each sends its own text as the next message.
QR_PACKAGES = "Packages and prices"
QR_COMPARE = "Compare two packages"
QR_AVAILABILITY = "Check a date"
QR_ENQUIRY = "Start an enquiry"
QR_PROJECT = "My project status"
QR_INVOICE = "My invoice balance"
QR_DELIVERABLES = "My photos and videos"
QR_HUMAN = "Talk to a person"
QR_HOW_BOOKING = "How does booking work?"
QR_CANCEL_FLOW = "Cancel"

STUDIO_CONFIRMS = "The studio will confirm the date, price and any discount with you. This chat cannot confirm a booking."
INDICATIVE = "Indicative only"

LINK_LOGIN = {"label": "Log in", "href": "/login"}
LINK_ENQUIRY_FORM = {"label": "Open the request form", "href": "/client/requests/new"}


@dataclass
class Reply:
    text: str
    intent: str
    quick_replies: list[str] = field(default_factory=list)
    links: list[dict] = field(default_factory=list)
    handover_suggested: bool = False
    confidence: float | None = None
    faq: object = None  # the FaqArticle answered, if any

    def as_dict(self) -> dict:
        return {"text": self.text, "quick_replies": self.quick_replies, "links": self.links,
                "intent": self.intent, "handover_suggested": self.handover_suggested}


def lkr(value) -> str:
    """"LKR 50,000", the same as the frontend's money format."""
    return f"LKR {round(float(value)):,}"


def nice_date(d) -> str:
    return f"{d:%a} {d.day} {d:%b %Y}"
