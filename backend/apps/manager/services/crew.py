"""Crew: who may fill a role, and booking, editing, cancelling and replacing people on roles."""
from django.db import transaction
from django.db.models import Avg
from django.utils import timezone

from apps.accounts.models import User, UserSkill
from apps.assignments.models import Assignment, Task
from apps.employees.models import EmployeeProfile
from apps.freelancers.models import FreelancerProfile
from apps.ratings.models import Rating

from ..common import audit, find, full_clean_or_violation, full_name, notify, role_window, skill_needed, to_dt, to_money, when
from ..exceptions import RuleViolation
from .rules import (ACTIVE, UNVETTED_OR_BLOCKED, VETTED_TIERS, ensure_unlocked, freelancers_allowed,
                    licensed_user_ids, needs_drone_licence, on_leave_user_ids)

INACTIVE = ("cancelled", "declined")


def match_score(user_skill, avg_rating) -> int:
    """0-100: 55% the needed skill (level/5, x0.8 if unverified, 0.3 if none), 45% the manager rating (avg/5, 0.6 if none)."""
    us = user_skill
    skill_part = (us.level / 5 if us else 0.3) * (1 if (us and us.verified) or not us else 0.8)
    rating_part = (float(avg_rating) / 5) if avg_rating is not None else 0.6
    return round(100 * (0.55 * skill_part + 0.45 * rating_part))


def match_score_for(user, role_type: str) -> int:
    """match_score() for one person and one role type, e.g. a freelancer applying to an open role."""
    skill = skill_needed(role_type)
    us = UserSkill.objects.filter(user=user, skill__name=skill).first() if skill else None
    avg = Rating.objects.filter(assignment__user=user, rater_type="manager").aggregate(a=Avg("overall"))["a"]
    return match_score(us, avg)


def candidates(role, start, end) -> tuple[bool, list[dict]]:
    """Who could fill this role in [start, end], best match first, with the reasons anyone is blocked or busy.

    Returns (freelancers_allowed, rows). The same rules as check_rules(), worked out for everyone at once.
    """
    if start >= end:
        raise RuleViolation("The end must be after the start.", field="to", code="bad_window")
    freelancer_ok = freelancers_allowed(role)
    skill = skill_needed(role.role_type)
    wants_drone = needs_drone_licence(role.role_type)

    people = list(User.objects.filter(role="employee", status="active"))
    if freelancer_ok:
        people += list(User.objects.filter(role="freelancer", status="active"))
    rates = dict(EmployeeProfile.objects.values_list("user_id", "day_rate"))
    tiers = {}
    for uid, rate, tier in FreelancerProfile.objects.values_list("user_id", "day_rate", "tier"):
        rates[uid] = rate
        tiers[uid] = tier
    people = [u for u in people if not (u.role == "freelancer" and tiers.get(u.id) in UNVETTED_OR_BLOCKED)]
    ids = [u.id for u in people]

    # Everything below is loaded once for the whole list, not once per person.
    user_skill = {s.user_id: s for s in UserSkill.objects.filter(user_id__in=ids, skill__name=skill)} if skill else {}
    ratings = (Rating.objects.filter(assignment__user_id__in=ids, rater_type="manager")
               .values("assignment__user_id").annotate(a=Avg("overall")))
    avg_of = {r["assignment__user_id"]: r["a"] for r in ratings}
    busy_of: dict[int, list] = {}
    for c in Assignment.objects.filter(ACTIVE, user_id__in=ids, from_time__lt=end, to_time__gt=start).select_related("project_role__project"):
        busy_of.setdefault(c.user_id, []).append(c)
    on_leave_ids = on_leave_user_ids(ids, start, end)
    licensed_ids = licensed_user_ids(ids, timezone.localtime(start).date()) if wants_drone else set()
    out = []
    for u in people:
        us = user_skill.get(u.id)
        avg = avg_of.get(u.id)
        busy = busy_of.get(u.id, [])
        leave = u.role == "employee" and u.id in on_leave_ids
        licensed = (not wants_drone) or u.id in licensed_ids
        score = match_score(us, avg)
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
    return freelancer_ok, out


def check_rules(a: Assignment, reason: str = "") -> bool:
    """Run every booking rule on an unsaved assignment.

    Returns True when the only problem was a double booking and the manager gave a reason (the caller logs it).
    Raises RuleViolation for anything else. Leave, suspension, vetting, licences and role types are never overridable.
    Role-type, freelancer and double-booking rules come from Assignment.clean() (via full_clean); this adds the rest.
    """
    role, user = a.project_role, a.user
    errors: dict[str, list[str]] = {}
    add = lambda field, msg: errors.setdefault(field, []).append(msg)  # noqa: E731
    if role.status == "cancelled":
        add("detail", "This role has been removed from the project.")
    if user.role not in ("employee", "freelancer"):
        add("user", "Only employees and freelancers can be crew.")
    if user.role == "employee" and a.from_time and a.to_time and on_leave_user_ids([user.id], a.from_time, a.to_time):
        add("user", "This person is on approved leave during this time.")
    if user.role == "freelancer":
        tier = FreelancerProfile.objects.filter(user=user).values_list("tier", flat=True).first()
        if tier not in VETTED_TIERS:
            add("user", "This freelancer has not been vetted yet." if tier in (None, "applicant") else f"This freelancer is {tier} and cannot be booked.")
    if needs_drone_licence(role.role_type) and a.from_time:
        if not licensed_user_ids([user.id], timezone.localtime(a.from_time).date()):
            add("user", "A drone role needs a person with a valid drone licence.")
    try:
        full_clean_or_violation(a)
    except RuleViolation as exc:
        for field, messages in exc.errors.items():
            errors.setdefault(field, []).extend(messages)
    if not errors:
        return False
    overlap_only = set(errors) == {"from_time"} and all("already booked" in m for m in errors["from_time"])
    if overlap_only and reason:
        return True
    if overlap_only:
        errors["override_reason"] = ["Give a reason to book this person twice."]
    raise RuleViolation(errors=errors, code="double_booking" if overlap_only else "crew_rule")


