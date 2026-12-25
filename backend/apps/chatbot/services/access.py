"""Who may use a chat session.

- A signed-in person's session: only that person.
- A guest session: only whoever holds its token (sent as the X-Chat-Token header). The token is shown once, when the
  session is created; only its SHA-256 hash is stored. If the guest then logs in and uses the session, it becomes
  theirs and the token stops working.
Anything else gets 404, the same as a session that does not exist, so ids cannot be probed.
"""
import hashlib
import hmac
import secrets

from rest_framework.exceptions import NotFound

from ..models import ChatMessage, ChatSession
from .people import client_of, is_active

TOKEN_HEADER = "HTTP_X_CHAT_TOKEN"


def new_guest_token() -> tuple[str, str]:
    """(token for the guest, hash to store)."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def token_from(request) -> str:
    return (request.META.get(TOKEN_HEADER) or "").strip()


def can_use(session, user, token: str) -> bool:
    if session.user_id is not None:
        return is_active(user) and user.pk == session.user_id
    return bool(token and session.guest_token and hmac.compare_digest(hash_token(token), session.guest_token))


def session_for(pk, request) -> ChatSession:
    user, token = request.user, token_from(request)
    session = ChatSession.objects.filter(pk=pk).first()
    if session is None or not can_use(session, user, token):
        raise NotFound("Chat not found.")
    if session.user_id is None and is_active(user):  # a guest who has since logged in
        session.user, session.client, session.guest_token, session.audience = user, client_of(user), None, user.role
        session.save(update_fields=["user", "client", "guest_token", "audience", "updated_at"])
    return session


def message_for(pk, request) -> ChatMessage:
    message = ChatMessage.objects.select_related("session").filter(pk=pk).first()
    if message is None:
        raise NotFound("Message not found.")
    try:
        session_for(message.session_id, request)
    except NotFound:
        raise NotFound("Message not found.") from None
    return message
