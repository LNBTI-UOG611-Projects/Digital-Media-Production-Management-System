"""Operations: quality control of deliverables, equipment (items, maintenance, bookings, check-out/in) and studios."""
from django.db import transaction
from django.utils import timezone

from apps.deliverables.models import ProofComment
from apps.projects.models import Project
from apps.resources.models import (OPEN_MAINTENANCE, CheckoutLog, Equipment, EquipmentBooking, EquipmentKit, MaintenanceLog, Studio,
                                   StudioBooking)

from ..common import audit, find, full_clean_or_violation, need, notify, text, to_date, to_dt, to_money
from ..exceptions import RuleViolation
from .rules import LIVE_BOOKING, ensure_no_maintenance, ensure_not_archived

EQUIPMENT_STATUS = ("available", "maintenance", "damaged", "retired")
MAINTENANCE_STATUS = ("scheduled", "in_progress", "completed")
STUDIO_TYPES = ("voice", "photo", "video")


# ---- quality control

def approve_deliverable(v, decision, comments_raw, actor):
    """Quality check of a submitted version: approve (the client sees it) or return it with what needs fixing."""
    comments = (comments_raw or "").strip()
    if decision not in ("approve", "return"):
        raise RuleViolation("Use approve or return.", field="decision", code="bad_decision")
    if v.visibility != "internal":
        raise RuleViolation("This version has already been checked.", code="already_checked")
    if decision == "approve" and v.link_status != "ok":
        raise RuleViolation("The proof link is not working. Ask for a new link first.", code="broken_link")
    if decision == "return" and len(comments) < 3:
        raise RuleViolation("Say what needs fixing.", field="comments", code="comments_required")
    d = v.deliverable
    with transaction.atomic():
        if comments:
            ProofComment.objects.create(version=v, author=actor, time_stamp="QC", comment_text=comments)
        if decision == "approve":
            v.visibility, d.status = "client_visible", "in_review"
            notify(v.submitted_by, f"Your {d.name} v{v.version_no} passed quality control and is now with the client.")
        else:
            v.visibility, d.status = "returned", "draft"
            notify(v.submitted_by, f"Your {d.name} v{v.version_no} was returned: {comments}")
        v.save(update_fields=["visibility", "updated_at"])
        d.save(update_fields=["status", "updated_at"])
        audit(actor, f"quality check {decision}: {d.name} v{v.version_no}", f"project {d.project_id}")
    return v


# ---- equipment items

def item_label(e: Equipment) -> str:
    return e.name or f"{e.category} {e.serial_no}"


def _item_fields(data, e: Equipment | None = None) -> dict:
    """Read the editable item fields present in `data` (all of them when creating). Returns {field: value}."""
    out = {}
    if "serial_no" in data or e is None:
        serial = text(data, "serial_no", max_len=100, required=True, coerce=True)
        if Equipment.objects.filter(serial_no__iexact=serial).exclude(pk=e.pk if e else None).exists():
            raise RuleViolation("This serial number already exists.", field="serial_no", code="duplicate")
        out["serial_no"] = serial
    if "category" in data or e is None:
        out["category"] = text(data, "category", max_len=100, required=True).lower()
    if "name" in data:
        out["name"] = text(data, "name", max_len=255)
    if "notes" in data:
        out["notes"] = text(data, "notes", max_len=2000)
    if "qr_code" in data:
        out["qr_code"] = text(data, "qr_code", max_len=100, coerce=True)
    if "purchase_date" in data:
        bought = to_date(data["purchase_date"], "purchase_date")
        if bought and bought > timezone.localdate():
            raise RuleViolation("The purchase date cannot be in the future.", field="purchase_date", code="bad_input")
        out["purchase_date"] = bought
    if "daily_rate" in data:
        out["daily_rate"] = to_money(data["daily_rate"], "daily_rate")
    if "kit" in data:
        out["kit"] = find(EquipmentKit, data["kit"]) if data["kit"] not in (None, "") else None
    return out


def add_equipment(data, actor=None) -> Equipment:
    """A new item: serial_no and category, plus optional name, purchase_date, notes, kit, daily_rate, qr_code."""
    fields = _item_fields(data)
    with transaction.atomic():
        e = Equipment.objects.create(**fields)
        if actor:
            audit(actor, f"added equipment {item_label(e)}", f"equipment {e.id}")
    return e


def _live_bookings(e: Equipment):
    return e.bookings.filter(status__in=LIVE_BOOKING)


