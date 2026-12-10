"""People: employees and freelancers (profile, skills, licences, deactivation), leave, portfolio items and tiers."""
from datetime import datetime, time, timedelta

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Certification, Skill, UserSkill
from apps.assignments.models import Assignment
from apps.employees.models import EmployeeProfile, LeaveRequest
from apps.freelancers.models import FreelancerProfile, Invitation, PortfolioItem, PortfolioReview

from ..common import audit, full_name, need, notify, text, to_date, to_money, when
from ..exceptions import RuleViolation
from .rules import ACTIVE, needs_drone_licence, upcoming_work

TIERS = tuple(FreelancerProfile.Tier.values)  # applicant, probation, approved, preferred, suspended, blacklisted
BLOCKING_TIERS = ("suspended", "blacklisted")
VERIFICATION = ("verified", "unverified", "doubtful")


def decide_leave(leave, decision, actor):
    """Approve or reject a pending leave request. The employee is told."""
    if decision not in ("approve", "reject"):
        raise RuleViolation("Use approve or reject.", field="decision", code="bad_decision")
    if leave.status != "pending":
        raise RuleViolation(f"This request was already {leave.status}.", code="already_decided")
    with transaction.atomic():
        leave.status = "approved" if decision == "approve" else "rejected"
        leave.save(update_fields=["status", "updated_at"])
        notify(leave.employee.user, f"Your leave from {leave.from_date:%d %b} to {leave.to_date:%d %b} was {leave.status}.")
        audit(actor, f"{leave.status} leave for {full_name(leave.employee.user)}", f"leave request {leave.id}")
    return leave


def review_portfolio(item, data, actor):
    """Score a portfolio item (0-5) and set its verification."""
    need(data, "score", "verification")
    try:
        score = float(data["score"])
    except (TypeError, ValueError):
        raise RuleViolation("Enter a number from 0 to 5.", field="score", code="bad_input")
    if not 0 <= score <= 5:
        raise RuleViolation("Enter a number from 0 to 5.", field="score", code="bad_input")
    if data["verification"] not in VERIFICATION:
        raise RuleViolation("Use verified, unverified or doubtful.", field="verification", code="bad_input")
    with transaction.atomic():
        PortfolioReview.objects.create(item=item, reviewer=actor, score=score)
        item.verification = data["verification"]
        item.save(update_fields=["verification", "updated_at"])
        audit(actor, f"marked a portfolio item {item.verification} ({score}/5)", f"freelancer {item.freelancer_id}")
    return item


def set_freelancer_tier(f, tier, reason_raw, actor):
    """Move a freelancer to a tier. Suspending/blacklisting needs a reason; only the owner can lift a blacklisting.
    The login status follows: suspended/blacklisted people cannot work, everyone else is active."""
    if tier not in TIERS:
        raise RuleViolation(f"Use one of: {', '.join(TIERS)}.", field="tier", code="bad_tier")
    reason = (reason_raw or "").strip()
    if tier in BLOCKING_TIERS and len(reason) < 3:
        raise RuleViolation("Give a reason for suspending or blacklisting.", field="reason", code="reason_required")
    if f.tier == "blacklisted" and tier != "blacklisted" and actor.role != "owner":
        raise RuleViolation("Only the owner can reinstate a blacklisted freelancer.", status=403, code="owner_only")
    old = f.tier
    with transaction.atomic():
        f.tier = tier
        f.save(update_fields=["tier", "updated_at"])
        f.user.status = tier if tier in BLOCKING_TIERS else "active"
        f.user.save(update_fields=["status"])
        notify(f.user, f"Your freelancer status is now {tier}.")
        audit(actor, f"changed {full_name(f.user)} from {old} to {tier}" + (f": {reason}" if reason else ""), f"freelancer {f.id}")
    return f


# ---------------------------------------------------------------- shared by employees and freelancers

SKILL_LEVELS = range(1, 6)


