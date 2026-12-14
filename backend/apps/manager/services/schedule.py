"""The month calendar on Manager > Schedule: for every day of a 6-week grid, who works on what, who is on leave,
what equipment and studios are booked, and who is double booked. Five queries for the whole grid."""
from datetime import date, timedelta

from django.utils import timezone

from apps.assignments.models import Assignment
from apps.employees.models import LeaveRequest
from apps.resources.models import EquipmentBooking, StudioBooking
from apps.reports.services import EDIT_WORDS, _midnight, _overlaps

from ..common import full_name
from .rules import ACTIVE


def month_grid(month_start: date) -> list[date]:
    """The 42 days (Monday first) that show the month, the same grid as the freelancer availability calendar."""
    first = month_start - timedelta(days=month_start.weekday())
    return [first + timedelta(days=i) for i in range(42)]


def _days(lo, hi, grid_first: date, grid_last: date) -> list[date]:
    """The grid days a time span [lo, hi) touches."""
    d = max(lo.date() if hasattr(lo, "date") else lo, grid_first)
    last = min((hi - timedelta(microseconds=1)).date() if hasattr(hi, "date") else hi, grid_last)
    out = []
    while d <= last:
        out.append(d)
        d += timedelta(days=1)
    return out


def month_schedule(month_start: date) -> dict:
    grid = month_grid(month_start)
    first, last = grid[0], grid[-1]
    start, end = _midnight(first), _midnight(last + timedelta(days=1))
    days = {d: {"date": d.isoformat(), "jobs": [], "leave": [], "bookings": [], "conflicts": []} for d in grid}

    assignments = list(Assignment.objects.filter(ACTIVE, from_time__lt=end, to_time__gt=start)
                       .select_related("user", "project_role__project").order_by("from_time"))
    per_user_day: dict[tuple, list] = {}
    for a in assignments:
        role = a.project_role.role_type
        for d in _days(_local(a.from_time), _local(a.to_time), first, last):
            days[d]["jobs"].append({"person": full_name(a.user), "role": role, "project": a.project_role.project.title,
                                    "project_id": a.project_role.project_id, "from_time": a.from_time, "to_time": a.to_time,
                                    "type": "edit" if any(w in role.lower() for w in EDIT_WORDS) else "shoot"})
            per_user_day.setdefault((a.user_id, d), []).append(a)
    for (_, d), todays in per_user_day.items():
        if any(_overlaps(x, y) for i, x in enumerate(todays) for y in todays[i + 1:]):
            days[d]["conflicts"].append(full_name(todays[0].user))

    for lv in LeaveRequest.objects.filter(status="approved", from_date__lte=last, to_date__gte=first).select_related("employee__user"):
        for d in _days(lv.from_date, lv.to_date, first, last):
            days[d]["leave"].append(full_name(lv.employee.user))

    for b in (EquipmentBooking.objects.filter(from_time__lt=end, to_time__gt=start).exclude(status="cancelled")
              .select_related("equipment", "project")):
        for d in _days(_local(b.from_time), _local(b.to_time), first, last):
            days[d]["bookings"].append({"kind": "Equipment", "what": f"{b.equipment.category} {b.equipment.serial_no}",
                                        "project": b.project.title, "project_id": b.project_id})
    for b in StudioBooking.objects.filter(from_time__lt=end, to_time__gt=start, status="booked").select_related("studio", "project"):
        for d in _days(_local(b.from_time), _local(b.to_time), first, last):
            days[d]["bookings"].append({"kind": "Studio", "what": b.studio.name, "project": b.project.title, "project_id": b.project_id})

    return {"month": month_start.isoformat(), "from": first.isoformat(), "to": last.isoformat(), "days": list(days.values())}


def _local(dt):
    return timezone.localtime(dt)
