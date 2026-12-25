"""Guided flows: short step-by-step conversations kept in ChatSession.flow.

    enquiry:      service -> date -> details -> contact (guests only) -> done
    availability: date -> indicative answer

start_*() begins a flow and returns the first question; step() takes the next message while a flow is open.
Both return a Reply and leave the new flow state on the session (None when the flow is over); the engine saves it.

A finished enquiry from a signed-in client becomes a real Enquiry (source "chatbot", status new) for the owner to
review. A guest has no client account, so their details go to the team as a notification instead. Either way the
studio confirms: the bot never books anything.
"""
import re
from datetime import date

from django.db import transaction
from django.utils import timezone

from apps.sales.models import Enquiry

from . import intents
from .answers import SERVICE_WORDS, availability_reply
from .dates import find_date
from .matching import tokens
from .people import client_of, describe, tell_team
from .replies import (LINK_ENQUIRY_FORM, QR_AVAILABILITY, QR_CANCEL_FLOW, QR_HUMAN, QR_PACKAGES, STUDIO_CONFIRMS,
                      Reply, nice_date)

ENQUIRY = "enquiry"
AVAILABILITY = "availability"
SERVICES = ["Photography", "Videography", "Voice-over", "Presenting"]
NOT_SURE = "Not sure yet"
SKIP = "Skip"
_SKIP = re.compile(r"^\s*(skip|not sure( yet)?|don'?t know|no idea|none|no|n/?a|later)\s*[.!]*\s*$", re.I)
_CANCEL = re.compile(r"^\s*(cancel|stop|quit|exit|never ?mind|start over|restart|forget it)\b", re.I)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"\+?\d[\d\s-]{7,}\d")


def wants_out(text: str) -> bool:
    return bool(_CANCEL.match(text))


def _service_in(text: str) -> str | None:
    if re.search(r"\bnot sure\b", text, re.I):
        return NOT_SURE
    words = set(tokens(text))
    for word, label in SERVICE_WORDS.items():
        if word in words:
            return label
    return None


def _ask(step: str, data: dict) -> Reply:
    if step == "service":
        return Reply("Happy to help you start an enquiry. Which service do you need?", intents.START_ENQUIRY,
                     SERVICES + [NOT_SURE, QR_CANCEL_FLOW])
    if step == "date":
        return Reply(f"{data['service']}: noted. What date do you have in mind? For example \"14 March\". "
                     "If you are not sure yet, say skip.", intents.START_ENQUIRY, [NOT_SURE, QR_CANCEL_FLOW])
    if step == "details":
        return Reply("Tell me a little about it in one message: the occasion, the location and anything else we "
                     "should know. Or say skip.", intents.START_ENQUIRY, [SKIP, QR_CANCEL_FLOW])
    # contact (guests only)
    return Reply("How should the team reach you? Please send your name and an email address or phone number.",
                 intents.START_ENQUIRY, [SKIP, QR_CANCEL_FLOW])


def _next_step(data: dict, signed_in: bool) -> str | None:
    for step in ("service", "date", "details"):
        if step not in data:
            return step
    if not signed_in and "contact" not in data:
        return "contact"
    return None


def start_enquiry(session, text: str, user) -> Reply:
    """Begin the enquiry flow, keeping anything the first message already said (a service, a date)."""
    data = {}
    if (service := _service_in(text)) and service != NOT_SURE:
        data["service"] = service
    if day := find_date(text, timezone.localdate()):
        if day >= timezone.localdate():
            data["date"] = day.isoformat()
    return _continue(session, data, user)


def _continue(session, data: dict, user) -> Reply:
    signed_in = client_of(user) is not None
    step = _next_step(data, signed_in)
    if step is None:
        session.flow = None
        return _finish_enquiry(session, data, user)
    session.flow = {"name": ENQUIRY, "step": step, "data": data}
    return _ask(step, data)


