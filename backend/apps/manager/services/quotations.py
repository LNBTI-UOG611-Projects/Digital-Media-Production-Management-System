"""Quotations: draft -> sent -> accepted / rejected. Accepted ones can become projects."""
from django.db import transaction
from django.utils import timezone

from apps.sales.models import AddOn, Enquiry, Package, Quotation, QuotationItem

from ..common import audit, notify_many, to_date
from ..exceptions import RuleViolation
from .clients import client_name
from .money import parse_items, total_of

STATUSES = ("draft", "sent", "accepted", "rejected")


def catalog():
    return {p.id: p for p in Package.objects.all()}, {a.id: a for a in AddOn.objects.all()}


def expired(q) -> bool:
    return bool(q.expiry and q.expiry < timezone.localdate())


def _read_header(data, q: Quotation | None = None) -> dict:
    out = {}
    if q is None or "service_type" in data:
        out["service_type"] = str(data.get("service_type") or "").strip()[:100]
        if not out["service_type"]:
            raise RuleViolation("Say what the quotation is for, e.g. Wedding videography.", field="service_type", code="required")
    if q is None or "event_date" in data:
        out["event_date"] = to_date(data.get("event_date"), "event_date")
    if q is None or "expiry" in data:
        out["expiry"] = to_date(data.get("expiry"), "expiry")
        if out["expiry"] is None:
            raise RuleViolation("Give the date this quotation is valid until.", field="expiry", code="required")
        if out["expiry"] < timezone.localdate():
            raise RuleViolation("The validity date cannot be in the past.", field="expiry", code="expired")
    return out


def _save_items(q: Quotation, items: list[dict]):
    q.items.all().delete()  # nothing references a quotation line
    QuotationItem.objects.bulk_create([QuotationItem(quotation=q, **i) for i in items])
    q.total = total_of(items)


def _client_users(q):
    return [c.user for c in q.enquiry.client.contacts.select_related("user")]


def create_quotation(client, data, actor) -> Quotation:
    """A new draft. The client must be active. An enquiry is created to link the quotation to the client.
    It stays in review while the quotation is a draft and only becomes 'quoted' once the quotation is sent."""
    if client.status != "active":
        raise RuleViolation("This client is archived. Restore them first.", field="client", code="archived_client")
    header = _read_header(data)
    items = parse_items(data.get("items"), catalog())
    with transaction.atomic():
        enquiry = Enquiry.objects.create(client=client, source="manager", service_type=header["service_type"],
                                         event_date=header["event_date"], status=Enquiry.Status.IN_REVIEW)
        q = Quotation.objects.create(enquiry=enquiry, expiry=header["expiry"], status="draft", created_by=actor)
        _save_items(q, items)
        q.save(update_fields=["total", "updated_at"])
        audit(actor, f"created a draft quotation for {client_name(client)} ({q.total})", f"quotation {q.id}")
    return q


OPEN_REQUEST = (Enquiry.Status.NEW, Enquiry.Status.IN_REVIEW, Enquiry.Status.INFO_REQUESTED)


def open_draft(enquiry) -> Quotation | None:
    """The request's unsent quotation, if it has one. A request has at most one at a time."""
    return enquiry.quotations.filter(status__in=(Quotation.Status.DRAFT, Quotation.Status.PENDING_APPROVAL)).order_by("-version").first()


def quote_request(enquiry: Enquiry, data, actor) -> Quotation:
    """A draft that answers a client's booking or quotation request, instead of making a second enquiry.
    The form's service and event date are written back to the request. It stays in review until the quotation is sent."""
    header = _read_header(data)
    items = parse_items(data.get("items"), catalog())
    with transaction.atomic():
        e = Enquiry.objects.select_for_update().select_related("client").get(pk=enquiry.pk)
        if e.request_type == Enquiry.RequestType.INQUIRY:
            raise RuleViolation("A question cannot be quoted. Ask the client to send a booking or quotation request.", code="not_quotable")
        if e.status not in OPEN_REQUEST:
            raise RuleViolation(f"This request is {e.get_status_display().lower()}, so it cannot get a new quotation.", code="closed")
        if e.client.status != "active":
            raise RuleViolation("This client is archived. Restore them first.", field="client", code="archived_client")
        draft = open_draft(e)
        if draft:
            raise RuleViolation("This request already has a draft quotation. Open that one instead.", code="draft_exists",
                                extra={"draft_id": draft.id})
        last = e.quotations.order_by("-version").values_list("version", flat=True).first() or 0
        e.service_type, e.event_date, e.status = header["service_type"], header["event_date"], Enquiry.Status.IN_REVIEW
        e.save(update_fields=["service_type", "event_date", "status", "updated_at"])
        q = Quotation.objects.create(enquiry=e, version=last + 1, expiry=header["expiry"], status="draft", created_by=actor)
        _save_items(q, items)
        q.save(update_fields=["total", "updated_at"])
        audit(actor, f"drafted a quotation for {e.get_request_type_display().lower()} #{e.pk} from {client_name(e.client)} ({q.total})",
              f"quotation {q.id}")
    return q


