"""Data for the freelancer dashboard (GET /api/freelancer/dashboard/).

Client details are never included for invitations or open roles: a freelancer only
sees the project and client once they are assigned. Money is returned as a float in LKR.
"""
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Avg, Count, DecimalField, Q, Sum, Value
from django.db.models.functions import Coalesce, TruncMonth
from django.utils import timezone

from apps.assignments.models import FREELANCER_OK, Assignment
from apps.finance.models import FreelancerInvoice, Payout
from apps.projects.models import CallSheet
from apps.ratings.models import Rating, RatingScore
from apps.scheduling.models import Availability

from .models import FreelancerProfile, Invitation, OpenRole

ZERO = Value(Decimal("0"), output_field=DecimalField(max_digits=14, decimal_places=2))
WORKING_TIERS = (FreelancerProfile.Tier.PROBATION, FreelancerProfile.Tier.APPROVED, FreelancerProfile.Tier.PREFERRED)
INACTIVE_ASSIGNMENT = ("cancelled", "declined")
RECENT_ASSIGNMENT_DAYS = 30
MONTHS_OF_EARNINGS = 6


def money(value) -> float:
    return float(value or 0)


def _sum(qs, field="amount"):
    return qs.aggregate(total=Coalesce(Sum(field), ZERO))["total"]


def _role_rate(open_role):
    return money(open_role.rate_max or open_role.project_role.rate or open_role.rate_min)


def _anonymous_role(open_role):
    """An open role as a freelancer may see it before being hired: no client, no project title."""
    role, project = open_role.project_role, open_role.project_role.project
    return {
        "open_role_id": open_role.id,
        "role_title": role.role_type,
        "project_type": project.template.name if project.template else None,
        "shoot_date": project.start_date.isoformat() if project.start_date else None,
        "end_date": project.end_date.isoformat() if project.end_date else None,
        "rate": _role_rate(open_role),
        "rate_min": money(open_role.rate_min) if open_role.rate_min is not None else None,
        "rate_max": money(open_role.rate_max) if open_role.rate_max is not None else None,
    }


def profile_data(user, profile):
    ratings = Rating.objects.filter(assignment__user=user).aggregate(avg=Avg("overall"), n=Count("id"))
    return {
        "id": profile.id,
        "name": user.get_full_name() or user.username,
        "tier": profile.tier,
        "day_rate": money(profile.day_rate) if profile.day_rate is not None else None,
        "location": profile.location,
        "rating": round(float(ratings["avg"]), 2) if ratings["avg"] is not None else None,
        "rating_count": ratings["n"],
        "skills": [
            {"name": us.skill.name, "level": us.level, "verified": us.verified}
            for us in user.user_skills.select_related("skill").order_by("-verified", "skill__name")
        ],
    }


def invitations(profile, now):
    qs = (
        Invitation.objects.filter(freelancer=profile, status="pending", expires_at__gt=now)
        .select_related("open_role__project_role__project__template").order_by("expires_at")
    )
    return [{"id": inv.id, "expires_at": inv.expires_at.isoformat(), **_anonymous_role(inv.open_role)} for inv in qs]


def eligible_open_roles(profile, today):
    """Open photo/video roles on large projects that haven't started, which this freelancer hasn't applied for yet."""
    if profile.tier not in WORKING_TIERS:
        return []
    role_match = Q()
    for keyword in FREELANCER_OK:
        role_match |= Q(project_role__role_type__icontains=keyword)
    qs = (
        OpenRole.objects.filter(role_match, status="open", project_role__project__is_large=True)
        .filter(Q(project_role__project__start_date__isnull=True) | Q(project_role__project__start_date__gte=today))
        .exclude(applications__freelancer=profile)
        .exclude(project_role__assignments__user=profile.user)
        .select_related("project_role__project__template")
        .order_by("project_role__project__start_date", "id")
    )
    return [_anonymous_role(r) for r in qs]


def _display_status(assignment, projects_with_call_sheet):
    if assignment.status == "completed":
        return "completed"
    if assignment.project_role.project_id in projects_with_call_sheet:
        return "confirmed"
    return "awaiting_call_sheet"


