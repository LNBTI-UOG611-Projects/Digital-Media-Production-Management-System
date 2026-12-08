"""Calculations shared by the employee views (and usable by the Manager code)."""
from decimal import Decimal

from django.db.models import Avg, Count

from apps.ratings.models import PerformanceMetric, Rating, RatingScore

from .models import LeaveRequest


def leave_balance(employee, year):
    """Annual leave for one calendar year: allowance, days used (approved), days pending, days remaining."""
    annual = employee.leave_requests.filter(leave_type=LeaveRequest.Type.ANNUAL, from_date__year=year)
    used = sum(r.days for r in annual if r.status == "approved")
    pending = sum(r.days for r in annual if r.status == "pending")
    allowance = employee.annual_leave_days
    return {
        "year": year,
        "allowance": allowance,
        "used": used,
        "pending": pending,
        "remaining": max(allowance - used, 0),
    }


def _round(value, places=2):
    return None if value is None else round(Decimal(value), places)


# Weights for the composite score (out of 5). Change here if the team agrees on other weights.
RATING_WEIGHT = Decimal("0.7")     # average star rating from managers, clients and peers
OBJECTIVE_WEIGHT = Decimal("0.3")  # average objective_score from PERFORMANCE_METRIC


def rating_summary(user):
    """Ratings received on the user's assignments, plus the composite score."""
    ratings = Rating.objects.filter(assignment__user=user)
    overall = ratings.aggregate(avg=Avg("overall"), n=Count("id"))
    by_rater = {
        row["rater_type"]: {"average": _round(row["avg"]), "count": row["n"]}
        for row in ratings.values("rater_type").annotate(avg=Avg("overall"), n=Count("id")).order_by("rater_type")
    }
    criteria = {
        row["criterion"]: _round(row["avg"])
        for row in RatingScore.objects.filter(rating__in=ratings)
        .values("criterion").annotate(avg=Avg("stars")).order_by("criterion")
    }
    metrics = PerformanceMetric.objects.filter(assignment__user=user).aggregate(
        on_time_rate=Avg("on_time_rate"), revision_rate=Avg("revision_rate"), objective_score=Avg("objective_score")
    )

    avg_rating, avg_objective = overall["avg"], metrics["objective_score"]
    if avg_rating is not None and avg_objective is not None:
        composite = RATING_WEIGHT * avg_rating + OBJECTIVE_WEIGHT * avg_objective
    else:
        composite = avg_rating if avg_rating is not None else avg_objective

    recent = [
        {"rater_type": r.rater_type, "overall": r.overall, "comment": r.comment, "project_title": r.assignment.project_role.project.title, "created_at": r.created_at}
        for r in ratings.exclude(comment="").select_related("assignment__project_role__project").order_by("-created_at")[:5]
    ]
    return {
        "composite_score": _round(composite),
        "average_rating": _round(avg_rating),
        "rating_count": overall["n"],
        "by_rater_type": by_rater,
        "criteria": criteria,
        "performance": {k: _round(v) for k, v in metrics.items()},
        "recent_feedback": recent,  # rater names are hidden on purpose
    }
