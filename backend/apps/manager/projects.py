from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response

from apps.assignments.models import Assignment, Task
from apps.finance.models import Invoice
from apps.freelancers.models import OpenRole
from apps.projects.models import CallSheet, Project, ProjectRole, ProjectTemplate
from apps.sales.models import Quotation

from .common import ACTIVE, audit, full_name, get_obj, manager_api, need, to_dt
from rest_framework.exceptions import ValidationError

STAGES = [s for s, _ in Project.Stage.choices]


def label(stage: str) -> str:
    return stage.replace("_", " ").capitalize()


def blockers_for(project, target: str) -> list[str]:
    """Reasons a project cannot move to the target stage yet."""
    out = []
    if target == "confirmed" and not Invoice.objects.filter(project=project, type="deposit", status="paid").exists():
        out.append("The deposit has not been paid. Only the owner can waive it.")
    if target == "delivered":
        items = list(project.deliverables.all())
        if not items or any(d.status != "approved" for d in items):
            out.append("The client has not approved every deliverable yet.")
    if target == "paid" and (not project.invoices.exists() or project.invoices.exclude(status="paid").exists()):
        out.append("Not every invoice is paid.")
    return out


def active_assignments(role):
    return [a for a in role.assignments.all() if a.status not in ("cancelled", "declined")]


@manager_api("GET")
def project_list(request):
    qs = Project.objects.select_related("client").prefetch_related("roles__assignments").order_by("-created_at")
    if stage := request.query_params.get("stage"):
        qs = qs.filter(stage=stage)
    if q := request.query_params.get("q"):
        qs = qs.filter(title__icontains=q) | qs.filter(client__company_name__icontains=q)
    out = []
    for p in qs.distinct():
        roles = list(p.roles.all())
        out.append({
            "id": p.id, "title": p.title, "client": p.client.display_name, "client_type": p.client.client_type,
            "stage": p.stage, "stage_label": label(p.stage), "is_large": p.is_large,
            "start_date": p.start_date, "end_date": p.end_date,
            "roles_total": len(roles), "roles_filled": sum(1 for r in roles if active_assignments(r)),
        })
    return Response({"results": out, "stages": [{"value": s, "label": label(s)} for s in STAGES]})


@manager_api("GET")
def project_detail(request, pk):
    p = get_obj(Project, pk)
    open_roles = {o.project_role_id: o for o in OpenRole.objects.filter(project_role__project=p)}
    roles = []
    for r in p.roles.prefetch_related("assignments__user").order_by("id"):
        o = open_roles.get(r.id)
        roles.append({
            "id": r.id, "role_type": r.role_type, "rate": r.rate,
            "assignments": [{"id": a.id, "user_id": a.user_id, "name": full_name(a.user), "user_role": a.user.role,
                             "status": a.status, "from_time": a.from_time, "to_time": a.to_time}
                            for a in r.assignments.all() if a.status not in ("cancelled", "declined")],
            "open_role": {"id": o.id, "status": o.status} if o else None,
        })
    idx = STAGES.index(p.stage)
    nxt = STAGES[idx + 1] if idx + 1 < len(STAGES) else None
    return Response({
        "id": p.id, "title": p.title, "client": p.client.display_name, "client_type": p.client.client_type,
        "stage": p.stage, "stage_label": label(p.stage), "is_large": p.is_large,
        "start_date": p.start_date, "end_date": p.end_date,
        "stages": [{"value": s, "label": label(s)} for s in STAGES], "stage_index": idx,
        "next_stage": nxt, "next_stage_label": label(nxt) if nxt else None,
        "blockers": blockers_for(p, nxt) if nxt else [],
        "roles": roles,
        "tasks": [{"id": t.id, "title": t.title, "due_date": t.due_date, "status": t.status,
                   "assignee": full_name(t.assignment.user) if t.assignment else None}
                  for t in p.tasks.select_related("assignment__user").order_by("due_date", "id")],
        "call_sheets": [{"id": c.id, "call_time": c.call_time, "notes": c.notes} for c in p.call_sheets.order_by("call_time")],
        "equipment": [{"id": b.id, "item": f"{b.equipment.category} {b.equipment.serial_no}", "from_time": b.from_time, "to_time": b.to_time, "status": b.status}
                      for b in p.equipment_bookings.select_related("equipment")],
        "studios": [{"id": b.id, "studio": b.studio.name, "from_time": b.from_time, "to_time": b.to_time} for b in p.studio_bookings.select_related("studio")],
        "invoices": [{"type": i.type, "amount": i.amount, "status": i.status, "due_date": i.due_date} for i in p.invoices.order_by("id")],
        "deliverables": [{"id": d.id, "name": d.name, "status": d.status} for d in p.deliverables.all()],
    })