def set_skills(user, raw, actor):
    """Replace a person's skills with [{name, level 1-5, verified}]. Names match existing skills case-insensitively."""
    if not isinstance(raw, list):
        raise RuleViolation("Send a list of skills.", field="skills", code="bad_input")
    wanted: dict[str, tuple] = {}
    for row in raw:
        name = str((row or {}).get("name") or "").strip()
        if not name or len(name) > 100:
            raise RuleViolation("Each skill needs a name (under 100 characters).", field="skills", code="bad_input")
        try:
            raw_level = row.get("level")
            level = 1 if raw_level in (None, "") else int(raw_level)
        except (TypeError, ValueError):
            level = 0
        if level not in SKILL_LEVELS:
            raise RuleViolation(f"{name}: use a level from 1 to 5.", field="skills", code="bad_input")
        if name.lower() in wanted:
            raise RuleViolation(f"{name} is listed twice.", field="skills", code="duplicate")
        wanted[name.lower()] = (name, level, bool(row.get("verified")))
    with transaction.atomic():
        keep = []
        for name, level, verified in wanted.values():
            skill = Skill.objects.filter(name__iexact=name).first() or Skill.objects.create(name=name)
            UserSkill.objects.update_or_create(user=user, skill=skill, defaults={"level": level, "verified": verified})
            keep.append(skill.id)
        UserSkill.objects.filter(user=user).exclude(skill_id__in=keep).delete()
        audit(actor, f"updated skills of {full_name(user)}: {', '.join(n for n, _, _ in wanted.values()) or 'none'}", f"user {user.id}")


def _profile_edit(profile, data, actor, what: str):
    """day_rate, notes and skills: the fields a manager may change on an employee or freelancer profile."""
    fields = {}
    if "day_rate" in data:
        fields["day_rate"] = to_money(data["day_rate"], "day_rate")
    if "notes" in data:
        fields["notes"] = text(data, "notes", max_len=4000)
    if "skills" in data:
        set_skills(profile.user, data["skills"], actor)  # validated before anything else changes
    changed = [f for f, v in fields.items() if getattr(profile, f) != v]
    if changed:
        with transaction.atomic():
            for f in changed:
                setattr(profile, f, fields[f])
            profile.save(update_fields=[*changed, "updated_at"])
            audit(actor, f"edited {what} {full_name(profile.user)} ({', '.join(changed)})", f"{what} {profile.id}")
    return profile


def deactivate_person(user, reason_raw, actor):
    """Stop someone working (and signing in). Refused while they still have upcoming jobs: move or cancel those first."""
    reason = text({"reason": reason_raw}, "reason", max_len=500)
    if len(reason) < 3:
        raise RuleViolation("Give a reason for deactivating.", field="reason", code="reason_required")
    if user.status == "inactive":
        raise RuleViolation("This person is already inactive.", code="already_inactive")
    work = list(upcoming_work(user).select_related("project_role__project").order_by("from_time")[:5])
    if work:
        jobs = "; ".join(f"{a.project_role.project.title} ({a.project_role.role_type}, {when(a.from_time)})" for a in work)
        raise RuleViolation(f"{full_name(user)} still has upcoming jobs: {jobs}. Replace or cancel them first.", code="has_work")
    with transaction.atomic():
        user.status = "inactive"
        user.save(update_fields=["status"])
        if user.role == "freelancer":
            Invitation.objects.filter(freelancer__user=user, status="pending").update(status="expired", updated_at=timezone.now())
        audit(actor, f"deactivated {full_name(user)}: {reason}", f"user {user.id}")
    return user


def reactivate_person(user, actor):
    if user.status != "inactive":
        if user.status in BLOCKING_TIERS:
            raise RuleViolation(f"This freelancer is {user.status}. Change their tier instead"
                                + (" (only the owner can lift a blacklisting)." if user.status == "blacklisted" else "."), code="blocked_tier")
        raise RuleViolation("This person is already active.", code="already_active")
    with transaction.atomic():
        user.status = "active"
        user.save(update_fields=["status"])
        notify(user, "Your account has been reactivated.")
        audit(actor, f"reactivated {full_name(user)}", f"user {user.id}")
    return user


# ---------------------------------------------------------------- employees

def update_employee(p: EmployeeProfile, data, actor):
    return _profile_edit(p, data, actor, "employee")


def _licence_fields(data, current=None):
    out = {}
    if "name" in data or current is None:
        out["name"] = text(data, "name", max_len=255, required=True)
    if "expiry_date" in data or current is None:
        need(data, "expiry_date")
        out["expiry_date"] = to_date(data["expiry_date"], "expiry_date")
    return out


def add_licence(user, data, actor) -> Certification:
    """Record a licence or certificate (drone licence and so on) with its expiry date."""
    if user.role not in ("employee", "freelancer"):
        raise RuleViolation("Licences are kept for employees and freelancers.", code="bad_person")
    fields = _licence_fields(data)
    if fields["expiry_date"] < timezone.localdate():
        raise RuleViolation("This licence has already expired.", field="expiry_date", code="expired")
    if Certification.objects.filter(user=user, name__iexact=fields["name"]).exists():
        raise RuleViolation("This person already has this licence. Renew it instead.", field="name", code="duplicate")
    with transaction.atomic():
        c = Certification.objects.create(user=user, **fields)
        audit(actor, f"added licence {c.name} for {full_name(user)} (expires {c.expiry_date})", f"user {user.id}")
    return c


