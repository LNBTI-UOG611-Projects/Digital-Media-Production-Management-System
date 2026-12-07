from django.db import transaction
from django.db.models import Avg
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.ratings.models import PerformanceMetric, Rating, RatingScore

from .common import audit, full_name, get_obj, manager_api, need

WEIGHTS = {"manager": 0.40, "client": 0.20, "peer": 0.10, "objective": 0.30}


def weighted(parts: dict) -> float | None:
    """Weighted score out of 5. Sources a person does not have yet are left out and the rest are scaled up."""
    if not parts:
        return None
    total = sum(WEIGHTS[k] for k in parts)
    return round(sum(WEIGHTS[k] * v for k, v in parts.items()) / total, 2)


@manager_api("GET")
def people_scores(request):
    people = list(User.objects.filter(role__in=("employee", "freelancer")).order_by("first_name"))
    ids = [u.id for u in people]
    # Three queries for everyone: averages per rater type, objective scores, and every rating (for counts and the recent trend).
    parts_of: dict[int, dict] = {}
    for r in (Rating.objects.filter(assignment__user_id__in=ids, rater_type__in=("manager", "client", "peer"))
              .values("assignment__user_id", "rater_type").annotate(a=Avg("overall"))):
        if r["a"] is not None:
            parts_of.setdefault(r["assignment__user_id"], {})[r["rater_type"]] = float(r["a"])
    for r in PerformanceMetric.objects.filter(assignment__user_id__in=ids).values("assignment__user_id").annotate(a=Avg("objective_score")):
        if r["a"] is not None:
            parts_of.setdefault(r["assignment__user_id"], {})["objective"] = float(r["a"])
    history: dict[int, list] = {}
    for uid, overall in Rating.objects.filter(assignment__user_id__in=ids).order_by("-created_at", "-id").values_list("assignment__user_id", "overall"):
        history.setdefault(uid, []).append(overall)
    out = []
    for u in people:
        parts = parts_of.get(u.id, {})
        score = weighted(parts)
        count = len(history.get(u.id, []))
        recent = history.get(u.id, [])[:5]
        out.append({"id": u.id, "name": full_name(u), "kind": u.role, "composite": score, "ratings": count,
                    "manager": parts.get("manager"), "client": parts.get("client"), "peer": parts.get("peer"), "objective": parts.get("objective"),
                    "recent": [float(x) for x in reversed(recent)], "low": score is not None and score < 3.0})
    out.sort(key=lambda r: (r["composite"] is None, -(r["composite"] or 0)))
    return Response({"results": out, "weights": WEIGHTS})


@manager_api("GET")
def to_rate(request):
    rated = Rating.objects.filter(rater=request.user, rater_type="manager").values_list("assignment_id", flat=True)
    qs = Assignment.objects.filter(status="completed").exclude(id__in=list(rated)).select_related("user", "project_role__project").order_by("-to_time")
    return Response({"results": [{"assignment_id": a.id, "person": full_name(a.user), "kind": a.user.role, "project": a.project_role.project.title,
                                  "role": a.project_role.role_type, "ended": a.to_time} for a in qs]})


@manager_api("POST")
def rate(request):
    need(request.data, "assignment", "overall")
    a = get_obj(Assignment, request.data["assignment"])
    try:
        overall = float(request.data["overall"])
    except (TypeError, ValueError):
        raise ValidationError({"overall": "Enter a number from 1 to 5."})
    if not 1 <= overall <= 5:
        raise ValidationError({"overall": "Enter a number from 1 to 5."})
    comment = (request.data.get("comment") or "").strip()
    if overall <= 2 and len(comment) < 3:
        raise ValidationError({"comment": "Explain a low rating (2 stars or less)."})
    if a.status != "completed":
        raise ValidationError({"detail": "You can only rate a completed assignment."})
    if Rating.objects.filter(assignment=a, rater=request.user).exists():
        raise ValidationError({"detail": "You have already rated this assignment."})
    scores = request.data.get("scores") or []
    for s in scores:
        if not (isinstance(s, dict) and s.get("criterion") and 1 <= int(s.get("stars") or 0) <= 5):
            raise ValidationError({"scores": "Each score needs a criterion and 1 to 5 stars."})
    with transaction.atomic():
        r = Rating.objects.create(assignment=a, rater=request.user, rater_type="manager", overall=overall, comment=comment)
        RatingScore.objects.bulk_create([RatingScore(rating=r, criterion=s["criterion"], stars=int(s["stars"])) for s in scores])
    audit(request.user, f"rated {full_name(a.user)} {overall}/5", f"assignment {a.id}")
    return Response({"id": r.id}, status=201)
