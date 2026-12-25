from django.conf import settings
from django.db import models
from core.models import TimeStampedModel


class FaqArticle(TimeStampedModel):
    """One question the chatbot can answer. `keywords` is a comma-separated list of words or short phrases
    people use for this topic (e.g. "deposit, advance, pay upfront"); they weigh as much as the question."""
    question = models.TextField()
    answer = models.TextField()
    keywords = models.TextField(blank=True, default="", db_default="")
    category = models.CharField(max_length=50, blank=True, default="general", db_default="general")
    is_active = models.BooleanField(default=True, db_default=True)
    sort_order = models.PositiveIntegerField(default=0, db_default=0)

    class Meta:
        ordering = ["sort_order", "id"]

    def __str__(self):
        return self.question


class ChatSession(TimeStampedModel):
    """A conversation with the chatbot. `created_at` is when it started and `updated_at` its last activity
    (the engine saves the session on every message).

    `user` is empty for guests: a guest proves the session is theirs with the token they were given when it was
    created; only its SHA-256 hash is stored in `guest_token`.
    `handed_off` is the older flag the client portal chat sets; `status` is kept in step with it."""

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        HANDED_OVER = "handed_over", "Handed over to the team"
        CLOSED = "closed", "Closed"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="chat_sessions")
    client = models.ForeignKey("clients.Client", null=True, blank=True, on_delete=models.SET_NULL, related_name="chat_sessions")
    audience = models.CharField(max_length=20, default="visitor")
    handed_off = models.BooleanField(default=False)
    guest_token = models.CharField(max_length=64, null=True, blank=True, unique=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN, db_default=Status.OPEN)
    miss_streak = models.PositiveSmallIntegerField(default=0, db_default=0)  # bot replies in a row that found no answer
    flow = models.JSONField(null=True, blank=True)  # the guided flow in progress, e.g. {"name": "enquiry", "step": "date", "data": {...}}

    @property
    def is_handed_over(self):
        return self.handed_off or self.status == self.Status.HANDED_OVER


class ChatMessage(TimeStampedModel):
    """sender: "user" (the person chatting; older rows say "client" or "visitor"), "bot" or "manager"."""

    class Feedback(models.TextChoices):
        UP = "up", "Helpful"
        DOWN = "down", "Not helpful"
        NONE = "none", "No feedback"

    session = models.ForeignKey(ChatSession, on_delete=models.CASCADE, related_name="messages")
    faq = models.ForeignKey(FaqArticle, null=True, blank=True, on_delete=models.SET_NULL)
    sender = models.CharField(max_length=20)
    message_text = models.TextField()
    intent = models.CharField(max_length=30, blank=True, default="", db_default="")
    confidence = models.FloatField(null=True, blank=True)
    feedback = models.CharField(max_length=10, choices=Feedback.choices, default=Feedback.NONE, db_default=Feedback.NONE)
    extras = models.JSONField(null=True, blank=True)  # a bot reply's quick_replies and links, so history can show them again
