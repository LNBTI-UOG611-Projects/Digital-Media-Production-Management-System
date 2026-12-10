"""Changing a signed-in user's email address, verified through the new mailbox.

1. The user asks for the change (with their current password): we email a link to the NEW address.
2. Opening the link calls the confirm endpoint with its token: only then is the email changed,
   and the OLD address is told about it.

The token is signed with SECRET_KEY (no table needed). It holds the user id, the old and the new email,
and expires after EMAIL_CHANGE_MAX_AGE. It stops working once the email changes, so each link works once
"""
import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.core.mail import send_mail

logger = logging.getLogger(__name__)

SALT = "accounts.email-change"
EMAIL_CHANGE_MAX_AGE = 60 * 60 * 24  # 24 hours


class EmailChangeError(Exception):
    """The link is invalid, expired, already used, or the address was taken meanwhile."""


def make_token(user, new_email):
    return signing.dumps({"uid": user.pk, "old": user.email, "new": new_email}, salt=SALT, compress=True)


def send_verification(user, new_email):
    """Email the confirmation link to the new address. Raises if the mail could not be sent."""
    link = f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={make_token(user, new_email)}"
    name = user.get_full_name() or user.username
    send_mail(
        "Confirm your new email address",
        f"Hello {name},\n\nYou asked to change the email address of your Lova account to {new_email}.\n"
        f"Open this link within 24 hours to confirm it:\n\n{link}\n\n"
        "If you did not ask for this, ignore this email: nothing will change.",
        None,
        [new_email],
    )


def confirm(token):
    """Apply the change the token describes. Returns the user. Raises EmailChangeError."""
    User = get_user_model()
    try:
        data = signing.loads(token, salt=SALT, max_age=EMAIL_CHANGE_MAX_AGE)
    except signing.SignatureExpired:
        raise EmailChangeError("This link has expired. Ask for a new one from your profile.")
    except signing.BadSignature:
        raise EmailChangeError("This link is not valid.")

    user = User.objects.filter(pk=data.get("uid"), is_active=True).first()
    if not user or user.email != data.get("old"):
        raise EmailChangeError("This link has already been used or is no longer valid.")
    new_email = data["new"]
    if User.objects.filter(email__iexact=new_email).exclude(pk=user.pk).exists():
        raise EmailChangeError("Another account now uses this email address.")

    old_email = user.email
    user.email = new_email
    user.save(update_fields=["email"])
    try:
        send_mail(
            "Your email address was changed",
            f"The email address of your Lova account was changed from {old_email} to {new_email}.\n\n"
            "If you did not do this, contact Lova Marketing straight away.",
            None,
            [old_email],
        )
    except Exception:  # the change is done; a failed notice must not undo it
        logger.exception("Could not tell %s about the email change of user %s", old_email, user.pk)
    return user