def set_equipment_status(e: Equipment, status, actor) -> Equipment:
    if status not in EQUIPMENT_STATUS:
        raise RuleViolation(f"Use one of: {', '.join(EQUIPMENT_STATUS)}.", field="status", code="bad_status")
    if status == e.status:
        return e
    if status == "retired":
        return retire_equipment(e, actor)
    if e.status == "retired":
        raise RuleViolation("This item is retired. Retired items stay out of use.", field="status", code="retired")
    with transaction.atomic():
        e.status = status
        e.save(update_fields=["status", "updated_at"])
        audit(actor, f"set {item_label(e)} to {status}", f"equipment {e.id}")
    return e


def update_equipment(e: Equipment, data, actor) -> Equipment:
    """Edit an item's details (and optionally its status). A retired item can only have its notes changed."""
    fields = _item_fields(data, e)
    if e.status == "retired" and set(fields) - {"notes"}:
        raise RuleViolation("This item is retired, so only its notes can be changed.", code="retired")
    if fields.get("category") == "drone" and e.category != "drone" and _live_bookings(e).exists():
        raise RuleViolation("This item has live bookings; finish or cancel them before making it a drone (drones need a licensed pilot).",
                            field="category", code="has_bookings")
    changed = [f for f, v in fields.items() if getattr(e, f) != v]
    with transaction.atomic():
        if changed:
            for f in changed:
                setattr(e, f, fields[f])
            e.save()
            audit(actor, f"edited equipment {item_label(e)} ({', '.join(changed)})", f"equipment {e.id}")
        if "status" in data:
            set_equipment_status(e, data.get("status"), actor)
    return e


def retire_equipment(e: Equipment, actor) -> Equipment:
    if e.status == "retired":
        raise RuleViolation("This item is already retired.", code="retired")
    live = _live_bookings(e)
    if live.filter(status="checked_out").exists():
        raise RuleViolation("This item is checked out. Check it in first.", code="checked_out")
    if live.exists():
        raise RuleViolation(f"This item has {live.count()} upcoming booking(s). Cancel or move them first.", code="has_bookings")
    with transaction.atomic():
        e.status = "retired"
        e.save(update_fields=["status", "updated_at"])
        e.maintenance_logs.filter(status="scheduled").update(status="completed", completed_on=timezone.localdate(),
                                                              notes="Not needed: item retired.", updated_at=timezone.now())
        audit(actor, f"retired equipment {item_label(e)}", f"equipment {e.id}")
    return e


def remove_equipment(e: Equipment, actor) -> dict:
    """Delete an item with no history at all; anything with bookings or maintenance on record is retired instead."""
    if not e.bookings.exists() and not e.maintenance_logs.exists():
        label = item_label(e)
        with transaction.atomic():
            audit(actor, f"deleted equipment {label}", f"equipment {e.id}")
            e.delete()
        return {"deleted": True, "status": None}
    retire_equipment(e, actor)
    return {"deleted": False, "status": "retired"}


# ---- maintenance

def _maintenance_conflicts(e: Equipment, service_date):
    """Live bookings that a maintenance record starting on service_date would cut into."""
    return [b for b in _live_bookings(e) if timezone.localtime(b.to_time).date() >= service_date]


def _check_open_maintenance(e: Equipment, service_date, status, exclude=None):
    if status == "in_progress" and service_date > timezone.localdate():
        raise RuleViolation("Work in progress must have started: use today or an earlier date.", field="service_date", code="bad_input")
    clash = _maintenance_conflicts(e, service_date)
    if status == "in_progress" and any(b.status == "checked_out" for b in clash):
        raise RuleViolation("This item is checked out. Check it in before servicing it.", code="checked_out")
    if clash:
        b = clash[0]
        raise RuleViolation(f"This item is booked for {b.project.title} until {timezone.localtime(b.to_time):%d %b %Y}. "
                            "Move or cancel that booking, or service it after it ends.", field="service_date", code="booked")
    if e.maintenance_logs.filter(status__in=OPEN_MAINTENANCE).exclude(pk=exclude).exists():
        raise RuleViolation("This item already has open maintenance. Complete or edit that record instead.", code="already_open")


def _sync_status_after_maintenance(e: Equipment):
    """In-progress work puts the item into 'maintenance'; when none is left, a 'maintenance' item becomes available again."""
    working = e.maintenance_logs.filter(status="in_progress").exists()
    if working and e.status == "available":
        e.status = "maintenance"
    elif not working and e.status == "maintenance":
        e.status = "available"
    else:
        return
    e.save(update_fields=["status", "updated_at"])


def _maintenance_status(data, default):
    status = data.get("status") or default
    if status not in OPEN_MAINTENANCE:
        raise RuleViolation("Use scheduled or in_progress (complete it with the complete action).", field="status", code="bad_status")
    return status


