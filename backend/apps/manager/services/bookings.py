"""Client requests (bookings, quotation requests and questions) as the manager sees them, and turning one into a project.

The owner reviews these on /owner/enquiries; the manager reads them here and can start a project straight from a booking,
without a quotation. The enquiry is then marked accepted, so it cannot become a second project.
"""
from django.db import transaction
from django.db.models import Q

from apps.sales.models import Enquiry

from ..common import audit, full_name
from ..exceptions import RuleViolation
from .clients import client_name
from .projects import create_project

KINDS = [k for k, _ in Enquiry.Kind.choices]
OPEN = (Enquiry.Status.NEW, Enquiry.Status.IN_REVIEW, Enquiry.Status.INFO_REQUESTED)


def rows(params):
    """?kind=booking|quotation|inquiry  ?show=open|all (default open)  ?q= client, contact, service or #id."""
    qs = (Enquiry.objects.select_related("client").prefetch_related("client__contacts__user", "quotations")
          .order_by("-created_at", "-id"))
    if params.get("kind") in KINDS:
        qs = qs.filter(kind=params["kind"])
    if params.get("show", "open") != "all":
        qs = qs.filter(status__in=OPEN)
    search = (params.get("q") or "").strip()
    if search:
        match = (Q(service_type__icontains=search) | Q(client__company_name__icontains=search)
                 | Q(client__contacts__user__first_name__icontains=search)
                 | Q(client__contacts__user__last_name__icontains=search))
        if search.lstrip("#").isdigit():
            match |= Q(pk=int(search.lstrip("#")))
        qs = qs.filter(match).distinct()
    return [row(e) for e in qs]


def open_counts():
    counts = {k: 0 for k in KINDS}
    for kind in Enquiry.objects.filter(status__in=OPEN).values_list("kind", flat=True):
        counts[kind] = counts.get(kind, 0) + 1
    return counts


def row(e: Enquiry) -> dict:
    contacts = list(e.client.contacts.all())
    first = contacts[0].user if contacts else None
    return {
        "id": e.id, "kind": e.kind, "kind_label": e.get_kind_display(), "status": e.status, "status_label": e.get_status_display(),
        "client": {"id": e.client_id, "name": client_name(e.client, contacts)},
        "contact": {"name": full_name(first), "email": first.email, "phone": first.phone} if first else None,
        "service": e.service_type, "event_date": e.event_date, "budget": e.budget, "location": e.location,
        "details": e.details, "brief": e.brief, "references": [l for l in e.reference_links.splitlines() if l.strip()],
        "quotations": len(e.quotations.all()), "created_at": e.created_at,
        "can_make_project": can_make_project(e),
    }


def can_make_project(e: Enquiry) -> bool:
    return e.kind != Enquiry.Kind.INQUIRY and e.status in OPEN


def project_from_booking(e: Enquiry, data, actor):
    """Start a project (without a quotation) from a client's booking. The form's values win over the booking's."""
    with transaction.atomic():
        e = Enquiry.objects.select_for_update().select_related("client").get(pk=e.pk)
        if e.kind == Enquiry.Kind.INQUIRY:
            raise RuleViolation("A question cannot become a project.", code="not_bookable")
        if e.status == Enquiry.Status.ACCEPTED:
            raise RuleViolation("This booking already has a project.", code="duplicate")
        if e.status not in OPEN:
            raise RuleViolation("This request was closed, so it cannot become a project.", code="closed")
        defaults = {
            "client": e.client_id, "title": f"{client_name(e.client)}: {e.service_type}",
            "start_date": e.event_date.isoformat() if e.event_date else "", "location": e.location,
            "budget": str(e.budget) if e.budget is not None else "", "notes": "\n\n".join(x for x in (e.details, e.brief) if x),
        }
        p = create_project({**defaults, **{k: v for k, v in data.items() if k != "client"}}, actor)
        e.status = Enquiry.Status.ACCEPTED
        e.save(update_fields=["status", "updated_at"])
        audit(actor, f"created project from {e.get_kind_display().lower()} #{e.pk}", f"project {p.id}")
    return p
