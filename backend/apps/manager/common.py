"""Small helpers shared by the Manager services and views: names, audit/notify, parsing request values, time windows.

Nothing here knows about HTTP. Bad input raises RuleViolation (rendered as a 400 with the same body as before).
Business rules live in services/rules.py, not here.
"""
from datetime import datetime, time
from decimal import Decimal, InvalidOperation

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Avg
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime, parse_time

from apps.reports.models import AuditLog
from core.notify import notify as shared_notify

from .exceptions import RuleViolation

# What each kind of role needs, and what each skill is called in the Skill table
SKILL_FOR = {"photo": "Photography", "video": "Videography", "edit": "Video Editing", "voice": "Voice-over",
             "present": "Presenting", "drone": "Drone Operation", "colour": "Colour Grading", "color": "Colour Grading",
             "sound": "Audio Mixing", "mix": "Audio Mixing"}


def full_name(user) -> str:
    return user.get_full_name() or user.username


def audit(user, action: str, entity: str):
    AuditLog.objects.create(user=user, action=action, entity=entity)


def notify(user, message: str, **extra):
    """Tell one person. Goes through the shared core.notify helper; extra = title=, kind=, link=, email=."""
    shared_notify(user, message, **extra)


def notify_many(users, message: str, **extra) -> int:
    """Send one message to several people (each person once). Returns how many were told."""
    unique = {u.pk: u for u in users}
    return len(shared_notify(list(unique.values()), message, **extra))


def find(model_or_qs, pk, **filters):
    """Fetch one row or raise a 404 RuleViolation: {"detail": "Project 5 was not found."} (the API's long-standing message)."""
    qs = model_or_qs.objects.all() if hasattr(model_or_qs, "objects") else model_or_qs
    try:
        return qs.get(pk=pk, **filters)
    except (qs.model.DoesNotExist, ValueError):
        raise RuleViolation(f"{qs.model.__name__} {pk} was not found.", status=404, code="not_found")


def when(dt) -> str:
    """'Thu 10 Dec, 09:00' in local time, for notification messages."""
    return timezone.localtime(dt).strftime("%a %d %b, %H:%M")


# ---- reading request values (bad input -> RuleViolation on that field)

def to_dt(raw, field: str):
    """Read '2026-12-01' or '2026-12-01T09:00' into an aware datetime."""
    value = parse_datetime(str(raw)) if raw else None
    if value is None and raw:
        day = parse_date(str(raw))
        value = datetime.combine(day, time(9)) if day else None
    if value is None:
        raise RuleViolation("Use a date and time such as 2026-12-01T09:00.", field=field, code="bad_input")
    return timezone.make_aware(value) if timezone.is_naive(value) else value


def to_date(raw, field: str):
    """Read '2026-12-01' into a date; empty means None."""
    if raw in (None, ""):
        return None
    value = parse_date(str(raw))
    if value is None:
        raise RuleViolation("Use a date such as 2026-12-01.", field=field, code="bad_input")
    return value


def to_time(raw, field: str):
    """Read '09:30' into a time; empty means None."""
    if raw in (None, ""):
        return None
    try:
        value = parse_time(str(raw))
    except ValueError:
        value = None
    if value is None:
        raise RuleViolation("Use a time such as 09:30.", field=field, code="bad_input")
    return value


def to_money(raw, field: str):
    """Read an amount of money; empty means None. Negative amounts are refused."""
    if raw in (None, ""):
        return None
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, ValueError):
        raise RuleViolation("Enter an amount such as 25000.", field=field, code="bad_input")
    if not value.is_finite() or value < 0:
        raise RuleViolation("The amount cannot be negative.", field=field, code="bad_input")
    if value >= Decimal("1e10"):
        raise RuleViolation("This amount is too large.", field=field, code="bad_input")
    return value.quantize(Decimal("0.01"))


def need(data, *names):
    """Every name must be present and not empty."""
    missing = {n: "This field is required." for n in names if data.get(n) in (None, "")}
    if missing:
        raise RuleViolation(errors=missing, code="required")


def text(data, field: str, max_len: int | None = None, required: bool = False, coerce: bool = False) -> str:
    """A stripped string from the request; optionally required and length-limited. coerce=True also accepts numbers."""
    raw = data.get(field) or ""
    value = (str(raw) if coerce else raw).strip()
    if required and not value:
        raise RuleViolation("This field is required.", field=field, code="required")
    if max_len and len(value) > max_len:
        raise RuleViolation(f"Keep this under {max_len} characters.", field=field, code="bad_input")
    return value


def full_clean_or_violation(instance):
    """Run a model's own clean() rules (via full_clean) and report them as a RuleViolation."""
    try:
        instance.full_clean()
    except DjangoValidationError as exc:
        raise RuleViolation(errors=exc.message_dict if hasattr(exc, "error_dict") else {"detail": exc.messages}, code="model_rule")


# ---- time windows and skills

def role_window(project, role=None):
    """The working window for a project role.

    A role with its own date works that day; otherwise it covers the project's dates.
    The day starts at the role's start time (default 09:00) and ends at its end time (default 17:00).
    """
    if role is not None and role.date:
        start_day = end_day = role.date
    else:
        start_day = project.start_date or timezone.localdate()
        end_day = project.end_date if project.end_date and project.end_date >= start_day else start_day
    start_at = (role.start_time if role is not None and role.start_time else None) or time(9)
    end_at = (role.end_time if role is not None and role.end_time else None) or time(17)
    make = lambda d, t: timezone.make_aware(datetime.combine(d, t))  # noqa: E731
    return make(start_day, start_at), make(end_day, end_at)


def skill_needed(role_type: str):
    rt = role_type.lower()
    return next((skill for word, skill in SKILL_FOR.items() if word in rt), None)


# ---- bulk lookups: one query for a whole list of people instead of one per person

def skills_by_user(user_ids) -> dict[int, list[dict]]:
    from apps.accounts.models import UserSkill
    out: dict[int, list[dict]] = {}
    for s in UserSkill.objects.filter(user_id__in=list(user_ids)).select_related("skill").order_by("id"):
        out.setdefault(s.user_id, []).append({"name": s.skill.name, "level": s.level, "verified": s.verified})
    return out


def ratings_by_user(user_ids, rater_type: str = "manager") -> dict[int, float]:
    """Average overall rating per user (rounded to 2 places), for one kind of rater."""
    from apps.ratings.models import Rating
    rows = (Rating.objects.filter(assignment__user_id__in=list(user_ids), rater_type=rater_type)
            .values("assignment__user_id").annotate(a=Avg("overall")))
    return {r["assignment__user_id"]: round(float(r["a"]), 2) for r in rows if r["a"] is not None}