def schedule_maintenance(e: Equipment, data, actor) -> MaintenanceLog:
    """Book an item in for maintenance (status scheduled) or record work that has started (in_progress)."""
    need(data, "service_date")
    if e.status == "retired":
        raise RuleViolation("This item is retired.", code="retired")
    service_date = to_date(data["service_date"], "service_date")
    status = _maintenance_status(data, "scheduled")
    _check_open_maintenance(e, service_date, status)
    with transaction.atomic():
        m = MaintenanceLog.objects.create(equipment=e, service_date=service_date, status=status, notes=text(data, "notes", max_len=2000))
        _sync_status_after_maintenance(e)
        audit(actor, f"{'started' if status == 'in_progress' else 'scheduled'} maintenance on {item_label(e)} from {service_date}", f"equipment {e.id}")
    return m


def update_maintenance(m: MaintenanceLog, data, actor) -> MaintenanceLog:
    """Change the date, notes or status (scheduled <-> in_progress) of open maintenance. Completed records: notes only."""
    e = m.equipment
    if m.status == "completed":
        if set(data) - {"notes"}:
            raise RuleViolation("This maintenance is completed, so only its notes can be changed.", code="completed")
    service_date = to_date(data["service_date"], "service_date") if data.get("service_date") else m.service_date
    status = _maintenance_status(data, m.status) if m.status != "completed" else m.status
    if m.status != "completed" and (service_date != m.service_date or status != m.status):
        _check_open_maintenance(e, service_date, status, exclude=m.pk)
    with transaction.atomic():
        m.service_date, m.status = service_date, status
        if "notes" in data:
            m.notes = text(data, "notes", max_len=2000)
        m.save()
        _sync_status_after_maintenance(e)
        audit(actor, f"edited maintenance on {item_label(e)} ({status}, from {service_date})", f"equipment {e.id}")
    return m


def complete_maintenance(m: MaintenanceLog, data, actor) -> MaintenanceLog:
    if m.status == "completed":
        raise RuleViolation("This maintenance is already completed.", code="completed")
    done = to_date(data.get("completed_on"), "completed_on") or timezone.localdate()
    if done > timezone.localdate():
        raise RuleViolation("The completion date cannot be in the future.", field="completed_on", code="bad_input")
    if done < m.service_date:
        raise RuleViolation("The work cannot finish before it started.", field="completed_on", code="bad_input")
    e = m.equipment
    with transaction.atomic():
        m.status, m.completed_on = "completed", done
        if data.get("notes"):
            m.notes = "\n".join(x for x in (m.notes, text(data, "notes", max_len=2000)) if x)
        m.save()
        _sync_status_after_maintenance(e)
        audit(actor, f"completed maintenance on {item_label(e)}", f"equipment {e.id}")
    return m


# ---- equipment bookings

def _ensure_bookable(b: EquipmentBooking):
    """Every rule a booking must meet: the model's own (times, overlap, item status, drone licence), maintenance, project open."""
    ensure_not_archived(b.project)
    full_clean_or_violation(b)
    ensure_no_maintenance(b.equipment, b.to_time)


def book_equipment(equipment, project, from_time, to_time, actor) -> EquipmentBooking:
    """Reserve an item."""
    b = EquipmentBooking(equipment=equipment, project=project, from_time=from_time, to_time=to_time, status="reserved")
    _ensure_bookable(b)
    with transaction.atomic():
        b.save()
        audit(actor, f"booked {item_label(equipment)}", f"project {b.project_id}")
    return b


def update_booking(b: EquipmentBooking, data, actor) -> EquipmentBooking:
    """Move a reserved booking (item, project, times). A checked-out booking can only have its return time changed."""
    if b.status not in LIVE_BOOKING:
        raise RuleViolation(f"This booking is {b.status.replace('_', ' ')} and can no longer be changed.", code="bad_state")
    if b.status == "checked_out" and set(data) - {"to_time"}:
        raise RuleViolation("This item is checked out, so only its return time can be changed.", code="checked_out")
    if "equipment" in data:
        b.equipment = find(Equipment, data["equipment"])
    if "project" in data:
        b.project = find(Project, data["project"])
    if "from_time" in data:
        b.from_time = to_dt(data["from_time"], "from_time")
    if "to_time" in data:
        b.to_time = to_dt(data["to_time"], "to_time")
    if b.status == "checked_out":
        if b.to_time <= timezone.now():
            raise RuleViolation("The new return time must be in the future.", field="to_time", code="bad_input")
        ensure_not_archived(b.project)
        full_clean_or_violation(b)  # the item is in our hands now, so only maintenance from a later date could clash
        ensure_no_maintenance(b.equipment, b.to_time, field="to_time")
    else:
        _ensure_bookable(b)
    with transaction.atomic():
        b.save()
        audit(actor, f"changed booking of {item_label(b.equipment)} to {timezone.localtime(b.from_time):%d %b %H:%M}"
                     f"-{timezone.localtime(b.to_time):%d %b %H:%M}", f"project {b.project_id}")
    return b


