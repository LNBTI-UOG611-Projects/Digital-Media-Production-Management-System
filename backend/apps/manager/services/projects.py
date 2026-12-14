"""Projects: create, edit, cancel, move through stages; roles, tasks and call sheets on a project."""
from django.db import transaction
from django.utils import timezone

from apps.assignments.models import Assignment, Task
from apps.freelancers.models import OpenRole
from apps.projects.models import CallSheet, Project, ProjectRole, ProjectTemplate
from apps.resources.models import EquipmentBooking, StudioBooking

from ..common import audit, find, full_name, need, notify, notify_many, role_window, text, to_date, to_dt, to_money, to_time, when
from ..exceptions import RuleViolation
from .crew import check_rules
from .rules import ACTIVE, LOCKED_STAGES, ensure_not_archived, ensure_unlocked

CANCELLED = Project.Stage.CANCELLED.value
STAGES = [s for s, _ in Project.Stage.choices if s != CANCELLED]  # the normal pipeline, in order
TASK_STATES = ("todo", "in_progress", "done")
EDITABLE = ("title", "start_date", "end_date", "location", "budget", "is_large", "notes")


def label(stage: str) -> str:
    return stage.replace("_", " ").capitalize()


def next_stage(project) -> str | None:
    if project.stage == CANCELLED:
        return None
    idx = STAGES.index(project.stage)
    return STAGES[idx + 1] if idx + 1 < len(STAGES) else None


def blockers_for(project, target: str) -> list[str]:
    """Reasons a project cannot move to the target stage yet (the stage gates)."""
    out = []
    if target == "confirmed" and not project.invoices.filter(type="deposit", status="paid").exists():
        waiting = project.invoices.filter(type="deposit", payments__status="recorded", payments__verified=False).exclude(status="cancelled").exists()
        out.append("The client's deposit payment is waiting for your check in Billing. Approve it once the money has arrived."
                   if waiting else "The deposit has not been paid. Only the owner can waive it.")
    if target == "delivered":
        items = list(project.deliverables.all())
        if not items or any(d.status != "approved" for d in items):
            out.append("The client has not approved every deliverable yet.")
    if target == "paid":
        live = project.invoices.exclude(status="cancelled")  # a cancelled invoice is not owed
        if not live.exists():
            out.append("There are no invoices yet.")
        elif live.exclude(status="paid").exists():
            out.append("Not every invoice is paid.")
    return out


def crew_users(project):
    """Everyone with an active booking on the project."""
    return [a.user for a in Assignment.objects.filter(ACTIVE, project_role__project=project).select_related("user")]


def _check_dates(start, end):
    if start and end and end < start:
        raise RuleViolation("The end date cannot be before the start date.", field="end_date", code="bad_dates")


# ---------------------------------------------------------------- projects

OPEN_REQUEST = ("new", "in_review", "info_requested")


def open_requests(client):
    """The client's bookings and quotation requests still waiting for an answer (questions are left out)."""
    from apps.sales.models import Enquiry
    return list(Enquiry.objects.filter(client=client, status__in=OPEN_REQUEST).exclude(request_type="inquiry").order_by("-created_at", "-id"))


def request_details(e) -> dict:
    """What the client wrote on their request, for the project: location, and details + brief + reference links as notes."""
    refs = [line.strip() for line in e.reference_links.splitlines() if line.strip()]
    parts = [e.details, e.brief, "Reference links:\n" + "\n".join(refs) if refs else ""]
    return {"location": e.location, "notes": "\n\n".join(x for x in parts if x)}


def _claim_request(enquiry_id, client):
    """Lock the client's open booking / quotation request so it can become this project, or refuse."""
    from apps.sales.models import Enquiry
    e = find(Enquiry.objects.select_for_update(), enquiry_id)
    what = e.get_request_type_display().lower()
    if e.client_id != client.id:
        raise RuleViolation("This request is from a different client.", field="enquiry", code="wrong_client")
    if e.request_type == "inquiry":
        raise RuleViolation("A question cannot become a project.", field="enquiry", code="not_bookable")
    if e.status == "accepted":
        raise RuleViolation(f"This {what} already has a project.", field="enquiry", code="duplicate")
    if e.status not in OPEN_REQUEST:
        raise RuleViolation(f"This {what} was closed, so it cannot become a project.", field="enquiry", code="closed")
    return e


