"""Numbers for the Manager dashboard. Plain Django ORM only, so it works on PostgreSQL and SQLite."""
from datetime import date, datetime, time, timedelta

from django.db.models import Count, Exists, OuterRef, Q
from django.utils import timezone

from apps.assignments.models import Assignment
from apps.deliverables.models import DeliverableVersion
from apps.employees.models import EmployeeProfile, LeaveRequest
from apps.finance.models import Invoice
from apps.freelancers.models import FreelancerProfile, JobApplication, OpenRole
from apps.projects.models import Project
from apps.resources.models import EquipmentBooking
from apps.manager.services.rules import ACTIVE as ACTIVE_ASSIGNMENT
from apps.manager.services.rules import LOCKED_STAGES as DONE_STAGES  # delivered or later: no longer "in progress"
from apps.manager.services.rules import QC_PENDING, overdue_equipment
from core.db import count_many

EDIT_WORDS = ("edit", "colour", "color", "sound", "mix")
OPEN_APPLICATION = ("submitted", "shortlisted")


def _midnight(d: date) -> datetime:
    """Start of a calendar day in the project's time zone (see TIME_ZONE in settings)."""
    return timezone.make_aware(datetime.combine(d, time.min))


def _overlaps(a, b) -> bool:
    return a.from_time < b.to_time and b.from_time < a.to_time


def week_label(monday: date, sunday: date) -> str:
    if monday.month == sunday.month:
        return f"{monday.day} to {sunday.day} {sunday:%B %Y}"
    return f"{monday.day} {monday:%B} to {sunday.day} {sunday:%B %Y}"


def _money(value) -> str:
    return f"LKR {int(value):,}" if value is not None else "Not stated"


def week_schedule(ref: date) -> dict:
    """Who works when in the week containing ref, and each employee's workload. Three queries."""
    monday = ref - timedelta(days=ref.weekday())
    sunday = monday + timedelta(days=6)
    days = [monday + timedelta(days=i) for i in range(7)]
    start, end = _midnight(monday), _midnight(sunday + timedelta(days=1))

    # ---- who works when this week
    assignments = list(
        Assignment.objects.filter(ACTIVE_ASSIGNMENT, from_time__lt=end, to_time__gt=start)
        .select_related("user", "project_role__project")
    )
    by_user: dict[int, list] = {}
    for a in assignments:
        by_user.setdefault(a.user_id, []).append(a)
    leave_days: dict[int, set] = {}  # user id -> dates on approved leave
    for lv in LeaveRequest.objects.filter(status="approved", from_date__lte=sunday, to_date__gte=monday).select_related("employee"):
        span = leave_days.setdefault(lv.employee.user_id, set())
        d = max(lv.from_date, monday)
        while d <= min(lv.to_date, sunday):
            span.add(d)
            d += timedelta(days=1)

    people = [(p.user, p.job_title) for p in EmployeeProfile.objects.select_related("user").order_by("user__first_name")]
    employee_ids = {u.id for u, _ in people}
    freelancers = {a.user for a in assignments if a.user_id not in employee_ids and a.user.role == "freelancer"}
    people += [(u, "Freelancer") for u in sorted(freelancers, key=lambda u: u.first_name)]

    def day_assignments(user_id, d):
        lo, hi = _midnight(d), _midnight(d + timedelta(days=1))
        return [a for a in by_user.get(user_id, []) if a.from_time < hi and a.to_time > lo]

    schedule, workload = [], []
    busy_total = capacity_total = 0
    for user, title in people:
        cells, busy, capacity = [], 0, 0
        for d in days:
            on_leave = d in leave_days.get(user.id, set())
            todays = day_assignments(user.id, d)
            if on_leave:
                cell = {"type": "leave", "label": "Leave"}
            elif not todays:
                cell = {"type": "free", "label": ""}
            elif any(_overlaps(x, y) for i, x in enumerate(todays) for y in todays[i + 1:]):
                cell = {"type": "conflict", "label": "Double booked"}
            else:
                first = todays[0]
                role = first.project_role.role_type.lower()
                cell = {"type": "edit" if any(w in role for w in EDIT_WORDS) else "shoot", "label": first.project_role.project.title}
            cells.append(cell)
            if d.weekday() < 5 and not on_leave:  # Monday to Friday is the working week
                capacity += 1
                busy += 1 if todays else 0
        schedule.append({"person": user.get_full_name() or user.username, "role": title, "cells": cells})
        if user.id in employee_ids:
            workload.append({"name": user.get_full_name() or user.username, "percent": round(100 * busy / capacity) if capacity else 0})
            busy_total += busy
            capacity_total += capacity
    workload.sort(key=lambda w: -w["percent"])
    utilisation = round(100 * busy_total / capacity_total) if capacity_total else 0
    return {"monday": monday, "sunday": sunday, "days": days, "assignments": assignments,
            "schedule": schedule, "workload": workload, "utilisation": utilisation}