@manager_api("POST")
def project_advance(request, pk):
    p = get_obj(Project, pk)
    idx = STAGES.index(p.stage)
    if idx + 1 >= len(STAGES):
        raise ValidationError({"detail": "This project is already closed."})
    target = STAGES[idx + 1]
    problems = blockers_for(p, target)
    waived = target == "confirmed" and bool(request.data.get("waive_deposit"))
    if waived:
        if request.user.role != "owner":
            raise ValidationError({"detail": "Only the owner can waive the deposit."})
        problems = [x for x in problems if "deposit" not in x]
    if problems:
        raise ValidationError({"detail": " ".join(problems)})
    p.stage = target
    p.save(update_fields=["stage", "updated_at"])
    audit(request.user, f"moved project to {target}" + (" (deposit waived)" if waived else ""), f"project {p.id}")
    return Response({"stage": p.stage, "stage_label": label(p.stage)})


@manager_api("GET")
def accepted_quotations(request):
    """Accepted quotations that do not have a project yet (for 'create project')."""
    qs = Quotation.objects.filter(status="accepted", project__isnull=True).select_related("enquiry__client")
    return Response({
        "results": [{"id": q.id, "client": q.enquiry.client.display_name, "service": q.enquiry.service_type,
                     "total": q.total, "event_date": q.enquiry.event_date} for q in qs],
        "templates": [{"id": t.id, "name": t.name} for t in ProjectTemplate.objects.order_by("name")],
    })


@manager_api("POST")
def project_from_quotation(request):
    need(request.data, "quotation")
    q = get_obj(Quotation, request.data["quotation"])
    if q.status != "accepted":
        raise ValidationError({"quotation": "Only an accepted quotation can become a project."})
    if Project.objects.filter(quotation=q).exists():
        raise ValidationError({"quotation": "This quotation already has a project."})
    template = get_obj(ProjectTemplate, request.data["template"]) if request.data.get("template") else None
    client = q.enquiry.client
    p = Project.objects.create(
        quotation=q, client=client, template=template,
        title=(request.data.get("title") or f"{client.display_name}: {q.enquiry.service_type}").strip(),
        is_large=bool(request.data.get("is_large")), stage="quoted", start_date=q.enquiry.event_date,
    )
    audit(request.user, "created project from quotation", f"project {p.id}")
    return Response({"id": p.id}, status=201)


@manager_api("POST")
def role_add(request, pk):
    p = get_obj(Project, pk)
    need(request.data, "role_type")
    r = ProjectRole.objects.create(project=p, role_type=request.data["role_type"].strip(), rate=request.data.get("rate") or None)
    return Response({"id": r.id}, status=201)


@manager_api("DELETE")
def role_delete(request, pk):
    r = get_obj(ProjectRole, pk)
    if r.assignments.filter(ACTIVE).exists():
        raise ValidationError({"detail": "Cancel the assignments on this role first."})
    r.delete()
    return Response(status=204)


@manager_api("POST")
def task_add(request, pk):
    p = get_obj(Project, pk)
    need(request.data, "title")
    t = Task.objects.create(project=p, title=request.data["title"].strip(), due_date=request.data.get("due_date") or None,
                            assignment_id=request.data.get("assignment") or None)
    return Response({"id": t.id}, status=201)


@manager_api("PATCH", "DELETE")
def task_detail(request, pk):
    t = get_obj(Task, pk)
    if request.method == "DELETE":
        t.delete()
        return Response(status=204)
    for field in ("title", "due_date", "status"):
        if field in request.data:
            setattr(t, field, request.data[field] or None if field == "due_date" else request.data[field])
    if t.status not in ("todo", "in_progress", "done"):
        raise ValidationError({"status": "Use todo, in_progress or done."})
    t.save()
    return Response({"id": t.id, "status": t.status})


@manager_api("POST")
def call_sheet_add(request, pk):
    p = get_obj(Project, pk)
    need(request.data, "call_time")
    c = CallSheet.objects.create(project=p, call_time=to_dt(request.data["call_time"], "call_time"), notes=request.data.get("notes", ""))
    return Response({"id": c.id}, status=201)