def edit_quotation(q: Quotation, data, actor) -> Quotation:
    """Only a draft can be edited. Sending 'items' replaces every line and recalculates the total."""
    if q.status != "draft":
        raise RuleViolation(f"This quotation was {q.status}. Only a draft can be edited.", code="not_draft")
    header = _read_header(data, q)
    items = parse_items(data.get("items"), catalog()) if "items" in data else None
    if not header and items is None:
        raise RuleViolation("Nothing was changed.", code="no_change")
    with transaction.atomic():
        e = q.enquiry
        for f in ("service_type", "event_date"):
            if f in header:
                setattr(e, f, header[f])
        e.save()
        if "expiry" in header:
            q.expiry = header["expiry"]
        if items is not None:
            _save_items(q, items)
        q.save()
        audit(actor, f"edited the draft quotation ({q.total})", f"quotation {q.id}")
    return q


def send_quotation(q: Quotation, actor) -> Quotation:
    if q.status != "draft":
        raise RuleViolation(f"This quotation was already {q.status}.", code="not_draft")
    if not q.items.exists() or q.total <= 0:
        raise RuleViolation("Add at least one priced line before sending.", code="no_lines")
    if expired(q) or q.expiry is None:
        raise RuleViolation("Set a validity date that has not passed before sending.", field="expiry", code="expired")
    if q.enquiry.status in (Enquiry.Status.DECLINED, Enquiry.Status.ACCEPTED):
        raise RuleViolation(f"The request is {q.enquiry.get_status_display().lower()}, so this quotation cannot be sent.", code="closed")
    with transaction.atomic():
        q.status, q.sent_at = "sent", timezone.now()
        q.save(update_fields=["status", "sent_at", "updated_at"])
        e = q.enquiry
        if e.status != Enquiry.Status.QUOTED:  # the enquiry counts as quoted only once the client has the quotation
            e.status = Enquiry.Status.QUOTED
            e.save(update_fields=["status", "updated_at"])
        audit(actor, f"sent the quotation to {client_name(q.enquiry.client)}", f"quotation {q.id}")
        notify_many(_client_users(q), f"You have a new quotation from Lova for {q.enquiry.service_type}: LKR {q.total:,.2f}, valid until {q.expiry}.")
    return q


def decide_quotation(q: Quotation, decision, reason_raw, actor) -> Quotation:
    """Record the client's answer (accepted or rejected). An expired quotation cannot be accepted."""
    if decision not in ("accepted", "rejected"):
        raise RuleViolation("Use accepted or rejected.", field="decision", code="bad_decision")
    if q.status != "sent":
        raise RuleViolation("Only a sent quotation can be accepted or rejected." if q.status == "draft" else f"This quotation was already {q.status}.",
                            code="not_sent")
    if decision == "accepted" and expired(q):
        raise RuleViolation("This quotation has expired. Make a new one with a new validity date.", code="expired")
    reason = str(reason_raw or "").strip()
    with transaction.atomic():
        q.status, q.responded_at = decision, timezone.now()
        q.save(update_fields=["status", "responded_at", "updated_at"])
        # Same rule as the owner's flow: accepted wins the enquiry, rejected sends it back to review.
        e = q.enquiry
        e.status = Enquiry.Status.ACCEPTED if decision == "accepted" else Enquiry.Status.IN_REVIEW
        e.save(update_fields=["status", "updated_at"])
        audit(actor, f"marked the quotation {decision}" + (f": {reason}" if reason else ""), f"quotation {q.id}")
        notify_many(_client_users(q), f"Your quotation for {q.enquiry.service_type} is marked {decision}."
                    + (" We will set up your project next." if decision == "accepted" else ""))
    return q