def build_manager_dashboard(ref: date) -> dict:
    week = week_schedule(ref)
    monday, sunday, days = week["monday"], week["sunday"], week["days"]
    schedule, workload, utilisation = week["schedule"], week["workload"], week["utilisation"]

    # ---- pending actions (all counted in one round trip)
    open_apps = JobApplication.objects.filter(open_role__status="open", status__in=OPEN_APPLICATION)
    counts = count_many(
        pending_leave=LeaveRequest.objects.filter(status="pending"),
        new_requests=JobApplication.objects.filter(status="submitted", open_role__status="open"),
        to_check=DeliverableVersion.objects.filter(**QC_PENDING),
        to_vet=FreelancerProfile.objects.filter(tier="applicant"),
        overdue_gear=EquipmentBooking.objects.filter(overdue_equipment()),
        open_roles=OpenRole.objects.filter(status="open"),
        open_apps=open_apps,
    )
    pending_leave, new_requests, to_check, to_vet, overdue_gear, open_roles = (
        counts[k] for k in ("pending_leave", "new_requests", "to_check", "to_vet", "overdue_gear", "open_roles"))
    pending_actions = [
        {"label": "Approve leave requests", "count": pending_leave, "href": "/manager/leave"},
        {"label": "Review freelancer job requests", "count": new_requests, "href": "/manager/job-board"},
        {"label": "Quality-check deliverables", "count": to_check, "href": "/manager/deliverables"},
        {"label": "Vet new freelancer applications", "count": to_vet, "href": "/manager/freelancers"},
        {"label": "Overdue equipment returns", "count": overdue_gear, "href": "/manager/equipment"},
    ]

    # ---- job board
    applicants = [
        {
            "name": a.freelancer.user.get_full_name() or a.freelancer.user.username,
            "role": a.open_role.project_role.role_type,
            "project": a.open_role.project_role.project.title,
            "match": float(a.match_score or 0),
            "tier": a.freelancer.tier.capitalize(),
            "rate": _money(a.proposed_rate),
        }
        for a in open_apps.select_related("freelancer__user", "open_role__project_role__project").order_by("-match_score")[:5]
    ]

    # ---- projects that need attention
    at_risk = []
    projects = Project.objects.exclude(stage__in=DONE_STAGES).annotate(
        late_tasks=Count("tasks", filter=Q(tasks__due_date__lt=ref) & ~Q(tasks__status="done")),
        late_invoice=Exists(Invoice.objects.filter(project=OuterRef("pk"), due_date__lt=ref).exclude(status__in=("paid", "cancelled"))),
    ).order_by("end_date")
    for p in projects:
        reasons = []
        if p.end_date:
            left = (p.end_date - ref).days
            if left < 0:
                reasons.append(f"{-left} day(s) past the end date")
            elif left <= 7:
                reasons.append(f"Due in {left} day(s), still in {p.stage.replace('_', ' ')}")
        if p.late_tasks:
            reasons.append(f"{p.late_tasks} overdue task(s)")
        if p.late_invoice:
            reasons.append("An invoice is overdue")
        if reasons:
            at_risk.append({"title": p.title, "reason": ". ".join(reasons), "due": f"Due {p.end_date:%a %d %b}" if p.end_date else "No end date"})

    return {
        "reference_date": ref.isoformat(),
        "week": {"start": monday.isoformat(), "end": sunday.isoformat(), "label": week_label(monday, sunday)},
        "kpis": [
            {"label": "Team utilisation", "value": f"{utilisation}%", "note": "this week"},
            {"label": "Leave requests", "value": str(pending_leave), "note": "waiting for approval", "href": "/manager/leave"},
            {"label": "Open roles", "value": str(open_roles), "note": f"{counts['open_apps']} applications", "href": "/manager/job-board"},
            {"label": "At-risk projects", "value": str(len(at_risk)), "note": "need attention", "tone": "alert" if at_risk else None, "href": "#at-risk"},
        ],
        "days": [f"{d:%a} {d.day}" for d in days],
        "schedule": schedule,
        "pending_actions": pending_actions,
        "workload": workload,
        "applicants": applicants,
        "at_risk": at_risk[:6],
    }