def _enquiry_step(session, text: str, user) -> Reply:
    flow = session.flow
    data, step = dict(flow.get("data") or {}), flow.get("step")
    skipped = bool(_SKIP.match(text))
    if step == "service":
        service = _service_in(text)
        if not service:
            reply = _ask("service", data)
            reply.text = "Please pick one of these services, or choose \"Not sure yet\"."
            return reply
        data["service"] = service
    elif step == "date":
        if skipped:
            data["date"] = None
        else:
            day = find_date(text, timezone.localdate())
            if day is None or day < timezone.localdate():
                reply = _ask("date", data)
                reply.text = ("That date has already passed. " if day else "I couldn't read a date there. ") + \
                    "Try something like \"14 March\" or \"2027-03-14\", or say skip."
                return reply
            data["date"] = day.isoformat()
    elif step == "details":
        data["details"] = "" if skipped else text.strip()
    elif step == "contact":
        if skipped:
            data["contact"] = ""
        elif _EMAIL.search(text) or _PHONE.search(text):
            data["contact"] = text.strip()
        else:
            reply = _ask("contact", data)
            reply.text = "I couldn't find an email address or phone number there. Please include one, or say skip."
            return reply
    return _continue(session, data, user)


def _summary(data: dict) -> str:
    day = data.get("date")
    parts = [data.get("service") or NOT_SURE,
             nice_date(date.fromisoformat(day)) if day else "date not decided"]
    return ", ".join(parts)


def _finish_enquiry(session, data: dict, user) -> Reply:
    client = client_of(user)
    summary = _summary(data)
    if client:
        service = data.get("service")
        with transaction.atomic():
            enquiry = Enquiry.objects.create(
                client=client, source="chatbot", request_type=Enquiry.RequestType.QUOTATION,
                service_type=service if service in SERVICES else "Not sure yet",
                event_date=data.get("date") or None, details=data.get("details") or "",
            )
        tell_team(f"{client.display_name} sent an enquiry through the chat: {summary} (#{enquiry.pk}). Please review it.",
                  title="New chat enquiry", kind="enquiry", link=f"/manager/enquiries?id={enquiry.pk}")
        text = (f"Thanks! Your enquiry #{enquiry.pk} ({summary}) is with the team. They will send you a quotation. "
                f"{STUDIO_CONFIRMS}")
        return Reply(text, intents.START_ENQUIRY, [QR_PACKAGES, QR_HUMAN],
                     [{"label": "See my quotations", "href": "/client/quotations"}])

    details = data.get("details") or "no details given"
    contact = data.get("contact") or "no contact details given: reply in the chat"
    tell_team(f"{describe(session, user)} sent an enquiry through the chat: {summary}. Details: {details}. "
              f"Contact: {contact}.", title="New chat enquiry", kind="chat_enquiry", link=f"/manager/chats/{session.pk}")
    follow = ("The team will get back to you on the details you gave." if data.get("contact")
              else "The team will reply here in this chat during studio hours.")
    text = f"Thanks! I've passed your enquiry ({summary}) to the team. {follow} {STUDIO_CONFIRMS}"
    return Reply(text, intents.START_ENQUIRY, [QR_PACKAGES, QR_AVAILABILITY],
                 [LINK_ENQUIRY_FORM] if user and user.is_authenticated else [{"label": "Create an account", "href": "/register"}])


def start_availability(session) -> Reply:
    session.flow = {"name": AVAILABILITY, "step": "date"}
    return Reply("Which date would you like me to check? For example \"14 March\" or \"next Friday\".",
                 intents.AVAILABILITY, [QR_CANCEL_FLOW, QR_HUMAN])


def _availability_step(session, text: str) -> Reply | None:
    day = find_date(text, timezone.localdate())
    if day is None:
        if intents.detect_intent(text) not in (None, intents.AVAILABILITY):
            session.flow = None  # they moved on to something else: let the engine answer it
            return None
        return Reply("I couldn't read a date there. Try \"14 March\", \"2027-03-14\" or \"next Friday\".",
                     intents.AVAILABILITY, [QR_CANCEL_FLOW, QR_HUMAN])
    session.flow = None
    return availability_reply(day, timezone.localdate())


def step(session, text: str, user) -> Reply | None:
    """Feed a message to the open flow. None means the flow let go and the engine should answer normally."""
    name = (session.flow or {}).get("name")
    if name == ENQUIRY:
        return _enquiry_step(session, text, user)
    if name == AVAILABILITY:
        return _availability_step(session, text)
    session.flow = None
    return None