def create_project(data, actor) -> Project:
    """A project without a quotation. It starts at 'quoted', so the deposit gate still applies.

    {"enquiry": id} makes it from one of the client's open requests (linked, and the request is marked accepted).
    Without it, a client with open requests is refused unless {"no_request": true} says the project is separate,
    so a booking is not left open next to its project and turned into a second one later."""
    from apps.clients.models import Client
    need(data, "client", "title")
    client = find(Client, data["client"])
    if client.status != "active":
        raise RuleViolation("This client is archived. Restore them first.", field="client", code="archived_client")
    template = find(ProjectTemplate, data["template"]) if data.get("template") else None
    start, end = to_date(data.get("start_date"), "start_date"), to_date(data.get("end_date"), "end_date")
    _check_dates(start, end)
    if not data.get("enquiry") and data.get("no_request") not in (True, "true", "1", 1):
        pending = open_requests(client)
        if pending:
            n = len(pending)
            raise RuleViolation(
                f"{client.display_name} has {n} open request{'' if n == 1 else 's'}. Make the project from one, or confirm it is separate.",
                field="enquiry", code="open_requests",
                extra={"open_requests": [{"id": e.id, "request_type_label": e.get_request_type_display(), "service": e.service_type,
                                          "event_date": e.event_date, "created_at": e.created_at} for e in pending]})
    with transaction.atomic():
        e = _claim_request(data["enquiry"], client) if data.get("enquiry") else None
        p = Project.objects.create(
            client=client, template=template, stage="quoted", enquiry=e,
            title=text(data, "title", required=True, max_len=255),
            is_large=bool(data.get("is_large")), start_date=start, end_date=end,
            location=text(data, "location", max_len=255),
            budget=to_money(data.get("budget"), "budget"), notes=text(data, "notes"),
        )
        if e:
            e.status = "accepted"
            e.save(update_fields=["status", "updated_at"])
            audit(actor, f"created project from {e.get_request_type_display().lower()} #{e.pk} for {client.display_name}", f"project {p.id}")
        else:
            audit(actor, f"created project without a quotation for {client.display_name}", f"project {p.id}")
    return p


def create_from_quotation(data, actor) -> Project:
    """A project from an accepted quotation. It keeps the request's date, location and brief, and links the request."""
    from apps.sales.models import Quotation
    need(data, "quotation")
    q = find(Quotation.objects.select_related("enquiry__client"), data["quotation"])
    if q.status != "accepted":
        raise RuleViolation("Only an accepted quotation can become a project.", field="quotation", code="not_accepted")
    if Project.objects.filter(quotation=q).exists():
        raise RuleViolation("This quotation already has a project.", field="quotation", code="duplicate")
    template = find(ProjectTemplate, data["template"]) if data.get("template") else None
    e = q.enquiry
    client = e.client
    with transaction.atomic():
        p = Project.objects.create(
            quotation=q, enquiry=e, client=client, template=template,
            title=(data.get("title") or f"{client.display_name}: {e.service_type}").strip(),
            is_large=bool(data.get("is_large")), stage="quoted", start_date=e.event_date,
            budget=q.total, **request_details(e),
        )
        if e.status != "accepted":
            e.status = "accepted"
            e.save(update_fields=["status", "updated_at"])
        audit(actor, "created project from quotation", f"project {p.id}")
    return p