def cancel_booking(b: EquipmentBooking, reason_raw, actor) -> EquipmentBooking:
    reason = text({"reason": reason_raw}, "reason", max_len=500)
    if len(reason) < 3:
        raise RuleViolation("Give a reason for cancelling this booking.", field="reason", code="reason_required")
    if b.status == "checked_out":
        raise RuleViolation("This item is checked out. Check it in instead of cancelling.", code="checked_out")
    if b.status != "reserved":
        raise RuleViolation(f"This booking is {b.status.replace('_', ' ')} and cannot be cancelled.", code="bad_state")
    with transaction.atomic():
        b.status = "cancelled"
        b.save(update_fields=["status", "updated_at"])
        audit(actor, f"cancelled booking of {item_label(b.equipment)}: {reason}", f"project {b.project_id}")
    return b


def check_out(b: EquipmentBooking, actor) -> EquipmentBooking:
    if b.status != "reserved":
        raise RuleViolation(f"This booking is {b.status}, not reserved.", code="bad_state")
    if b.equipment.status != "available":
        raise RuleViolation(f"This item is {b.equipment.status}.", code="unavailable")
    ensure_no_maintenance(b.equipment, timezone.now(), field="detail")
    with transaction.atomic():
        b.status = "checked_out"
        b.save(update_fields=["status", "updated_at"])
        CheckoutLog.objects.create(booking=b, out_at=timezone.now())
        audit(actor, f"checked out {item_label(b.equipment)}", f"project {b.project_id}")
    return b


def check_in(b: EquipmentBooking, condition_raw, damaged: bool, actor) -> EquipmentBooking:
    if b.status != "checked_out":
        raise RuleViolation("This item is not checked out.", code="bad_state")
    condition = (condition_raw or "Good").strip()
    with transaction.atomic():
        b.status = "returned"
        b.save(update_fields=["status", "updated_at"])
        log = b.checkout_logs.order_by("-id").first() or CheckoutLog(booking=b, out_at=b.from_time)
        log.in_at, log.condition_in, log.damaged = timezone.now(), condition, damaged
        log.save()
        if damaged:
            b.equipment.status = "damaged"
            b.equipment.save(update_fields=["status", "updated_at"])
        audit(actor, f"checked in {item_label(b.equipment)}" + (" (damaged)" if damaged else ""), f"project {b.project_id}")
    return b


def equipment_history(e: Equipment) -> dict:
    """Everything on record for one item, newest first: bookings, check-outs, damage reports and maintenance."""
    bookings = list(e.bookings.select_related("project").order_by("-from_time"))
    logs = list(CheckoutLog.objects.filter(booking__equipment=e).select_related("booking__project").order_by("-out_at"))
    checkouts = [{"id": c.id, "booking": c.booking_id, "project": c.booking.project.title, "out_at": c.out_at, "in_at": c.in_at,
                  "due_at": c.booking.to_time, "condition": c.condition_in, "damaged": c.damaged} for c in logs]
    return {
        "bookings": [{"id": b.id, "project": b.project.title, "from_time": b.from_time, "to_time": b.to_time, "status": b.status} for b in bookings],
        "checkouts": checkouts,
        "damage": [c for c in checkouts if c["damaged"]],
        "maintenance": [{"id": m.id, "service_date": m.service_date, "status": m.status, "completed_on": m.completed_on, "notes": m.notes}
                        for m in e.maintenance_logs.order_by("-service_date", "-id")],
    }


# ---- studios

def _studio_fields(data, s: Studio | None = None) -> dict:
    out = {}
    if "name" in data or s is None:
        name = text(data, "name", max_len=255, required=True)
        if Studio.objects.filter(name__iexact=name).exclude(pk=s.pk if s else None).exists():
            raise RuleViolation("A studio with this name already exists.", field="name", code="duplicate")
        out["name"] = name
    if "type" in data or s is None:
        kind = text(data, "type", required=True).lower()
        if kind not in STUDIO_TYPES:
            raise RuleViolation(f"Use one of: {', '.join(STUDIO_TYPES)}.", field="type", code="bad_input")
        out["type"] = kind
    if "hourly_rate" in data:
        out["hourly_rate"] = to_money(data["hourly_rate"], "hourly_rate")
    return out