def _read_times(data, a: Assignment):
    if data.get("from_time"):
        a.from_time = to_dt(data["from_time"], "from_time")
    if data.get("to_time"):
        a.to_time = to_dt(data["to_time"], "to_time")


def _ensure_active(a: Assignment):
    ensure_unlocked(a.project_role.project)
    if a.status in INACTIVE:
        raise RuleViolation(f"This booking is already {a.status}.", code="inactive_booking")


def assign_crew(role, user, data, actor) -> Assignment:
    """Give a role to a person (data: from_time, to_time, rate, notes, override_reason). Only a double booking can be overridden."""
    ensure_unlocked(role.project)
    if role.assignments.filter(ACTIVE).count() >= role.count:
        raise RuleViolation(f"This role already has the {role.count} people it needs. Raise the number needed first.", code="role_full")
    start, end = role_window(role.project, role)
    a = Assignment(project_role=role, user=user, from_time=start, to_time=end, status="confirmed",
                   rate=to_money(data.get("rate"), "rate"), notes=(data.get("notes") or "").strip())
    _read_times(data, a)
    reason = (data.get("override_reason") or "").strip()
    overrode = check_rules(a, reason)
    with transaction.atomic():
        if overrode:
            audit(actor, f"overrode a double booking for {full_name(user)}: {reason}", f"project {role.project_id}")
        a.save()
        notify(user, f"You have been assigned to {role.project.title} as {role.role_type}.")
        audit(actor, f"assigned {full_name(user)} as {role.role_type}", f"project {role.project_id}")
    return a


def cancel_assignment(a: Assignment, status, reason: str, actor) -> Assignment:
    """Cancel a booking ({"status": "cancelled"} is the only status change allowed). The person is told."""
    _ensure_active(a)
    if status != "cancelled":
        raise RuleViolation("Only cancelling is supported.", field="status", code="bad_status")
    why = (reason or "").strip()
    project = a.project_role.project
    with transaction.atomic():
        a.status = "cancelled"
        a.save(update_fields=["status", "updated_at"])
        notify(a.user, f"Your assignment on {project.title} was cancelled." + (f" Reason: {why}" if why else ""))
        audit(actor, f"cancelled the assignment of {full_name(a.user)}" + (f": {why}" if why else ""), f"project {project.id}")
    return a


def edit_assignment(a: Assignment, data, actor) -> Assignment:
    """Edit from_time, to_time, rate and notes. Every booking rule is checked again."""
    _ensure_active(a)
    role, project = a.project_role, a.project_role.project
    before = (a.from_time, a.to_time, a.rate, a.notes)
    _read_times(data, a)
    if "rate" in data:
        a.rate = to_money(data["rate"], "rate")
    if "notes" in data:
        a.notes = (data["notes"] or "").strip()
    if (a.from_time, a.to_time, a.rate, a.notes) == before:
        raise RuleViolation("Nothing was changed.", code="no_change")
    reason = (data.get("override_reason") or "").strip()
    overrode = check_rules(a, reason)
    changed = [n for n, old, new in zip(("times", "times", "rate", "notes"), before, (a.from_time, a.to_time, a.rate, a.notes)) if old != new]
    changed = list(dict.fromkeys(changed))
    with transaction.atomic():
        if overrode:
            audit(actor, f"overrode a double booking for {full_name(a.user)}: {reason}", f"project {project.id}")
        a.save()
        audit(actor, f"edited the booking of {full_name(a.user)} ({', '.join(changed)})", f"project {project.id}")
        notify(a.user, f"Your booking as {role.role_type} on {project.title} was updated: {when(a.from_time)} to {when(a.to_time)}.")
    return a


def replace_crew(a: Assignment, user_id, data, actor) -> Assignment:
    """Take one person off a role and put another in the same slot, in one step. Tasks move to the new person."""
    _ensure_active(a)
    role, project = a.project_role, a.project_role.project
    new_user = find(User, user_id)
    if new_user.pk == a.user_id:
        raise RuleViolation("Choose a different person.", field="user", code="same_person")
    reason = (data.get("override_reason") or "").strip()
    why = (data.get("reason") or "").strip()
    old_user = a.user
    with transaction.atomic():
        a.status = "cancelled"
        a.save(update_fields=["status", "updated_at"])
        new = Assignment(project_role=role, user=new_user, from_time=a.from_time, to_time=a.to_time, status="confirmed",
                         rate=to_money(data.get("rate"), "rate"), notes=a.notes)
        overrode = check_rules(new, reason)  # a RuleViolation here rolls the cancellation back too
        new.save()
        Task.objects.filter(assignment=a).update(assignment=new)
        if overrode:
            audit(actor, f"overrode a double booking for {full_name(new_user)}: {reason}", f"project {project.id}")
        audit(actor, f"replaced {full_name(old_user)} with {full_name(new_user)} as {role.role_type}" + (f": {why}" if why else ""), f"project {project.id}")
        notify(old_user, f"You have been taken off {project.title} ({role.role_type})." + (f" Reason: {why}" if why else ""))
        notify(new_user, f"You have been assigned to {project.title} as {role.role_type}: {when(new.from_time)} to {when(new.to_time)}.")
    return new
