from rest_framework import serializers

from .models import ChatMessage, ChatSession
from .services.engine import MAX_LENGTH

USER_SENDERS = ("user", "client", "visitor")  # older rows from the client portal chat say client or visitor


class MessageInputSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=MAX_LENGTH, trim_whitespace=True, error_messages={
        "max_length": f"Keep messages to {MAX_LENGTH} characters or fewer.",
        "blank": "Type a message first.",
    })


class FeedbackInputSerializer(serializers.Serializer):
    feedback = serializers.ChoiceField(choices=ChatMessage.Feedback.values, error_messages={
        "invalid_choice": "Use up, down or none.",
    })


class ChatMessageSerializer(serializers.ModelSerializer):
    sender = serializers.SerializerMethodField()
    text = serializers.CharField(source="message_text")
    quick_replies = serializers.SerializerMethodField()
    links = serializers.SerializerMethodField()
    handover_suggested = serializers.SerializerMethodField()

    class Meta:
        model = ChatMessage
        fields = ["id", "sender", "text", "intent", "confidence", "feedback", "quick_replies", "links",
                  "handover_suggested", "created_at"]

    def get_sender(self, obj):
        return "user" if obj.sender in USER_SENDERS else obj.sender

    def _extra(self, obj, key, default):
        return (obj.extras or {}).get(key, default)

    def get_quick_replies(self, obj):
        return self._extra(obj, "quick_replies", [])

    def get_links(self, obj):
        return self._extra(obj, "links", [])

    def get_handover_suggested(self, obj):
        return self._extra(obj, "handover_suggested", False)


class ChatSessionSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()
    started_at = serializers.DateTimeField(source="created_at")
    last_activity = serializers.DateTimeField(source="updated_at")
    messages = serializers.SerializerMethodField()

    class Meta:
        model = ChatSession
        fields = ["id", "status", "started_at", "last_activity", "messages"]

    def get_status(self, obj):
        return ChatSession.Status.HANDED_OVER if obj.is_handed_over and obj.status == "open" else obj.status

    def get_messages(self, obj):
        return ChatMessageSerializer(obj.messages.order_by("created_at", "id"), many=True).data
