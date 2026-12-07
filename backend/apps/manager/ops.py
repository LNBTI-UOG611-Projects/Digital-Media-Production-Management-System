from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.deliverables.models import DeliverableVersion, ProofComment
from apps.projects.models import Project
from apps.resources.models import (CheckoutLog, Equipment, EquipmentBooking, EquipmentKit, MaintenanceLog, Studio, StudioBooking)

from .common import audit, django_errors, full_name, get_obj, manager_api, need, notify, to_dt

EQUIPMENT_STATUS = ("available", "maintenance", "damaged", "retired")


# ------------------------------------------------------------------ deliverables (quality control)
def version_row(v):
    return {"id": v.id, "project": v.deliverable.project.title, "project_id": v.deliverable.project_id,
            "deliverable": v.deliverable.name, "type": v.deliverable.type, "status": v.deliverable.status,
            "version_no": v.version_no, "submitted_by": full_name(v.submitted_by), "submitted_at": v.created_at,
            "proof_link": v.proof_link, "final_link": v.final_link, "link_status": v.link_status, "visibility": v.visibility,
            "notes": [{"author": full_name(c.author), "text": c.comment_text} for c in sorted(v.comments.all(), key=lambda c: c.id)]}


@manager_api("GET")
def deliverable_list(request):
    qs = DeliverableVersion.objects.select_related("deliverable__project", "submitted_by").prefetch_related("comments__author").order_by("-created_at")
    queue = request.query_params.get("queue", "pending")
    qs = qs.filter(visibility="internal") if queue == "pending" else qs
    return Response({"results": [version_row(v) for v in qs], "pending": DeliverableVersion.objects.filter(visibility="internal").count()})


@manager_api("POST")
def deliverable_qc(request, pk):
    v = get_obj(DeliverableVersion, pk)
    decision = request.data.get("decision")
    comments = (request.data.get("comments") or "").strip()
    if decision not in ("approve", "return"):
        raise ValidationError({"decision": "Use approve or return."})
    if v.visibility != "internal":
        raise ValidationError({"detail": "This version has already been checked."})
    if decision == "approve" and v.link_status != "ok":
        raise ValidationError({"detail": "The proof link is not working. Ask for a new link first."})
    if decision == "return" and len(comments) < 3:
        raise ValidationError({"comments": "Say what needs fixing."})
    if comments:
        ProofComment.objects.create(version=v, author=request.user, time_stamp="QC", comment_text=comments)
    d = v.deliverable
    if decision == "approve":
        v.visibility = "client_visible"
        d.status = "in_review"
        notify(v.submitted_by, f"Your {d.name} v{v.version_no} passed quality control and is now with the client.")
    else:
        v.visibility = "returned"
        d.status = "draft"
        notify(v.submitted_by, f"Your {d.name} v{v.version_no} was returned: {comments}")
    v.save(update_fields=["visibility", "updated_at"])
    d.save(update_fields=["status", "updated_at"])
    audit(request.user, f"quality check {decision}: {d.name} v{v.version_no}", f"project {d.project_id}")
    return Response({"id": v.id, "visibility": v.visibility})


# ------------------------------------------------------------------ equipment and studios
def brief(b):
    return {"project": b.project.title, "from_time": b.from_time, "to_time": b.to_time, "status": b.status} if b else None


def current_and_next(bookings, now):
    """From one item's live bookings (sorted by start), the one in use now and the next reserved one."""
    cur = next((b for b in bookings if b.from_time <= now <= b.to_time), None)
    nxt = next((b for b in bookings if b.from_time > now and b.status == "reserved"), None)
    return brief(cur), brief(nxt)


@manager_api("GET", "POST")
def equipment_list(request):
    if request.method == "POST":
        need(request.data, "serial_no", "category")
        if Equipment.objects.filter(serial_no=request.data["serial_no"]).exists():
            raise ValidationError({"serial_no": "This serial number already exists."})
        kit = get_obj(EquipmentKit, request.data["kit"]) if request.data.get("kit") else None
        e = Equipment.objects.create(serial_no=request.data["serial_no"].strip(), category=request.data["category"].strip().lower(),
                                     qr_code=request.data.get("qr_code", ""), daily_rate=request.data.get("daily_rate") or None, kit=kit)
        return Response({"id": e.id}, status=201)
    now = timezone.now()
    live: dict[int, list] = {}  # every booking that is not over yet, loaded once for all items
    for b in (EquipmentBooking.objects.filter(status__in=("reserved", "checked_out"), to_time__gte=now)
              .select_related("project").order_by("from_time")):
        live.setdefault(b.equipment_id, []).append(b)
    items = []
    for e in Equipment.objects.select_related("kit").order_by("category", "serial_no"):
        cur, nxt = current_and_next(live.get(e.id, []), now)
        items.append({"id": e.id, "serial_no": e.serial_no, "category": e.category, "status": e.status, "kit": e.kit.name if e.kit else None,
                      "kit_id": e.kit_id, "daily_rate": e.daily_rate, "in_use": cur, "next_booking": nxt})
    upcoming_of = {}
    for b in StudioBooking.objects.filter(to_time__gte=now).select_related("project").order_by("-from_time"):
        upcoming_of[b.studio_id] = b  # walking latest-first, so the earliest one is kept
    studios = []
    for s in Studio.objects.order_by("name"):
        upcoming = upcoming_of.get(s.id)
        studios.append({"id": s.id, "name": s.name, "type": s.type, "hourly_rate": s.hourly_rate,
                        "next_booking": {"project": upcoming.project.title, "from_time": upcoming.from_time, "to_time": upcoming.to_time} if upcoming else None})
    return Response({"items": items, "kits": [{"id": k.id, "name": k.name} for k in EquipmentKit.objects.order_by("name")],
                     "studios": studios, "statuses": EQUIPMENT_STATUS})