def edit_project(p: Project, data, actor) -> Project:
    """Edit title, dates, location, budget, size and notes. Refused after delivery; crew rules are checked again."""
    ensure_unlocked(p, "details")
    new = {
        "title": text(data, "title", required=True, max_len=255) if "title" in data else p.title,
        "start_date": to_date(data.get("start_date"), "start_date") if "start_date" in data else p.start_date,
        "end_date": to_date(data.get("end_date"), "end_date") if "end_date" in data else p.end_date,
        "location": text(data, "location", max_len=255) if "location" in data else p.location,
        "budget": to_money(data.get("budget"), "budget") if "budget" in data else p.budget,
        "is_large": bool(data.get("is_large")) if "is_large" in data else p.is_large,
        "notes": text(data, "notes") if "notes" in data else p.notes,
    }
    changed = [f for f in EDITABLE if new[f] != getattr(p, f)]
    if not changed:
        raise RuleViolation("Nothing was changed.", code="no_change")
    _check_dates(new["start_date"], new["end_date"])

    active = list(Assignment.objects.filter(ACTIVE, project_role__project=p).select_related("user", "project_role"))
    if p.is_large and not new["is_large"]:
        freelancers = sorted({full_name(a.user) for a in active if a.user.role == "freelancer"})
        if freelancers:
            raise RuleViolation(f"Freelancers can only work on large projects. Unassign {', '.join(freelancers)} first.",
                                field="is_large", code="freelancers_on_small")
    if {"start_date", "end_date"} & set(changed) and new["start_date"]:
        first, last = new["start_date"], new["end_date"] or new["start_date"]
        outside = sorted({full_name(a.user) for a in active
                          if timezone.localtime(a.from_time).date() < first or timezone.localtime(a.to_time).date() > last})
        if outside:
            raise RuleViolation(f"These bookings fall outside the new dates: {', '.join(outside)}. Edit or unassign them first.",
                                field="start_date", code="bookings_outside")
        roles = sorted({r.role_type for r in p.roles.exclude(status="cancelled") if r.date and not first <= r.date <= last})
        if roles:
            raise RuleViolation(f"These roles are dated outside the new dates: {', '.join(roles)}. Change their dates first.",
                                field="start_date", code="roles_outside")

    with transaction.atomic():
        for f in changed:
            setattr(p, f, new[f])
        p.save()
        audit(actor, f"edited project details ({', '.join(changed)})", f"project {p.id}")
        if {"start_date", "end_date", "location", "title"} & set(changed):
            where = f" at {p.location}" if p.location else ""
            notify_many([a.user for a in active], f"Project {p.title} was updated: {p.start_date or 'date to be set'}{where}. Check your schedule.")
    return p


def cancel_project(p: Project, reason_raw, actor) -> dict:
    """Cancel (archive) a project with a reason. Crew are released and told; reserved equipment and future studio time are freed."""
    reason = text({"reason": reason_raw}, "reason")
    if len(reason) < 3:
        raise RuleViolation("Give a reason for cancelling this project.", field="reason", code="reason_required")
    if p.stage in LOCKED_STAGES:
        raise RuleViolation(f"This project is {label(p.stage).lower()} and cannot be cancelled.", code="locked_stage")
    with transaction.atomic():
        active = list(Assignment.objects.filter(ACTIVE, project_role__project=p).select_related("user"))
        Assignment.objects.filter(pk__in=[a.pk for a in active]).update(status="cancelled", updated_at=timezone.now())
        released = EquipmentBooking.objects.filter(project=p, status="reserved").update(status="cancelled", updated_at=timezone.now())
        studios = (StudioBooking.objects.filter(project=p, status="booked", from_time__gt=timezone.now())
                   .update(status="cancelled", updated_at=timezone.now()))  # kept, so the studio's history shows them
        OpenRole.objects.filter(project_role__project=p, status="open").update(status="closed", updated_at=timezone.now())
        from_stage = p.stage
        p.stage, p.cancel_reason = CANCELLED, reason
        p.save(update_fields=["stage", "cancel_reason", "updated_at"])
        audit(actor, f"cancelled project (was {from_stage}): {reason}", f"project {p.id}")
        notify_many([a.user for a in active], f"Project {p.title} has been cancelled, so your booking is cancelled. Reason: {reason}")
        notify_many([c.user for c in p.client.contacts.select_related("user")], f"Your project {p.title} has been cancelled. Reason: {reason}")
    return {"crew_released": len(active), "equipment_released": released, "studio_bookings_removed": studios}


