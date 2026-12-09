"""Job board: posting freelancer roles, deciding applications (confirming one books the freelancer) and invitations."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.assignments.models import Assignment
from apps.freelancers.models import FreelancerProfile, Invitation, OpenRole

from ..common import audit, full_clean_or_violation, full_name, notify, notify_many, role_window, text, to_dt, to_money
from ..exceptions import RuleViolation
from .rules import VETTED_TIERS, ensure_not_archived, is_freelancer_role_type

OPEN_STATES = ("submitted", "shortlisted", "offered")  # applications still waiting for a decision
ACTIONS = ("shortlist", "reject", "offer", "confirm")
INVITE_HOURS = 24


def can_post(role) -> bool:
    """A role may go on the job board: a large project and a photo/video kind of role."""
    return role.project.is_large and is_freelancer_role_type(role.role_type)


def post_open_role(role, data, actor) -> OpenRole:
    errors = {}
    if not role.project.is_large:
        errors["project_role"] = "Freelancers can only work on large projects."
    elif not is_freelancer_role_type(role.role_type):
        errors["project_role"] = "Freelancers can only fill photography or videography roles."
    elif OpenRole.objects.filter(project_role=role).exists():
        errors["project_role"] = "This role is already on the job board."
    if errors:
        raise RuleViolation(errors=errors, code="cannot_post")
    details = _details({k: v for k, v in data.items() if k in ("rate_min", "rate_max", "deadline", "requirements")}, role)
    with transaction.atomic():
        o = OpenRole.objects.create(project_role=role, status="open", **details)
        audit(actor, f"posted {role.role_type} on the job board", f"project {role.project_id}")
    return o


FINAL_ROLE_STATES = ("filled", "cancelled")  # a posting that can no longer change


def _ensure_editable(o: OpenRole):
    if o.status in FINAL_ROLE_STATES:
        raise RuleViolation(f"This role has already been {o.status}.", code=o.status)


def _role_name(o: OpenRole) -> str:
    return f"{o.project_role.role_type} on {o.project_role.project.title}"


def _end_recruiting(o: OpenRole, message: str) -> int:
    """Turn down every application still waiting, expire pending invitations, and tell those people. Returns how many were told."""
    waiting = list(o.applications.filter(status__in=OPEN_STATES).select_related("freelancer__user"))
    o.applications.filter(pk__in=[a.pk for a in waiting]).update(status="rejected", updated_at=timezone.now())
    invited = list(o.invitations.filter(status="pending").select_related("freelancer__user"))
    o.invitations.filter(pk__in=[i.pk for i in invited]).update(status="expired", updated_at=timezone.now())
    return notify_many([a.freelancer.user for a in waiting] + [i.freelancer.user for i in invited], message)


def set_open_role_status(o: OpenRole, status, actor=None) -> OpenRole:
    """Close a posting (waiting applicants and invitees are turned down and told) or reopen it for new applications."""
    if status not in ("open", "closed"):
        raise RuleViolation("Use open or closed.", field="status", code="bad_status")
    _ensure_editable(o)
    if status == o.status:
        return o
    if status == "open":
        ensure_not_archived(o.project_role.project)
        if o.deadline and o.deadline <= timezone.now():
            raise RuleViolation("The deadline has passed. Set a new deadline before reopening.", field="deadline", code="deadline_passed")
    with transaction.atomic():
        o.status = status
        o.save(update_fields=["status", "updated_at"])
        told = _end_recruiting(o, f"The {_role_name(o)} role has closed, so your application was not taken further.") if status == "closed" else 0
        if actor:
            audit(actor, f"{'closed' if status == 'closed' else 'reopened'} {o.project_role.role_type} on the job board ({told} told)",
                  f"project {o.project_role.project_id}")
    return o


def _details(data, role, o: OpenRole | None = None) -> dict:
    """Rate range, deadline and requirements present in `data`, checked: min <= max, and the deadline is in the future
    and before the work starts."""
    fields = {}
    if "rate_min" in data:
        fields["rate_min"] = to_money(data["rate_min"], "rate_min")
    if "rate_max" in data:
        fields["rate_max"] = to_money(data["rate_max"], "rate_max")
    lo, hi = fields.get("rate_min", o.rate_min if o else None), fields.get("rate_max", o.rate_max if o else None)
    if lo is not None and hi is not None and lo > hi:
        raise RuleViolation("The maximum rate must be at least the minimum.", field="rate_max", code="bad_input")
    if "deadline" in data:
        deadline = to_dt(data["deadline"], "deadline") if data["deadline"] else None
        if deadline and deadline <= timezone.now():
            raise RuleViolation("The deadline must be in the future.", field="deadline", code="bad_input")
        start, _ = role_window(role.project, role)
        if deadline and deadline > start:
            raise RuleViolation("Applications must close before the work starts.", field="deadline", code="bad_input")
        fields["deadline"] = deadline
    if "requirements" in data:
        fields["requirements"] = text(data, "requirements", max_len=4000)
    return fields


def update_open_role(o: OpenRole, data, actor) -> OpenRole:
    """Edit the rate range, deadline and requirements of a posting (and/or open/close it). Waiting applicants are told of changes."""
    _ensure_editable(o)
    fields = _details(data, o.project_role, o)
    changed = [f for f, v in fields.items() if getattr(o, f) != v]
    with transaction.atomic():
        if changed:
            for f in changed:
                setattr(o, f, fields[f])
            o.save()
            audit(actor, f"edited {o.project_role.role_type} on the job board ({', '.join(changed)})", f"project {o.project_role.project_id}")
            waiting = o.applications.filter(status__in=OPEN_STATES).select_related("freelancer__user")
            notify_many([a.freelancer.user for a in waiting], f"The {_role_name(o)} posting was updated. Check the rate and deadline.")
        if "status" in data:
            set_open_role_status(o, data["status"], actor)
    return o


def cancel_open_role(o: OpenRole, reason_raw, actor) -> OpenRole:
    """Take a posting down for good (with a reason that waiting applicants and invitees see)."""
    reason = text({"reason": reason_raw}, "reason", max_len=500)
    if len(reason) < 3:
        raise RuleViolation("Give a reason for cancelling this role.", field="reason", code="reason_required")
    _ensure_editable(o)
    with transaction.atomic():
        o.status = "cancelled"
        o.save(update_fields=["status", "updated_at"])
        told = _end_recruiting(o, f"The {_role_name(o)} role was cancelled: {reason}")
        audit(actor, f"cancelled {o.project_role.role_type} on the job board ({told} told): {reason}", f"project {o.project_role.project_id}")
    return o


def _ensure_decidable(a):
    if a.open_role.status != "open":
        raise RuleViolation("This role is no longer open.", code="role_closed")
    if a.status in ("accepted", "rejected"):
        raise RuleViolation(f"This application was already {a.status}.", code="already_decided")


def confirm_applicant(a) -> Assignment:
    """The freelancer accepted: book them on the role (Assignment.clean checks the booking rules),
    fill the posting, turn the other applicants down and expire pending invitations. Call inside a transaction."""
    o, u = a.open_role, a.freelancer.user
    project = o.project_role.project
    start, end = role_window(project, o.project_role)
    asg = Assignment(project_role=o.project_role, user=u, application=a, status="confirmed", from_time=start, to_time=end)
    full_clean_or_violation(asg)
    asg.save()
    a.status = "accepted"
    o.status = "filled"
    o.save(update_fields=["status", "updated_at"])
    for other in o.applications.exclude(pk=a.pk).exclude(status__in=("accepted", "rejected")):
        other.status = "rejected"
        other.save(update_fields=["status", "updated_at"])
        notify(other.freelancer.user, f"The {o.project_role.role_type} role on {project.title} has been filled.")
    o.invitations.filter(status="pending").update(status="expired")
    notify(u, f"You are confirmed as {o.project_role.role_type} on {project.title}.")
    return asg


def decide_application(a, action, reason_raw, actor):
    """shortlist, reject (with a reason the applicant sees), offer, or confirm (books them)."""
    if action not in ACTIONS:
        raise RuleViolation("Use shortlist, reject, offer or confirm.", field="action", code="bad_action")
    _ensure_decidable(a)
    o, u = a.open_role, a.freelancer.user
    project = o.project_role.project
    reason = (reason_raw or "").strip()
    if action == "reject" and len(reason) < 3:
        raise RuleViolation("Give the applicant a short reason.", field="reason", code="reason_required")
    with transaction.atomic():
        if action == "shortlist":
            a.status = "shortlisted"
        elif action == "reject":
            a.status = "rejected"
            notify(u, f"Your application for {o.project_role.role_type} on a project was not successful: {reason}")
        elif action == "offer":
            a.status = "offered"
            notify(u, f"You have been offered {o.project_role.role_type} on {project.title}. Please reply to accept.")
        else:
            confirm_applicant(a)
        a.save(update_fields=["status", "updated_at"])
        audit(actor, f"{action} for {full_name(u)}", f"project {project.id}")
    return a


def withdraw_offer(a, reason_raw, actor):
    """Take back an offer that was not accepted yet. The application goes back to the shortlist and the freelancer is told."""
    reason = text({"reason": reason_raw}, "reason", max_len=500)
    if len(reason) < 3:
        raise RuleViolation("Give the freelancer a short reason.", field="reason", code="reason_required")
    if a.status != "offered":
        raise RuleViolation("Only an open offer can be withdrawn.", code="not_offered")
    with transaction.atomic():
        a.status = "shortlisted"
        a.save(update_fields=["status", "updated_at"])
        notify(a.freelancer.user, f"The offer for {_role_name(a.open_role)} has been withdrawn: {reason}")
        audit(actor, f"withdrew the offer to {full_name(a.freelancer.user)}: {reason}", f"project {a.open_role.project_role.project_id}")
    return a


def cancel_invitation(inv: Invitation, actor) -> Invitation:
    if inv.status != "pending":
        raise RuleViolation(f"This invitation is already {inv.status}.", code="bad_state")
    with transaction.atomic():
        inv.status = "cancelled"
        inv.save(update_fields=["status", "updated_at"])
        notify(inv.freelancer.user, f"Your invitation to apply for {_role_name(inv.open_role)} has been withdrawn.")
        audit(actor, f"cancelled the invitation to {full_name(inv.freelancer.user)}", f"project {inv.open_role.project_role.project_id}")
    return inv


def invite_freelancers(o: OpenRole, ids, actor) -> int:
    """Invite vetted freelancers to apply (24 hours). Returns how many new invitations were made."""
    if o.status != "open":
        raise RuleViolation("This role is no longer open.", code="role_closed")
    if not ids:
        raise RuleViolation("Choose at least one freelancer.", field="freelancers", code="required")
    made = 0
    with transaction.atomic():
        for f in FreelancerProfile.objects.filter(pk__in=ids, tier__in=VETTED_TIERS).select_related("user"):
            _, created = Invitation.objects.get_or_create(
                open_role=o, freelancer=f, defaults={"expires_at": timezone.now() + timedelta(hours=INVITE_HOURS), "status": "pending"})
            if created:
                made += 1
                notify(f.user, f"You are invited to apply for {o.project_role.role_type} on {o.project_role.project.title}. This invitation lasts 24 hours.")
        audit(actor, f"invited {made} freelancer(s)", f"project {o.project_role.project_id}")
    return made
