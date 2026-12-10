from rest_framework.decorators import action
from rest_framework.response import Response

from apps.assignments.models import Assignment
from apps.ratings.models import Rating

from ..common import find, full_name, need
from ..serializers import people_scores_payload
from ..services import ratings
from .base import ManagerViewSet


class RatingViewSet(ManagerViewSet):
    """ratings/ (POST rate a completed assignment), ratings/people/ (composite scores), ratings/to-rate/."""

    def create(self, request):
        need(request.data, "assignment", "overall")
        r = ratings.rate_assignment(find(Assignment, request.data["assignment"]), request.data, request.user)
        return Response({"id": r.id}, status=201)

    @action(detail=False, methods=["get"])
    def people(self, request):
        return Response({"results": people_scores_payload(ratings.WEIGHTS, ratings.weighted), "weights": ratings.WEIGHTS})

    @action(detail=False, methods=["get"], url_path="to-rate")
    def to_rate(self, request):
        """Completed assignments this manager has not rated yet."""
        rated = Rating.objects.filter(rater=request.user, rater_type="manager").values_list("assignment_id", flat=True)
        qs = (Assignment.objects.filter(status="completed").exclude(id__in=list(rated))
              .select_related("user", "project_role__project").order_by("-to_time"))
        return Response({"results": [{"assignment_id": a.id, "person": full_name(a.user), "kind": a.user.role, "project": a.project_role.project.title,
                                      "role": a.project_role.role_type, "ended": a.to_time} for a in qs]})
