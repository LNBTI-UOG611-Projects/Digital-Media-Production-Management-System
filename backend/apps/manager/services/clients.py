"""Clients and their contacts. Prefer archiving: a client is archived, a contact link is removed but its account is kept."""
import re

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import transaction

from apps.accounts.models import User
from apps.clients.models import Client, ClientContact
from apps.projects.models import Project

from ..common import audit, full_name, notify_many, text
from ..exceptions import RuleViolation
from .rules import LOCKED_STAGES

TYPES = ("individual", "company")


def _text(data, field, max_len, required=False) -> str:
    return text(data, field, max_len=max_len, required=required, coerce=True)


def client_name(c: Client, contacts=None) -> str:
    if c.company_name:
        return c.company_name
    first = next(iter(contacts if contacts is not None else c.contacts.all()), None)
    return full_name(first.user) if first else f"Client #{c.pk}"


def read_person(data, user: User | None = None, prefix: str = "") -> dict:
    """First name, last name, email and phone for a contact. Email must be unique across all accounts."""
    out = {
        "first_name": _text(data, "first_name", 150, required=True),
        "last_name": _text(data, "last_name", 150),
        "email": _text(data, "email", 254, required=True).lower(),
        "phone": _text(data, "phone", 20),
    }
    try:
        validate_email(out["email"])
    except DjangoValidationError:
        raise RuleViolation("Enter a valid email address.", field=f"{prefix}email", code="bad_email")
    clash = User.objects.filter(email__iexact=out["email"])
    if user is not None:
        clash = clash.exclude(pk=user.pk)
    if clash.exists():
        raise RuleViolation("An account with this email already exists.", field=f"{prefix}email", code="duplicate_email")
    return out


def _new_username(email: str) -> str:
    base = re.sub(r"[^A-Za-z0-9_.-]", "", email.split("@")[0])[:24] or "client"
    name, n = base, 1
    while User.objects.filter(username__iexact=name).exists():
        n += 1
        name = f"{base}{n}"
    return name


def _create_contact(client: Client, person: dict, position: str) -> ClientContact:
    """A login account with no usable password: the person cannot sign in until a password is set for them."""
    user = User(username=_new_username(person["email"]), role="client", **person)
    user.set_unusable_password()
    user.save()
    return ClientContact.objects.create(client=client, user=user, position=position)


def create_client(data, actor) -> Client:
    """An individual needs its one contact; a company needs a company name and may add a first contact."""
    kind = data.get("client_type")
    if kind not in TYPES:
        raise RuleViolation("Choose individual or company.", field="client_type", code="bad_type")
    company = _text(data, "company_name", 255, required=kind == "company")
    contact = data.get("contact") if isinstance(data.get("contact"), dict) else None
    if kind == "individual" and not contact:
        raise RuleViolation("An individual client needs their name and email.", field="contact", code="contact_required")
    person = read_person(contact, prefix="contact.") if contact else None
    with transaction.atomic():
        c = Client.objects.create(client_type=kind, company_name=company if kind == "company" else "", address=_text(data, "address", 2000))
        if person:
            _create_contact(c, person, _text(contact, "position", 255))
        audit(actor, f"created {kind} client {client_name(c)}", f"client {c.id}")
    return c


def edit_client(c: Client, data, actor) -> Client:
    if c.status == "archived":
        raise RuleViolation("Restore this client before editing it.", code="archived")
    kind = data.get("client_type", c.client_type)
    if kind not in TYPES:
        raise RuleViolation("Choose individual or company.", field="client_type", code="bad_type")
    company = _text(data, "company_name", 255) if "company_name" in data else c.company_name
    if kind == "company" and not company:
        raise RuleViolation("A company needs a company name.", field="company_name", code="required")
    if kind == "individual" and c.contacts.count() > 1:
        raise RuleViolation("An individual client has one contact. Remove the others first.", field="client_type", code="too_many_contacts")
    before = (c.client_type, c.company_name, c.address)
    c.client_type, c.company_name = kind, company if kind == "company" else ""
    if "address" in data:
        c.address = _text(data, "address", 2000)
    if (c.client_type, c.company_name, c.address) == before:
        raise RuleViolation("Nothing was changed.", code="no_change")
    with transaction.atomic():
        c.save()
        audit(actor, f"edited client {client_name(c)}", f"client {c.id}")
    return c


def archive_client(c: Client, archive: bool, actor) -> Client:
    """Archive (or restore) a client. Clients with projects in progress cannot be archived."""
    if archive:
        busy = [p.title for p in Project.objects.filter(client=c).exclude(stage__in=LOCKED_STAGES)]
        if busy:
            raise RuleViolation(f"This client has projects in progress: {', '.join(busy)}. Finish or cancel them first.", code="projects_in_progress")
        if c.status == "archived":
            raise RuleViolation("This client is already archived.", code="already_archived")
    elif c.status != "archived":
        raise RuleViolation("This client is not archived.", code="not_archived")
    with transaction.atomic():
        c.status = "archived" if archive else "active"
        c.save(update_fields=["status", "updated_at"])
        audit(actor, f"{'archived' if archive else 'restored'} client {client_name(c)}", f"client {c.id}")
    return c


def add_contact(c: Client, data, actor) -> ClientContact:
    if c.client_type == "individual" and c.contacts.exists():
        raise RuleViolation("An individual client has one contact. Edit it instead, or make the client a company.", code="individual_has_contact")
    person, position = read_person(data), _text(data, "position", 255)
    with transaction.atomic():
        contact = _create_contact(c, person, position)
        audit(actor, f"added contact {full_name(contact.user)} to {client_name(c)}", f"client {c.id}")
    return contact


def _ensure_client_active(contact: ClientContact):
    if contact.client.status == "archived":
        raise RuleViolation("Restore this client before changing its contacts.", code="archived")


def edit_contact(contact: ClientContact, data, actor) -> ClientContact:
    _ensure_client_active(contact)
    c, user = contact.client, contact.user
    person = read_person({**{"first_name": user.first_name, "last_name": user.last_name, "email": user.email, "phone": user.phone}, **data}, user=user)
    position = _text(data, "position", 255) if "position" in data else contact.position
    before = (user.first_name, user.last_name, user.email, user.phone, contact.position)
    if (*person.values(), position) == before:
        raise RuleViolation("Nothing was changed.", code="no_change")
    with transaction.atomic():
        for k, v in person.items():
            setattr(user, k, v)
        user.save(update_fields=list(person))
        contact.position = position
        contact.save(update_fields=["position", "updated_at"])
        audit(actor, f"edited contact {full_name(user)} of {client_name(c)}", f"client {c.id}")
        if before[2] != user.email:
            notify_many([user], f"Your contact email for {client_name(c)} was changed to {user.email}.")
    return contact


def remove_contact(contact: ClientContact, actor):
    """Remove the link only: the account is kept (it may be referenced) but can no longer sign in."""
    _ensure_client_active(contact)
    c, user = contact.client, contact.user
    if c.contacts.count() == 1 and c.client_type == "individual":
        raise RuleViolation("An individual client needs their contact. Archive the client instead.", code="last_contact")
    with transaction.atomic():
        contact.delete()
        user.status = "inactive"
        user.save(update_fields=["status"])
        audit(actor, f"removed contact {full_name(user)} from {client_name(c)}", f"client {c.id}")
