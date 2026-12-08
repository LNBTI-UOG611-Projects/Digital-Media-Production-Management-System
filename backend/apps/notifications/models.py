from django.conf import settings
from django.db import models
from core.models import TimeStampedModel


class Notification(TimeStampedModel):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    channel = models.CharField(max_length=20, default="in_app")  # in_app, or email when it was also emailed
    kind = models.CharField(max_length=50, default="general", db_default="general")  # e.g. task_assigned, invoice_due, proof_ready
    title = models.CharField(max_length=255, blank=True, default="", db_default="")
    message = models.TextField()
    link = models.CharField(max_length=255, blank=True, default="", db_default="")  # frontend path to open, e.g. /client/invoices/12
    is_read = models.BooleanField(default=False)
    emailed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["user", "is_read"])]

    def __str__(self):
        return f"{self.user} - {self.title or self.message[:40]}"
