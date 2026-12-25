"""The chatbot engine: one message in, one reply out.

    reply = handle_message(session, "how much is a photo shoot?", request.user)
    # {"text", "quick_replies", "links", "intent", "handover_suggested", "message_id", "confidence"} or None

Order for each message:
1. a closed session refuses messages; a handed-over session stores them for the team and the bot stays quiet (None);
2. "cancel" or "talk to a person" always win, even inside a guided flow;
3. an open guided flow (flows.py) takes the message;
4. rule intents (intents.py), then the FAQ (matching.py), then llm.generate_reply (off today);
5. nothing matched: say so. On the second miss in a row, offer a person instead of guessing.

Safety, applied here and in answers.py / flows.py:
- project, invoice and deliverable answers need a signed-in, active client, and only read that client's rows. The role
  is checked again on every message from `user` (the person sending it), never from what the session remembers;
- replies never name crew or freelancers;
- the bot never confirms a booking, a date or a discount, and availability is labelled indicative.
"""
from django.db import transaction
from django.utils import timezone

from apps.manager.exceptions import RuleViolation

from ..models import ChatMessage, ChatSession
from . import flows, intents, llm
from .answers import PERSONAL_ANSWERS, availability_reply, packages_reply
from .dates import find_date
from .matching import active_articles, rank, threshold
from .people import client_of, describe, is_active, tell_team
from .replies import (LINK_LOGIN, QR_AVAILABILITY, QR_DELIVERABLES, QR_ENQUIRY, QR_HOW_BOOKING, QR_HUMAN, QR_INVOICE,
                      QR_PACKAGES, QR_PROJECT, Reply)

MAX_LENGTH = 1000
MISSES_BEFORE_HANDOVER = 2
STUDIO_HOURS = "Monday to Friday, 9am to 6pm"

SENDER_USER, SENDER_BOT, SENDER_MANAGER = "user", "bot", "manager"


def menu(user) -> list[str]:
    if client_of(user):
        return [QR_PROJECT, QR_INVOICE, QR_DELIVERABLES, QR_PACKAGES, QR_ENQUIRY, QR_HUMAN]
    return [QR_PACKAGES, QR_AVAILABILITY, QR_ENQUIRY, QR_HOW_BOOKING, QR_HUMAN]


def welcome(user) -> Reply:
    client = client_of(user)
    if client:
        name = user.first_name or client.display_name
        text = (f"Hi {name}! I'm the Lova assistant. I can check your projects, invoices and files, "
                "answer questions about our packages, or help you start a new enquiry.")
    else:
        text = ("Hi! I'm the Lova assistant. I can answer questions about our services and packages, give you an "
                "indicative idea of whether a date is free, and help you start an enquiry.")
    return Reply(text, intents.GREETING, menu(user))


# ---- Sessions ----------------------------------------------------------------------------

def save_bot(session, reply: Reply) -> ChatMessage:
    return ChatMessage.objects.create(
        session=session, sender=SENDER_BOT, message_text=reply.text, intent=reply.intent, confidence=reply.confidence,
        faq=reply.faq, extras={"quick_replies": reply.quick_replies, "links": reply.links,
                               "handover_suggested": reply.handover_suggested},
    )


def reply_payload(message: ChatMessage, reply: Reply) -> dict:
    return {**reply.as_dict(), "message_id": message.pk, "confidence": reply.confidence}


@transaction.atomic
def start_session(user, *, guest_token_hash: str | None = None):
    """Create a session with its welcome message. Returns (session, welcome payload)."""
    signed_in = is_active(user)
    client = client_of(user)
    session = ChatSession.objects.create(
        user=user if signed_in else None, client=client, guest_token=None if signed_in else guest_token_hash,
        audience=user.role if signed_in else "visitor",
    )
    reply = welcome(user)
    return session, reply_payload(save_bot(session, reply), reply)


def hand_over(session, user) -> Reply:
    already = session.is_handed_over
    session.status = ChatSession.Status.HANDED_OVER
    session.handed_off = True
    session.flow = None
    if not already:
        tell_team(f"{describe(session, user)} asked to talk to a person in the chat.", title="Chat handed over",
                  kind="chat_handover", link=f"/manager/chats/{session.pk}")
    text = f"I've passed this chat to the team. Someone will reply here during studio hours ({STUDIO_HOURS})."
    if not client_of(user):
        text += " If you would like a call or an email instead, leave your phone number or email address here."
    return Reply(text, intents.TALK_TO_HUMAN, [], [], handover_suggested=True)


# ---- Answering -----------------------------------------------------------------------------

