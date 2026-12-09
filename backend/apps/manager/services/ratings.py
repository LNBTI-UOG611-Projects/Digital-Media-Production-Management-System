"""Ratings: the weighted composite score, and a manager rating a completed assignment."""
from django.db import transaction

from apps.ratings.models import Rating, RatingScore

from ..common import audit, full_name, need
from ..exceptions import RuleViolation

WEIGHTS = {"manager": 0.40, "client": 0.20, "peer": 0.10, "objective": 0.30}


def weighted(parts: dict) -> float | None:
    """Weighted score out of 5. Sources a person does not have yet are left out and the rest are scaled up."""
    if not parts:
        return None
    total = sum(WEIGHTS[k] for k in parts)
    return round(sum(WEIGHTS[k] * v for k, v in parts.items()) / total, 2)


def rate_assignment(a, data, actor) -> Rating:
    """Rate a completed assignment once (1-5; a rating of 2 or less needs a comment), with optional per-criterion stars."""
    need(data, "assignment", "overall")
    try:
        overall = float(data["overall"])
    except (TypeError, ValueError):
        raise RuleViolation("Enter a number from 1 to 5.", field="overall", code="bad_input")
    if not 1 <= overall <= 5:
        raise RuleViolation("Enter a number from 1 to 5.", field="overall", code="bad_input")
    comment = (data.get("comment") or "").strip()
    if overall <= 2 and len(comment) < 3:
        raise RuleViolation("Explain a low rating (2 stars or less).", field="comment", code="comment_required")
    if a.status != "completed":
        raise RuleViolation("You can only rate a completed assignment.", code="not_completed")
    if Rating.objects.filter(assignment=a, rater=actor).exists():
        raise RuleViolation("You have already rated this assignment.", code="already_rated")
    scores = data.get("scores") or []
    for s in scores:
        if not (isinstance(s, dict) and s.get("criterion") and 1 <= int(s.get("stars") or 0) <= 5):
            raise RuleViolation("Each score needs a criterion and 1 to 5 stars.", field="scores", code="bad_input")
    with transaction.atomic():
        r = Rating.objects.create(assignment=a, rater=actor, rater_type="manager", overall=overall, comment=comment)
        RatingScore.objects.bulk_create([RatingScore(rating=r, criterion=s["criterion"], stars=int(s["stars"])) for s in scores])
        audit(actor, f"rated {full_name(a.user)} {overall}/5", f"assignment {a.id}")
    return r