def _drone_jobs_uncovered(user, exclude_cert=None, expiry=None):
    """Upcoming drone jobs that no remaining licence would cover (with `exclude_cert` removed, or its expiry changed)."""
    jobs = [a for a in upcoming_work(user).select_related("project_role__project") if needs_drone_licence(a.project_role.role_type)]
    if not jobs:
        return []
    expiries = {c.pk: c.expiry_date for c in Certification.objects.filter(user=user, name__icontains="drone")}
    if exclude_cert is not None:
        if expiry is None:
            expiries.pop(exclude_cert.pk, None)  # removed
        else:
            expiries[exclude_cert.pk] = expiry  # renewed to a new date
    return [a for a in jobs if not any(e and e >= timezone.localtime(a.to_time).date() for e in expiries.values())]


def update_licence(c: Certification, data, actor) -> Certification:
    """Rename or renew a licence. A renewal must move the expiry later, and must still cover any drone jobs booked."""
    fields = _licence_fields(data, c)
    new_expiry = fields.get("expiry_date", c.expiry_date)
    if "expiry_date" in fields and c.expiry_date and new_expiry < c.expiry_date:
        if "drone" in c.name.lower() and _drone_jobs_uncovered(c.user, c, new_expiry):
            raise RuleViolation("Booked drone jobs need this licence to stay valid until they end.", field="expiry_date", code="needed")
    if new_expiry and new_expiry < timezone.localdate():
        raise RuleViolation("The new expiry date has already passed.", field="expiry_date", code="expired")
    name = fields.get("name", c.name)
    if Certification.objects.filter(user=c.user, name__iexact=name).exclude(pk=c.pk).exists():
        raise RuleViolation("This person already has a licence with this name.", field="name", code="duplicate")
    with transaction.atomic():
        old = c.expiry_date
        c.name, c.expiry_date = name, new_expiry
        c.save()
        audit(actor, f"{'renewed' if new_expiry != old else 'edited'} licence {c.name} for {full_name(c.user)} (expires {c.expiry_date})", f"user {c.user_id}")
    return c


def remove_licence(c: Certification, actor):
    if "drone" in c.name.lower() and _drone_jobs_uncovered(c.user, c):
        raise RuleViolation(f"{full_name(c.user)} is booked on drone work that needs this licence. Replace them on those jobs first.",
                            code="needed")
    with transaction.atomic():
        audit(actor, f"removed licence {c.name} from {full_name(c.user)}", f"user {c.user_id}")
        c.delete()


# ---------------------------------------------------------------- leave recorded by the manager

LEAVE_OPEN = ("pending", "approved")  # leave that still counts


def leave_clashes(employee: EmployeeProfile, from_date, to_date):
    """The employee's active jobs on any day of [from_date, to_date]."""
    start = timezone.make_aware(datetime.combine(from_date, time.min))
    end = timezone.make_aware(datetime.combine(to_date + timedelta(days=1), time.min))
    return list(Assignment.objects.filter(ACTIVE, user=employee.user, from_time__lt=end, to_time__gt=start)
                .select_related("project_role__project").order_by("from_time"))


def clash_rows(jobs):
    return [{"project": a.project_role.project.title, "role": a.project_role.role_type, "from_time": a.from_time, "to_time": a.to_time} for a in jobs]


def _leave_dates(data, lv=None):
    from_date = to_date(data["from_date"], "from_date") if data.get("from_date") else (lv.from_date if lv else None)
    to_date_ = to_date(data["to_date"], "to_date") if data.get("to_date") else (lv.to_date if lv else None)
    if from_date is None or to_date_ is None:
        need(data, "from_date", "to_date")
    if to_date_ < from_date:
        raise RuleViolation("The leave must end on or after its first day.", field="to_date", code="bad_input")
    if (to_date_ - from_date).days > 90:
        raise RuleViolation("Record leave longer than 90 days in separate parts.", field="to_date", code="bad_input")
    return from_date, to_date_


def _ensure_no_leave_overlap(employee, from_date, to_date_, exclude=None):
    overlap = (LeaveRequest.objects.filter(employee=employee, status__in=LEAVE_OPEN, from_date__lte=to_date_, to_date__gte=from_date)
               .exclude(pk=exclude).first())
    if overlap:
        raise RuleViolation(f"This overlaps {overlap.status} leave from {overlap.from_date:%d %b} to {overlap.to_date:%d %b}.",
                            field="from_date", code="overlap")