def personal(intent: str, user) -> Reply:
    client = client_of(user)
    if client:
        return PERSONAL_ANSWERS[intent](client)
    if is_active(user):
        return Reply("I can only look up project, invoice and file details for client accounts. "
                     "Please use your own portal for your work.", intent, [QR_PACKAGES, QR_HUMAN])
    return Reply("Please log in to your client account so I can look up your projects, invoices and files. "
                 "I can only show you your own details.", intent, [QR_PACKAGES, QR_HUMAN], [LINK_LOGIN])


def answer(session, text: str, user, intent: str | None) -> Reply:
    if intent == intents.GREETING:
        return Reply(welcome(user).text, intent, menu(user))
    if intent == intents.THANKS:
        return Reply("You're welcome! Is there anything else I can help with?", intent, menu(user))
    if intent in intents.PERSONAL_INTENTS:
        return personal(intent, user)
    if intent == intents.PACKAGES_PRICING:
        return packages_reply(text)
    if intent == intents.AVAILABILITY:
        day = find_date(text, timezone.localdate())
        return availability_reply(day, timezone.localdate()) if day else flows.start_availability(session)
    if intent == intents.START_ENQUIRY:
        return flows.start_enquiry(session, text, user)

    ranked = rank(text, active_articles())
    best = ranked[0] if ranked else None
    if best and best.confidence >= threshold():
        return Reply(best.article.answer, intents.FAQ, [QR_PACKAGES, QR_ENQUIRY, QR_HUMAN],
                     confidence=round(best.confidence, 3), faq=best.article)

    generated = llm.generate_reply(text, candidates=[m.article for m in ranked[:3]], user=user)
    if generated:
        return Reply(generated, intents.FAQ, [QR_HUMAN], confidence=None)
    return miss(session, best)


def miss(session, best) -> Reply:
    """No confident answer. Never guess: ask again, and after the second miss in a row offer a person."""
    session.miss_streak += 1
    confidence = round(best.confidence, 3) if best else 0.0
    if session.miss_streak >= MISSES_BEFORE_HANDOVER:
        return Reply("I'm not confident I have the right answer to that, and I don't want to guess. "
                     "Would you like me to pass this chat to a member of the team?",
                     intents.UNKNOWN, [QR_HUMAN, QR_PACKAGES, QR_ENQUIRY], handover_suggested=True, confidence=confidence)
    suggestions = [best.article.question] if best and best.confidence >= threshold() / 2 else []
    return Reply("Sorry, I'm not sure I understood that. Could you put it another way? These might help:",
                 intents.UNKNOWN, suggestions + [QR_PACKAGES, QR_ENQUIRY, QR_HUMAN], confidence=confidence)


def route(session, text: str, user) -> Reply:
    intent = intents.detect_intent(text)
    if intent == intents.TALK_TO_HUMAN:
        return hand_over(session, user)
    if session.flow:
        if flows.wants_out(text):
            session.flow = None
            return Reply("No problem, I've stopped that. What else can I help with?", intents.UNKNOWN, menu(user))
        reply = flows.step(session, text, user)
        if reply is not None:
            return reply
    return answer(session, text, user, intent)


@transaction.atomic
def handle_message(session, text: str, user) -> dict | None:
    """Store the message, work out the reply, store it, and return it (None while a person has the chat)."""
    text = (text or "").strip()
    if not text:
        raise RuleViolation("Type a message first.", field="text", code="empty_message")
    if len(text) > MAX_LENGTH:
        raise RuleViolation(f"Keep messages to {MAX_LENGTH} characters or fewer.", field="text", code="too_long")
    session = ChatSession.objects.select_for_update().get(pk=session.pk)
    if session.status == ChatSession.Status.CLOSED:
        raise RuleViolation("This chat has ended. Please start a new one.", code="chat_closed")

    if session.is_handed_over:
        ChatMessage.objects.create(session=session, sender=SENDER_USER, message_text=text, intent="")
        session.save(update_fields=["updated_at"])
        return None

    user_msg = ChatMessage.objects.create(session=session, sender=SENDER_USER, message_text=text)
    reply = route(session, text, user)
    if reply.intent != intents.UNKNOWN:
        session.miss_streak = 0
    user_msg.intent = reply.intent
    user_msg.confidence = reply.confidence
    user_msg.save(update_fields=["intent", "confidence", "updated_at"])
    bot = save_bot(session, reply)
    session.save(update_fields=["miss_streak", "flow", "status", "handed_off", "updated_at"])
    return reply_payload(bot, reply)
