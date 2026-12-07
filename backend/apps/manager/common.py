"""Helpers shared by the Manager API modules."""
from datetime import datetime, time

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, ValidationError

from apps.notifications.models import Notification
from apps.reports.models import AuditLog
from core.permissions import IsOwnerOrManager

ACTIVE = ~Q(status__in=("cancelled", "declined"))

# What each kind of role needs, and what each skill is called in the Skill table
SKILL_FOR = {"photo": "Photography", "video": "Videography", "edit": "Video Editing", "voice": "Voice-over",
             "present": "Presenting", "drone": "Drone Operation", "colour": "Colour Grading", "color": "Colour Grading",
             "sound": "Audio Mixing", "mix": "Audio Mixing"}
FREELANCER_ROLES = ("photo", "video", "drone", "camera")


def manager_api(*methods):
    """A function view that only owners and managers can call."""
    def decorate(fn):
        return api_view(list(methods))(permission_classes([IsOwnerOrManager])(fn))
    return decorate


def full_name(user) -> str:
    return user.get_full_name() or user.username


def audit(user, action: str, entity: str):
    AuditLog.objects.create(user=user, action=action, entity=entity)


def notify(user, message: str):
    Notification.objects.create(user=user, channel="in_app", message=message)


def get_obj(model, pk, **filters):
    try:
        return model.objects.get(pk=pk, **filters)
    except (model.DoesNotExist, ValueError):
        raise NotFound(f"{model.__name__} {pk} was not found.")


def to_dt(raw, field: str):
    """Read '2026-12-01' or '2026-12-01T09:00' into an aware datetime."""
    value = parse_datetime(str(raw)) if raw else None
    if value is None and raw:
        day = parse_date(str(raw))
        value = datetime.combine(day, time(9)) if day else None
    if value is None:
        raise ValidationError({field: "Use a date and time such as 2026-12-01T09:00."})
    return timezone.make_aware(value) if timezone.is_naive(value) else value


def need(data, *names):
    missing = {n: "This field is required." for n in names if data.get(n) in (None, "")}
    if missing:
        raise ValidationError(missing)


def django_errors(exc: DjangoValidationError) -> ValidationError:
    return ValidationError(exc.message_dict if hasattr(exc, "error_dict") else {"detail": exc.messages})


def role_window(project):
    """The default working window for a project role: start day 09:00 to end day 17:00."""
    start_day = project.start_date or timezone.localdate()
    end_day = project.end_date if project.end_date and project.end_date >= start_day else start_day
    make = lambda d, h: timezone.make_aware(datetime.combine(d, time(h)))
    return make(start_day, 9), make(end_day, 17)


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
    from django.db.models import Avg
    from apps.ratings.models import Rating
    rows = (Rating.objects.filter(assignment__user_id__in=list(user_ids), rater_type=rater_type)
            .values("assignment__user_id").annotate(a=Avg("overall")))
    return {r["assignment__user_id"]: round(float(r["a"]), 2) for r in rows if r["a"] is not None}