@manager_api("PATCH")
def equipment_update(request, pk):
    e = get_obj(Equipment, pk)
    status = request.data.get("status")
    if status not in EQUIPMENT_STATUS:
        raise ValidationError({"status": f"Use one of: {', '.join(EQUIPMENT_STATUS)}."})
    e.status = status
    e.save(update_fields=["status", "updated_at"])
    audit(request.user, f"set {e.category} {e.serial_no} to {status}", f"equipment {e.id}")
    return Response({"id": e.id, "status": e.status})


@manager_api("POST")
def maintenance_add(request, pk):
    e = get_obj(Equipment, pk)
    need(request.data, "service_date")
    MaintenanceLog.objects.create(equipment=e, service_date=to_dt(request.data["service_date"], "service_date").date(), notes=request.data.get("notes", ""))
    if request.data.get("mark_available"):
        e.status = "available"
        e.save(update_fields=["status", "updated_at"])
    return Response({"id": e.id, "status": e.status}, status=201)


@manager_api("GET", "POST")
def equipment_bookings(request):
    if request.method == "POST":
        need(request.data, "equipment", "project", "from_time", "to_time")
        b = EquipmentBooking(equipment=get_obj(Equipment, request.data["equipment"]), project=get_obj(Project, request.data["project"]),
                             from_time=to_dt(request.data["from_time"], "from_time"), to_time=to_dt(request.data["to_time"], "to_time"), status="reserved")
        try:
            b.full_clean()
        except DjangoValidationError as exc:
            raise django_errors(exc)
        b.save()
        audit(request.user, f"booked {b.equipment.category} {b.equipment.serial_no}", f"project {b.project_id}")
        return Response({"id": b.id}, status=201)
    qs = EquipmentBooking.objects.select_related("equipment", "project").order_by("from_time")
    if s := request.query_params.get("status"):
        qs = qs.filter(status=s)
    now = timezone.now()
    return Response({"results": [{"id": b.id, "item": f"{b.equipment.category} {b.equipment.serial_no}", "project": b.project.title,
                                  "from_time": b.from_time, "to_time": b.to_time, "status": b.status,
                                  "overdue": b.status == "checked_out" and b.to_time < now} for b in qs],
                     "projects": [{"id": p.id, "title": p.title} for p in Project.objects.exclude(stage__in=("paid", "closed")).order_by("title")]})


@manager_api("POST")
def equipment_checkout(request, pk):
    b = get_obj(EquipmentBooking, pk)
    if b.status != "reserved":
        raise ValidationError({"detail": f"This booking is {b.status}, not reserved."})
    if b.equipment.status != "available":
        raise ValidationError({"detail": f"This item is {b.equipment.status}."})
    b.status = "checked_out"
    b.save(update_fields=["status", "updated_at"])
    CheckoutLog.objects.create(booking=b, out_at=timezone.now())
    audit(request.user, f"checked out {b.equipment.category} {b.equipment.serial_no}", f"project {b.project_id}")
    return Response({"id": b.id, "status": b.status})


@manager_api("POST")
def equipment_checkin(request, pk):
    b = get_obj(EquipmentBooking, pk)
    if b.status != "checked_out":
        raise ValidationError({"detail": "This item is not checked out."})
    condition = (request.data.get("condition") or "Good").strip()
    damaged = bool(request.data.get("damaged"))
    b.status = "returned"
    b.save(update_fields=["status", "updated_at"])
    log = b.checkout_logs.order_by("-id").first() or CheckoutLog(booking=b, out_at=b.from_time)
    log.in_at, log.condition_in = timezone.now(), condition
    log.save()
    if damaged:
        b.equipment.status = "damaged"
        b.equipment.save(update_fields=["status", "updated_at"])
    audit(request.user, f"checked in {b.equipment.category} {b.equipment.serial_no}" + (" (damaged)" if damaged else ""), f"project {b.project_id}")
    return Response({"id": b.id, "status": b.status, "equipment_status": b.equipment.status})


@manager_api("GET", "POST")
def studio_bookings(request):
    if request.method == "POST":
        need(request.data, "studio", "project", "from_time", "to_time")
        b = StudioBooking(studio=get_obj(Studio, request.data["studio"]), project=get_obj(Project, request.data["project"]),
                          from_time=to_dt(request.data["from_time"], "from_time"), to_time=to_dt(request.data["to_time"], "to_time"),
                          buffer_mins=int(request.data.get("buffer_mins") or 30))
        try:
            b.full_clean()
        except DjangoValidationError as exc:
            raise django_errors(exc)
        b.save()
        return Response({"id": b.id}, status=201)
    qs = StudioBooking.objects.select_related("studio", "project").order_by("from_time")
    return Response({"results": [{"id": b.id, "studio": b.studio.name, "project": b.project.title, "from_time": b.from_time,
                                  "to_time": b.to_time, "buffer_mins": b.buffer_mins} for b in qs]})
