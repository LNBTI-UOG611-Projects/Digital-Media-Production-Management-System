from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Avg
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.models import Certification, User, UserSkill
from apps.assignments.models import Assignment
from apps.employees.models import EmployeeProfile, LeaveRequest
from apps.freelancers.models import FreelancerProfile
from apps.projects.models import ProjectRole
from apps.ratings.models import Rating

from .common import ACTIVE, FREELANCER_ROLES, audit, django_errors, full_name, get_obj, manager_api, need, notify, role_window, skill_needed, to_dt


def on_leave(user, start, end) -> bool:
    return LeaveRequest.objects.filter(
        employee__user=user, status="approved",
        from_date__lte=timezone.localtime(end).date(), to_date__gte=timezone.localtime(start).date(),
    ).exists()


def clashes(user, start, end, exclude=None):
    qs = Assignment.objects.filter(ACTIVE, user=user, from_time__lt=end, to_time__gt=start).select_related("project_role__project")
    return qs.exclude(pk=exclude) if exclude else qs


@manager_api("GET")
def candidates(request, pk):
    """Who could fill this role, best match first. ?from=&to= choose the time window (default: the project dates)."""
    role = get_obj(ProjectRole, pk)
    project = role.project
    start, end = role_window(project)
    if request.query_params.get("from"):
        start = to_dt(request.query_params["from"], "from")
    if request.query_params.get("to"):
        end = to_dt(request.query_params["to"], "to")
    if start >= end:
        raise ValidationError({"to": "The end must be after the start."})
    rt = role.role_type.lower()
    employees_only = any(w in rt for w in ("voice", "present"))
    freelancer_ok = project.is_large and any(w in rt for w in FREELANCER_ROLES) and not employees_only
    skill = skill_needed(role.role_type)
    wants_drone = "drone" in rt

    people = list(User.objects.filter(role="employee", status="active"))
    if freelancer_ok:
        people += list(User.objects.filter(role="freelancer", status="active"))
    rates = dict(EmployeeProfile.objects.values_list("user_id", "day_rate"))
    tiers = {}
    for uid, rate, tier in FreelancerProfile.objects.values_list("user_id", "day_rate", "tier"):
        rates[uid] = rate
        tiers[uid] = tier
    people = [u for u in people if not (u.role == "freelancer" and tiers.get(u.id) in ("applicant", "suspended", "blacklisted"))]  # not vetted yet, or blocked
    ids = [u.id for u in people]

    # Everything below is loaded once for the whole list, not once per person.
    user_skill = {s.user_id: s for s in UserSkill.objects.filter(user_id__in=ids, skill__name=skill)} if skill else {}
    ratings = (Rating.objects.filter(assignment__user_id__in=ids, rater_type="manager")
               .values("assignment__user_id").annotate(a=Avg("overall")))
    avg_of = {r["assignment__user_id"]: r["a"] for r in ratings}
    busy_of: dict[int, list] = {}
    for c in Assignment.objects.filter(ACTIVE, user_id__in=ids, from_time__lt=end, to_time__gt=start).select_related("project_role__project"):
        busy_of.setdefault(c.user_id, []).append(c)
    first_day, last_day = timezone.localtime(start).date(), timezone.localtime(end).date()
    on_leave_ids = set(LeaveRequest.objects.filter(employee__user_id__in=ids, status="approved", from_date__lte=last_day, to_date__gte=first_day)
                       .values_list("employee__user_id", flat=True))
    licensed_ids = set(Certification.objects.filter(user_id__in=ids, name__icontains="drone", expiry_date__gte=first_day)
                       .values_list("user_id", flat=True)) if wants_drone else set()
    out = []
    for u in people:
        us = user_skill.get(u.id)
        avg = avg_of.get(u.id)
        busy = busy_of.get(u.id, [])
        leave = u.role == "employee" and u.id in on_leave_ids
        licensed = (not wants_drone) or u.id in licensed_ids
        skill_part = (us.level / 5 if us else 0.3) * (1 if (us and us.verified) or not us else 0.8)
        rating_part = (float(avg) / 5) if avg is not None else 0.6
        score = round(100 * (0.55 * skill_part + 0.45 * rating_part))
        issues = []
        if leave:
            issues.append("On approved leave")
        if busy:
            issues.append("Already booked on " + ", ".join(sorted({c.project_role.project.title for c in busy})))
        if not licensed:
            issues.append("No valid drone licence")
        out.append({
            "user_id": u.id, "name": full_name(u), "kind": u.role, "score": score,
            "skill": skill, "skill_level": us.level if us else None, "skill_verified": bool(us and us.verified),
            "rating": round(float(avg), 2) if avg is not None else None,
            "day_rate": rates.get(u.id), "tier": tiers.get(u.id),
            "available": not leave and licensed and not busy,
            "conflict": bool(busy), "blocked": leave or not licensed, "issues": issues,
        })
    out.sort(key=lambda c: (c["blocked"], c["conflict"], -c["score"]))
    return Response({
        "role": {"id": role.id, "role_type": role.role_type, "project": project.title, "is_large": project.is_large},
        "from_time": start, "to_time": end, "freelancers_allowed": freelancer_ok, "results": out,
    })


@manager_api("POST")
def assign(request):
    """Give a role to a person. Rules are always checked. Only a double booking can be overridden, with a reason."""
    need(request.data, "project_role", "user")
    role = get_obj(ProjectRole, request.data["project_role"])
    user = get_obj(User, request.data["user"])
    start, end = role_window(role.project)
    if request.data.get("from_time"):
        start = to_dt(request.data["from_time"], "from_time")
    if request.data.get("to_time"):
        end = to_dt(request.data["to_time"], "to_time")
    a = Assignment(project_role=role, user=user, from_time=start, to_time=end, status="confirmed")
    reason = (request.data.get("override_reason") or "").strip()

    if user.role == "employee" and on_leave(user, start, end):
        raise ValidationError({"user": ["This person is on approved leave during this time."]})
    try:
        a.full_clean()
    except DjangoValidationError as exc:
        errors = exc.message_dict
        overlap_only = set(errors) == {"from_time"} and all("already booked" in m for m in errors["from_time"])
        if not (overlap_only and reason):
            if overlap_only:
                errors["override_reason"] = ["Give a reason to book this person twice."]
            raise ValidationError(errors)
        audit(request.user, f"overrode a double booking for {full_name(user)}: {reason}", f"project {role.project_id}")
    with transaction.atomic():
        a.save()
    notify(user, f"You have been assigned to {role.project.title} as {role.role_type}.")
    audit(request.user, f"assigned {full_name(user)} as {role.role_type}", f"project {role.project_id}")
    return Response({"id": a.id}, status=201)


@manager_api("PATCH")
def assignment_update(request, pk):
    a = get_obj(Assignment, pk)
    if request.data.get("status") != "cancelled":
        raise ValidationError({"status": "Only cancelling is supported."})
    a.status = "cancelled"
    a.save(update_fields=["status", "updated_at"])
    notify(a.user, f"Your assignment on {a.project_role.project.title} was cancelled.")
    audit(request.user, f"cancelled the assignment of {full_name(a.user)}", f"project {a.project_role.project_id}")
    return Response({"id": a.id, "status": a.status})