def add_studio(data, actor) -> Studio:
    fields = _studio_fields(data)
    with transaction.atomic():
        s = Studio.objects.create(**fields)
        audit(actor, f"added studio {s.name}", f"studio {s.id}")
    return s


def update_studio(s: Studio, data, actor) -> Studio:
    """Edit a studio's name, type or rate, and/or switch it on or off (is_active)."""
    fields = _studio_fields(data, s)
    changed = [f for f, v in fields.items() if getattr(s, f) != v]
    with transaction.atomic():
        if changed:
            for f in changed:
                setattr(s, f, fields[f])
            s.save()
            audit(actor, f"edited studio {s.name} ({', '.join(changed)})", f"studio {s.id}")
        if "is_active" in data and bool(data["is_active"]) != s.is_active:
            set_studio_active(s, bool(data["is_active"]), actor)
    return s


def set_studio_active(s: Studio, active: bool, actor) -> Studio:
    if not active:
        upcoming = s.bookings.filter(status="booked", to_time__gt=timezone.now()).count()
        if upcoming:
            raise RuleViolation(f"This studio has {upcoming} upcoming booking(s). Cancel or move them first.", code="has_bookings")
    with transaction.atomic():
        s.is_active = active
        s.save(update_fields=["is_active", "updated_at"])
        audit(actor, f"{'reactivated' if active else 'deactivated'} studio {s.name}", f"studio {s.id}")
    return s


def _buffer(raw, default=30) -> int:
    if raw in (None, ""):
        return default
    try:
        value = int(raw)
    except (TypeError, ValueError):
        raise RuleViolation("Enter the setup and tidy-up time in minutes.", field="buffer_mins", code="bad_input")
    if not 0 <= value <= 240:
        raise RuleViolation("Use between 0 and 240 minutes.", field="buffer_mins", code="bad_input")
    return value


def book_studio(studio, project, from_time, to_time, buffer_mins, actor=None) -> StudioBooking:
    """Book a studio. StudioBooking.clean refuses inactive studios and overlaps (including the setup/tidy-up buffer)."""
    ensure_not_archived(project)
    b = StudioBooking(studio=studio, project=project, from_time=from_time, to_time=to_time, buffer_mins=_buffer(buffer_mins))
    full_clean_or_violation(b)
    with transaction.atomic():
        b.save()
        if actor:
            audit(actor, f"booked studio {studio.name}", f"project {project.id}")
    return b


def update_studio_booking(b: StudioBooking, data, actor) -> StudioBooking:
    """Move a booking that has not ended (studio, project, times, buffer). The buffer is checked again around the new times."""
    if b.status == "cancelled":
        raise RuleViolation("This booking is cancelled.", code="bad_state")
    if b.to_time <= timezone.now():
        raise RuleViolation("This booking is over and can no longer be changed.", code="past")
    if "studio" in data:
        b.studio = find(Studio, data["studio"])
    if "project" in data:
        b.project = find(Project, data["project"])
    if "from_time" in data:
        b.from_time = to_dt(data["from_time"], "from_time")
    if "to_time" in data:
        b.to_time = to_dt(data["to_time"], "to_time")
    if "buffer_mins" in data:
        b.buffer_mins = _buffer(data["buffer_mins"])
    ensure_not_archived(b.project)
    full_clean_or_violation(b)
    with transaction.atomic():
        b.save()
        audit(actor, f"changed studio booking {b.studio.name} to {timezone.localtime(b.from_time):%d %b %H:%M}"
                     f"-{timezone.localtime(b.to_time):%d %b %H:%M}", f"project {b.project_id}")
    return b


def cancel_studio_booking(b: StudioBooking, reason_raw, actor) -> StudioBooking:
    reason = text({"reason": reason_raw}, "reason", max_len=500)
    if len(reason) < 3:
        raise RuleViolation("Give a reason for cancelling this booking.", field="reason", code="reason_required")
    if b.status == "cancelled":
        raise RuleViolation("This booking is already cancelled.", code="bad_state")
    if b.to_time <= timezone.now():
        raise RuleViolation("This booking is over and cannot be cancelled.", code="past")
    with transaction.atomic():
        b.status = "cancelled"
        b.save(update_fields=["status", "updated_at"])
        audit(actor, f"cancelled studio booking {b.studio.name}: {reason}", f"project {b.project_id}")
    return b
