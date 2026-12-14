"""Client requests (bookings, quotation requests and questions) as the manager sees them, and turning one into a project.

The owner reviews these on /owner/enquiries; the manager reads them here and can start a project straight from a booking,
without a quotation. The enquiry is then marked accepted, so it cannot become a second project.
"""
from django.db.models import Q

from apps.sales.models import Enquiry

from ..common import full_name
from .clients import client_name
from .projects import create_project, request_details

TYPES = [t for t, _ in Enquiry.RequestType.choices]
OPEN = (Enquiry.Status.NEW, Enquiry.Status.IN_REVIEW, Enquiry.Status.INFO_REQUESTED)


def rows(params):
    """?request_type=booking|quotation|inquiry  ?show=open|all (default open)  ?client=id  ?q= client, contact, service or #id."""
    qs = (Enquiry.objects.select_related("client").prefetch_related("client__contacts__user", "quotations", "projects")
          .order_by("-created_at", "-id"))
    if params.get("request_type") in TYPES:
        qs = qs.filter(request_type=params["request_type"])
    if str(params.get("client") or "").isdigit():
        qs = qs.filter(client_id=int(params["client"]))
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
    counts = {t: 0 for t in TYPES}
    for t in Enquiry.objects.filter(status__in=OPEN).values_list("request_type", flat=True):
        counts[t] = counts.get(t, 0) + 1
    return counts


def row(e: Enquiry) -> dict:
    contacts = list(e.client.contacts.all())
    draft = max((q for q in e.quotations.all() if q.status in ("draft", "pending_approval")), key=lambda q: q.version, default=None)
    first = contacts[0].user if contacts else None
    return {
        "id": e.id, "request_type": e.request_type, "request_type_label": e.get_request_type_display(), "status": e.status, "status_label": e.get_status_display(),
        "client": {"id": e.client_id, "name": client_name(e.client, contacts)},
        "contact": {"name": full_name(first), "email": first.email, "phone": first.phone} if first else None,
        "service": e.service_type, "event_date": e.event_date, "budget": e.budget, "location": e.location,
        "details": e.details, "brief": e.brief, "references": [l for l in e.reference_links.splitlines() if l.strip()],
        "quotations": len(e.quotations.all()), "created_at": e.created_at,
        "can_make_project": can_make_project(e),
        "project_id": max((p.id for p in e.projects.all()), default=None),
        # Quoting: a request with an unsent quotation links to it; otherwise an open booking or quotation request can be quoted.
        "draft_quotation_id": draft.id if draft else None,
        "can_quote": draft is None and can_make_project(e),
    }


def can_make_project(e: Enquiry) -> bool:
    return e.request_type != Enquiry.RequestType.INQUIRY and e.status in OPEN


def project_from_booking(e: Enquiry, data, actor):
    """Start a project (without a quotation) from a client's booking. The form's values win over the booking's."""
    defaults = {
        "title": f"{client_name(e.client)}: {e.service_type}",
        "start_date": e.event_date.isoformat() if e.event_date else "",
        "budget": str(e.budget) if e.budget is not None else "", **request_details(e),
    }
    form = {k: v for k, v in data.items() if k not in ("client", "enquiry", "no_request")}
    return create_project({**defaults, **form, "client": e.client_id, "enquiry": e.id}, actor)