def move_stage(p: Project, actor, waive_deposit: bool = False) -> Project:
    """Move a project to its next stage if every gate is met. Only the owner may waive the deposit gate."""
    if p.stage == CANCELLED:
        raise RuleViolation("This project was cancelled.", code="cancelled")
    target = next_stage(p)
    if target is None:
        raise RuleViolation("This project is already closed.", code="closed")
    problems = blockers_for(p, target)
    waived = target == "confirmed" and bool(waive_deposit)
    if waived:
        if actor.role != "owner":
            raise RuleViolation("Only the owner can waive the deposit.", code="owner_only")
        problems = [x for x in problems if "deposit" not in x]
    if problems:
        raise RuleViolation(" ".join(problems), code="stage_gate")
    with transaction.atomic():
        p.stage = target
        p.save(update_fields=["stage", "updated_at"])
        audit(actor, f"moved project to {target}" + (" (deposit waived)" if waived else ""), f"project {p.id}")
    return p


# ---------------------------------------------------------------- roles

def _read_role(data, role: ProjectRole):
    """Copy role fields from the request onto role (not saved). Only the fields sent are changed."""
    if "role_type" in data:
        role.role_type = text(data, "role_type", required=True, max_len=100)
    if "rate" in data:
        role.rate = to_money(data.get("rate"), "rate")
    if "count" in data:
        try:
            role.count = int(data.get("count"))
        except (TypeError, ValueError):
            raise RuleViolation("Enter how many people this role needs.", field="count", code="bad_input")
        if not 1 <= role.count <= 50:
            raise RuleViolation("A role needs between 1 and 50 people.", field="count", code="bad_input")
    if "date" in data:
        role.date = to_date(data.get("date"), "date")
    if "start_time" in data:
        role.start_time = to_time(data.get("start_time"), "start_time")
    if "end_time" in data:
        role.end_time = to_time(data.get("end_time"), "end_time")
    p = role.project
    if role.date and p.start_date and not p.start_date <= role.date <= (p.end_date or p.start_date):
        raise RuleViolation("The role's date must be within the project's dates.", field="date", code="role_outside")
    start, end = role_window(p, role)
    if start >= end or (role.start_time and role.end_time and role.end_time <= role.start_time):
        raise RuleViolation("The end time must be after the start time.", field="end_time", code="bad_window")


def add_role(p: Project, data, actor) -> ProjectRole:
    ensure_unlocked(p)
    need(data, "role_type")
    r = ProjectRole(project=p)
    _read_role(data, r)
    with transaction.atomic():
        r.save()
        audit(actor, f"added role {r.role_type} (x{r.count})", f"project {p.id}")
    return r


def edit_role(r: ProjectRole, data, actor) -> ProjectRole:
    """Edit type, rate, count, date and times. A new type or time is checked against everyone already on the role."""
    ensure_unlocked(r.project)
    before = {f: getattr(r, f) for f in ("role_type", "rate", "count", "date", "start_time", "end_time")}
    old_window = role_window(r.project, r)
    _read_role(data, r)
    changed = [f for f, v in before.items() if getattr(r, f) != v]
    if not changed:
        raise RuleViolation("Nothing was changed.", code="no_change")
    active = list(r.assignments.filter(ACTIVE).select_related("user"))
    if len(active) > r.count:
        raise RuleViolation(f"{len(active)} people are on this role. Unassign someone before lowering the number needed.",
                            field="count", code="role_overfull")
    new_window = role_window(r.project, r)
    moved = new_window != old_window
    reason = (data.get("override_reason") or "").strip()
    recheck = r.role_type != before["role_type"] or moved
    problems, overridden = [], []
    for a in active if recheck else []:
        a.project_role = r  # the unsaved role: the rules see its new type
        if moved:
            a.from_time, a.to_time = new_window
        try:
            if check_rules(a, reason):
                overridden.append(a)
        except RuleViolation as exc:
            if set(exc.errors) == {"from_time", "override_reason"}:
                problems.append(f"{full_name(a.user)} is already booked at the new time.")
            else:
                problems.append(f"{full_name(a.user)}: " + " ".join(str(m) for v in exc.errors.values() for m in v))
    if problems:
        errors = {"detail": " ".join(problems)}
        if all("already booked" in x for x in problems):
            errors["override_reason"] = "Give a reason to book these people twice, or unassign them first."
        raise RuleViolation(errors=errors, code="crew_rule")
    with transaction.atomic():
        r.save()
        if moved:
            for a in active:
                a.save(update_fields=["from_time", "to_time", "updated_at"])
        for a in overridden:
            audit(actor, f"overrode a double booking for {full_name(a.user)}: {reason}", f"project {r.project_id}")
        audit(actor, f"edited role {r.role_type} ({', '.join(changed)})", f"project {r.project_id}")
        if active and (moved or r.role_type != before["role_type"]):
            notify_many([a.user for a in active], f"Your role on {r.project.title} changed: {r.role_type}, {when(new_window[0])} to {when(new_window[1])}.")
    return r


