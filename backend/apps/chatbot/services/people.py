"""Who is chatting, checked again on every message, and how the bot tells the team."""
from apps.accounts.models import User
from core.notify import notify


def is_active(user) -> bool:
    return bool(user and user.is_authenticated and user.is_active and getattr(user, "status", "active") == "active")


def client_of(user):
    """The client account of a signed-in, active client user, or None for anyone else (guests, staff, freelancers)."""
    if not is_active(user) or user.role != "client":
        return None
    contact = getattr(user, "client_contact", None)  # None when the contact row does not exist
    return contact.client if contact else None


def describe(session, user) -> str:
    client = client_of(user)
    if client:
        return client.display_name
    if is_active(user):
        return user.get_full_name() or user.username
    return "A website visitor"


def tell_team(message: str, *, title: str, kind: str, link: str = ""):
    """Notify the people who look after clients (owner and managers)."""
    notify(User.objects.filter(role__in=("owner", "manager"), is_active=True), message, title=title, kind=kind, link=link)
