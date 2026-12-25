"""Public chatbot API, for guests and signed-in users of any role. The logic is in services/; these views only check
input and access.

POST /api/chat/sessions/                 -> 201 {id, status, guest_token (guests only, shown once), welcome}
GET  /api/chat/sessions/{id}/            -> {id, status, started_at, last_activity, messages: [...]}
POST /api/chat/sessions/{id}/messages/   {text}  -> 201 {session: {id, status}, reply: {...} | null}
POST /api/chat/messages/{id}/feedback/   {feedback: up|down|none}  -> {id, feedback}

Guests send their token in the X-Chat-Token header. Errors use the usual body: {"text": "..."} or {"detail": "..."}.
"""
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.manager.exceptions import RuleViolation

from .serializers import ChatSessionSerializer, FeedbackInputSerializer, MessageInputSerializer
from .services import access, engine
from .services.people import is_active
from .throttles import ChatIPThrottle, ChatMessageThrottle, ChatSessionThrottle


class PublicChatView(APIView):
    permission_classes = [AllowAny]


class SessionCreateView(PublicChatView):
    throttle_classes = [ChatSessionThrottle]

    def post(self, request):
        token, token_hash = (None, None) if is_active(request.user) else access.new_guest_token()
        session, welcome = engine.start_session(request.user, guest_token_hash=token_hash)
        body = {"id": session.pk, "status": session.status, "welcome": welcome}
        if token:
            body["guest_token"] = token
        return Response(body, status=status.HTTP_201_CREATED)


class SessionDetailView(PublicChatView):
    def get(self, request, pk):
        return Response(ChatSessionSerializer(access.session_for(pk, request)).data)


class MessageCreateView(PublicChatView):
    throttle_classes = [ChatMessageThrottle, ChatIPThrottle]

    def post(self, request, pk):
        session = access.session_for(pk, request)
        data = MessageInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        reply = engine.handle_message(session, data.validated_data["text"], request.user)
        session.refresh_from_db(fields=["status", "handed_off"])
        state = "handed_over" if session.is_handed_over and session.status == "open" else session.status
        return Response({"session": {"id": session.pk, "status": state}, "reply": reply}, status=status.HTTP_201_CREATED)


class FeedbackView(PublicChatView):
    throttle_classes = [ChatIPThrottle]

    def post(self, request, pk):
        message = access.message_for(pk, request)
        if message.sender != engine.SENDER_BOT:
            raise RuleViolation("You can only rate the assistant's replies.", code="not_a_bot_message")
        data = FeedbackInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        message.feedback = data.validated_data["feedback"]
        message.save(update_fields=["feedback", "updated_at"])
        return Response({"id": message.pk, "feedback": message.feedback})
