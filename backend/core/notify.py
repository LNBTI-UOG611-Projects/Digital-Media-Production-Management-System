"""Shared notification helper. Every member calls this instead of creating Notification rows directly.

    from core.notify import notify

    notify(client_user, "Your quotation is ready.", title="Quotation ready",
           kind="quotation_ready", link="/client/quotations/7", email=True)

`users` can be one User, a user id, or any iterable/queryset of them.
Email (when email=True) is sent only after the current transaction commits, and a
failed email never breaks the request: the in-app notification is still saved.
"""
import logging
from collections.abc import Iterable

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)


def _resolve_users(users):
    User = get_user_model()
    if isinstance(users, (User, int)):
        users = [users]
    elif not isinstance(users, Iterable):
        raise TypeError("notify() expects a User, a user id, or an iterable of them.")
    ids = [u if isinstance(u, int) else u.pk for u in users]
    return list(User.objects.filter(pk__in=ids, is_active=True))


def notify(users, message, *, title="", kind="general", link="", email=False):
    """Create one in-app notification per active user (and email them if asked). Returns the notifications."""
    from apps.notifications.models import Notification

    recipients = _resolve_users(users)
    channel = "email" if email else "in_app"
    created = Notification.objects.bulk_create(
        Notification(user=u, channel=channel, kind=kind, title=title, message=message, link=link)
        for u in recipients
    )
    if email:
        transaction.on_commit(lambda: _send_emails(created, recipients))
    return created


def _send_emails(notifications, recipients):
    from apps.notifications.models import Notification

    sent_ids = []
    base_url = getattr(settings, "FRONTEND_URL", "").rstrip("/")
    for n, user in zip(notifications, recipients):
        if not user.email:
            continue
        body = n.message
        if n.link and base_url:
            body += f"\n\nOpen: {base_url}{n.link}"
        try:
            send_mail(n.title or "Lova notification", body, None, [user.email])
            sent_ids.append(n.pk)
        except Exception:  # email must never break the action that triggered it
            logger.exception("Could not email notification %s to user %s", n.pk, user.pk)
    if sent_ids:
        Notification.objects.filter(pk__in=sent_ids).update(emailed_at=timezone.now())