def assignments(user, now):
    since = now - timedelta(days=RECENT_ASSIGNMENT_DAYS)
    qs = list(
        Assignment.objects.filter(user=user, to_time__gte=since).exclude(status__in=INACTIVE_ASSIGNMENT)
        .select_related("project_role__project").order_by("from_time")
    )
    with_sheet = set(
        CallSheet.objects.filter(project_id__in={a.project_role.project_id for a in qs}).values_list("project_id", flat=True)
    )
    return [{
        "id": a.id,
        "project_id": a.project_role.project_id,
        "project_title": a.project_role.project.title,
        "role_title": a.project_role.role_type,
        "from_time": timezone.localtime(a.from_time).isoformat(),
        "to_time": timezone.localtime(a.to_time).isoformat(),
        "status": a.status,
        "display_status": _display_status(a, with_sheet),
        "rate": money(a.project_role.rate) if a.project_role.rate is not None else None,
    } for a in qs]


def _month_start(d: date, back: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 - back, 12)
    return date(y, m + 1, 1)


def earnings(user, today):
    payouts = Payout.objects.filter(freelancer_invoice__assignment__user=user)
    months = [_month_start(today, i) for i in range(MONTHS_OF_EARNINGS - 1, -1, -1)]
    by_month = dict(
        payouts.filter(paid_on__gte=months[0]).annotate(m=TruncMonth("paid_on")).values_list("m").annotate(t=Sum("amount"))
    )
    pending = FreelancerInvoice.objects.filter(assignment__user=user, payout__isnull=True).exclude(status="rejected")
    return {
        "this_month": money(_sum(payouts.filter(paid_on__gte=months[-1]))),
        "pending_payout": money(_sum(pending)),
        "paid_this_year": money(_sum(payouts.filter(paid_on__year=today.year))),
        "monthly": [{"month": m.strftime("%b"), "year": m.year, "amount": money(by_month.get(m))} for m in months],
    }


def rating_breakdown(user):
    rows = (
        RatingScore.objects.filter(rating__assignment__user=user)
        .values("criterion").annotate(score=Avg("stars"), n=Count("id")).order_by("criterion")
    )
    return [{"criterion": r["criterion"], "label": r["criterion"].replace("_", " ").capitalize(),
             "score": round(float(r["score"]), 2), "count": r["n"]} for r in rows]


def week_availability(user, today):
    """The next 7 days. A day is booked if there is an assignment on it or the freelancer marked it as not free."""
    days = [today + timedelta(days=i) for i in range(7)]
    marked = dict(Availability.objects.filter(user=user, day__in=days).values_list("day", "is_free"))
    booked = set()
    for start, end in Assignment.objects.filter(
        user=user, from_time__date__lte=days[-1], to_time__date__gte=days[0]
    ).exclude(status__in=INACTIVE_ASSIGNMENT).values_list("from_time", "to_time"):
        s, e = timezone.localtime(start).date(), timezone.localtime(end).date()
        booked.update(d for d in days if s <= d <= e)
    out = []
    for d in days:
        status = "booked" if d in booked else ("available" if marked.get(d, True) else "unavailable")
        out.append({"date": d.isoformat(), "label": d.strftime("%a %d"), "status": status, "available": status == "available"})
    return out


def build(user):
    now = timezone.now()
    today = timezone.localdate()
    profile, _ = FreelancerProfile.objects.get_or_create(user=user)
    base = {"user": {"name": user.first_name or user.username, "role": user.role}, "date": today.isoformat()}

    if profile.tier not in WORKING_TIERS:
        # Applicants (and suspended or blacklisted freelancers) see only where their application stands.
        return {**base, "application_status": profile.tier, "profile": profile_data(user, profile)}

    return {
        **base,
        "application_status": profile.tier,
        "profile": profile_data(user, profile),
        "invitations": invitations(profile, now),
        "open_roles": eligible_open_roles(profile, today),
        "assignments": assignments(user, now),
        "earnings": earnings(user, today),
        "rating_breakdown": rating_breakdown(user),
        "availability": week_availability(user, today),
    }