def remove_role(r: ProjectRole, unassign: bool, actor) -> dict:
    """Remove a role. With crew on it, unassign=True cancels their bookings first.
    A role with any booking history is archived (status cancelled); otherwise it is deleted."""
    ensure_unlocked(r.project)
    active = list(r.assignments.filter(ACTIVE).select_related("user"))
    if active and not unassign:
        names = [full_name(a.user) for a in active]
        raise RuleViolation(f"{', '.join(names)} {'is' if len(active) == 1 else 'are'} assigned to this role. "
                            "Choose to unassign them, or cancel the bookings first.", extra={"assigned": names}, code="crew_assigned")
    with transaction.atomic():
        if active:
            Assignment.objects.filter(pk__in=[a.pk for a in active]).update(status="cancelled", updated_at=timezone.now())
        o = OpenRole.objects.filter(project_role=r).first()
        referenced = r.assignments.exists() or (o is not None and (o.applications.exists() or o.invitations.exists()))
        if referenced:
            r.status = "cancelled"
            r.save(update_fields=["status", "updated_at"])
            if o and o.status == "open":
                o.status = "closed"
                o.save(update_fields=["status", "updated_at"])
        else:
            r.delete()
        for a in active:
            audit(actor, f"unassigned {full_name(a.user)} when removing role {r.role_type}", f"project {r.project_id}")
        notify_many([a.user for a in active], f"The {r.role_type} role on {r.project.title} was removed, so your booking is cancelled.")
        audit(actor, f"{'archived' if referenced else 'deleted'} role {r.role_type}", f"project {r.project_id}")
    return {"archived": referenced, "unassigned": len(active)}


# ---------------------------------------------------------------- tasks

def _read_assignee(data, project):
    raw = data.get("assignment")
    if raw in (None, ""):
        return None
    a = Assignment.objects.filter(ACTIVE, pk=raw, project_role__project=project).select_related("user").first() if str(raw).isdigit() else None
    if a is None:
        raise RuleViolation("Choose someone who is on this project's crew.", field="assignment", code="not_crew")
    return a


def add_task(p: Project, data, actor) -> Task:
    ensure_not_archived(p)
    t = Task(project=p, title=text(data, "title", required=True, max_len=255),
             due_date=to_date(data.get("due_date"), "due_date"), assignment=_read_assignee(data, p))
    with transaction.atomic():
        t.save()
        audit(actor, f"added task {t.title}", f"project {p.id}")
        if t.assignment:
            notify(t.assignment.user, f"New task on {p.title}: {t.title}" + (f" (due {t.due_date})" if t.due_date else ""))
    return t