def record_leave(employee: EmployeeProfile, data, actor):
    """The manager records (already approved) leave. Clashing jobs are returned as a warning, not refused."""
    if employee.user.status != "active":
        raise RuleViolation("This employee is not active.", code="inactive")
    from_date, to_date_ = _leave_dates(data)
    _ensure_no_leave_overlap(employee, from_date, to_date_)
    with transaction.atomic():
        lv = LeaveRequest.objects.create(employee=employee, from_date=from_date, to_date=to_date_, status="approved",
                                         reason=text(data, "reason", max_len=500))
        notify(employee.user, f"Leave from {from_date:%d %b} to {to_date_:%d %b} has been recorded for you.")
        audit(actor, f"recorded leave for {full_name(employee.user)} {from_date} to {to_date_}", f"leave request {lv.id}")
    return lv, leave_clashes(employee, from_date, to_date_)


def _ensure_changeable_leave(lv):
    if lv.status != "approved":
        raise RuleViolation(f"Only approved leave can be changed here (this is {lv.status}).", code="bad_state")
    if lv.to_date < timezone.localdate():
        raise RuleViolation("This leave is over and can no longer be changed.", code="past")


def update_leave(lv, data, actor):
    _ensure_changeable_leave(lv)
    from_date, to_date_ = _leave_dates(data, lv)
    _ensure_no_leave_overlap(lv.employee, from_date, to_date_, exclude=lv.pk)
    with transaction.atomic():
        lv.from_date, lv.to_date = from_date, to_date_
        if "reason" in data:
            lv.reason = text(data, "reason", max_len=500)
        lv.save()
        notify(lv.employee.user, f"Your leave has been changed to {from_date:%d %b} - {to_date_:%d %b}.")
        audit(actor, f"changed leave of {full_name(lv.employee.user)} to {from_date} - {to_date_}", f"leave request {lv.id}")
    return lv, leave_clashes(lv.employee, from_date, to_date_)


def cancel_leave(lv, reason_raw, actor):
    reason = text({"reason": reason_raw}, "reason", max_len=500)
    if len(reason) < 3:
        raise RuleViolation("Give a reason for cancelling this leave.", field="reason", code="reason_required")
    _ensure_changeable_leave(lv)
    with transaction.atomic():
        lv.status = "cancelled"
        lv.save(update_fields=["status", "updated_at"])
        notify(lv.employee.user, f"Your leave from {lv.from_date:%d %b} to {lv.to_date:%d %b} was cancelled: {reason}")
        audit(actor, f"cancelled leave of {full_name(lv.employee.user)}: {reason}", f"leave request {lv.id}")
    return lv


# ---------------------------------------------------------------- freelancers

def update_freelancer(f: FreelancerProfile, data, actor):
    return _profile_edit(f, data, actor, "freelancer")


def _link(data, field="link", required=True) -> str:
    value = text(data, field, max_len=2000, required=required)
    if value and not value.lower().startswith(("http://", "https://")):
        raise RuleViolation("Use a full web link starting with https://", field=field, code="bad_input")
    return value


def add_portfolio_item(f: FreelancerProfile, data, actor) -> PortfolioItem:
    with transaction.atomic():
        item = PortfolioItem.objects.create(freelancer=f, link=_link(data), role_on_item=text(data, "role_on_item", max_len=255),
                                            tags=text(data, "tags", max_len=1000), verification="unverified")
        audit(actor, f"added a portfolio item for {full_name(f.user)}", f"freelancer {f.id}")
    return item


def update_portfolio_item(item: PortfolioItem, data, actor) -> PortfolioItem:
    """Edit the link, role or tags. A new link has not been checked, so it goes back to unverified."""
    with transaction.atomic():
        if "link" in data:
            link = _link(data)
            if link != item.link:
                item.link, item.verification = link, "unverified"
        if "role_on_item" in data:
            item.role_on_item = text(data, "role_on_item", max_len=255)
        if "tags" in data:
            item.tags = text(data, "tags", max_len=1000)
        item.save()
        audit(actor, f"edited a portfolio item of {full_name(item.freelancer.user)}", f"freelancer {item.freelancer_id}")
    return item


def remove_portfolio_item(item: PortfolioItem, actor):
    """Refused when an application cites it: the application must keep the work it was judged on."""
    if item.applicationportfolio_set.exists():
        raise RuleViolation("This item is cited in a job application, so it is kept on record.", code="cited")
    with transaction.atomic():
        audit(actor, f"removed a portfolio item of {full_name(item.freelancer.user)}", f"freelancer {item.freelancer_id}")
        item.delete()