def edit_task(t: Task, data, actor) -> Task:
    """Edit title, deadline, status and assignee. Sending nothing new is not an error (the task is returned as it is)."""
    p = t.project
    ensure_not_archived(p)
    old = t.assignment
    before = (t.title, t.due_date, t.status, t.assignment_id)
    if "title" in data:
        t.title = text(data, "title", required=True, max_len=255)
    if "due_date" in data:
        t.due_date = to_date(data.get("due_date"), "due_date")
    if "status" in data:
        if data["status"] not in TASK_STATES:
            raise RuleViolation("Use todo, in_progress or done.", field="status", code="bad_status")
        t.status = data["status"]
    if "assignment" in data:
        t.assignment = _read_assignee(data, p)
    after = (t.title, t.due_date, t.status, t.assignment_id)
    if after == before:
        return t
    changed = [n for n, x, y in zip(("title", "deadline", "status", "assignee"), before, after) if x != y]
    with transaction.atomic():
        t.save()
        audit(actor, f"edited task {t.title} ({', '.join(changed)})", f"project {p.id}")
        if old and old.pk != t.assignment_id:
            notify(old.user, f"The task '{t.title}' on {p.title} was given to someone else.")
        if t.assignment and t.assignment_id != before[3]:
            notify(t.assignment.user, f"New task on {p.title}: {t.title}" + (f" (due {t.due_date})" if t.due_date else ""))
        elif t.assignment and ("deadline" in changed or "title" in changed):
            notify(t.assignment.user, f"Your task '{t.title}' on {p.title} changed" + (f": now due {t.due_date}." if t.due_date else "."))
    return t


def delete_task(t: Task, actor):
    p = t.project
    ensure_not_archived(p)
    old, title = t.assignment, t.title
    with transaction.atomic():
        t.delete()  # nothing references a task
        audit(actor, f"deleted task {title}", f"project {p.id}")
        if old:
            notify(old.user, f"The task '{title}' on {p.title} was removed.")


# ---------------------------------------------------------------- call sheets

def _sheet_message(c, prefix: str) -> str:
    return f"{prefix} {c.project.title}: call time {when(c.call_time)}." + (f" {c.notes}" if c.notes else "")


def add_call_sheet(p: Project, data, actor) -> CallSheet:
    ensure_not_archived(p)
    need(data, "call_time")
    call_time = to_dt(data["call_time"], "call_time")
    with transaction.atomic():
        c = CallSheet.objects.create(project=p, call_time=call_time, notes=text(data, "notes"))
        audit(actor, f"added a call sheet for {when(c.call_time)}", f"project {p.id}")
    return c


def edit_call_sheet(c: CallSheet, data, actor) -> int:
    """Edit call_time and notes; the crew are told unless notify is false. Returns how many people were told."""
    p = c.project
    ensure_not_archived(p)
    before = (c.call_time, c.notes)
    if "call_time" in data:
        c.call_time = to_dt(data["call_time"], "call_time")
    if "notes" in data:
        c.notes = text(data, "notes")
    if (c.call_time, c.notes) == before:
        raise RuleViolation("Nothing was changed.", code="no_change")
    crew = crew_users(p)
    with transaction.atomic():
        c.save()
        audit(actor, f"edited the call sheet for {when(c.call_time)}", f"project {p.id}")
        return notify_many(crew, _sheet_message(c, "Call sheet changed for")) if data.get("notify", True) is not False else 0


def delete_call_sheet(c: CallSheet, actor):
    p = c.project
    ensure_not_archived(p)
    crew, at = crew_users(p), when(c.call_time)
    with transaction.atomic():
        c.delete()  # nothing references a call sheet
        audit(actor, f"deleted the call sheet for {at}", f"project {p.id}")
        notify_many(crew, f"The call sheet for {p.title} on {at} was cancelled.")


def send_call_sheet(c: CallSheet, actor) -> int:
    """Send the current call sheet to everyone on the crew. Returns how many were told."""
    ensure_not_archived(c.project)
    crew = crew_users(c.project)
    if not crew:
        raise RuleViolation("Nobody is assigned to this project yet.", code="no_crew")
    with transaction.atomic():
        told = notify_many(crew, _sheet_message(c, "Call sheet update for"))
        audit(actor, f"sent the call sheet for {when(c.call_time)} to {told} crew", f"project {c.project_id}")
    return told
