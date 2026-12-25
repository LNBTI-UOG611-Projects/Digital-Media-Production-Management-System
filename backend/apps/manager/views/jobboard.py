from django.db import transaction
from django.db.models import Exists, OuterRef
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.assignments.models import Assignment
from apps.freelancers.models import Invitation, JobApplication, OpenRole
from apps.projects.models import Project, ProjectRole

from ..common import find, need
from ..filters import OpenRoleFilter
from ..serializers import OpenRoleCardSerializer, open_role_payload
from ..services import jobboard, projects
from ..services.rules import ACTIVE, LOCKED_STAGES
from .base import ManagerViewSet


class OpenRoleViewSet(ManagerViewSet):
    """open-roles/ (GET ?status=, POST), open-roles/<pk>/ (GET; PATCH rate_min, rate_max, deadline, requirements and/or status
    open/closed), cancel/ (reason), invite/."""
    queryset = OpenRole.objects.all()
    filterset_class = OpenRoleFilter

    def list(self, request):
        qs = self.filter_queryset(OpenRole.objects.select_related("project_role__project")
                                  .prefetch_related("applications", "invitations").order_by("-created_at"))
        candidates = (ProjectRole.objects.filter(project__is_large=True, open_role__isnull=True).select_related("project")
                      .annotate(filled=Exists(Assignment.objects.filter(ACTIVE, project_role=OuterRef("pk")))))
        postable = [{"id": r.id, "label": f"{r.project.title}: {r.role_type}"} for r in candidates if jobboard.can_post(r) and not r.filled]
        projects = (Project.objects.filter(is_large=True).exclude(stage__in=LOCKED_STAGES)
                    .order_by("start_date", "title").values("id", "title"))
        return Response({"results": OpenRoleCardSerializer(qs, many=True).data, "postable_roles": postable,
                         "postable_projects": list(projects)})

    def create(self, request):
        """Post an existing role (project_role), or add a new role to a large project and post it (project, role_type,
        optional count). A new role is only kept if it can be posted."""
        if request.data.get("project_role"):
            role = find(ProjectRole, request.data["project_role"])
            o = jobboard.post_open_role(role, request.data, request.user)
            return Response({"id": o.id}, status=201)
        need(request.data, "project", "role_type")
        project = find(Project, request.data["project"])
        with transaction.atomic():
            role = projects.add_role(project, {k: v for k, v in request.data.items() if k in ("role_type", "count")}, request.user)
            o = jobboard.post_open_role(role, request.data, request.user)
        return Response({"id": o.id}, status=201)

    def retrieve(self, request, pk=None):
        return Response(open_role_payload(self.get_object()))

    def partial_update(self, request, pk=None):
        o = jobboard.update_open_role(self.get_object(), request.data, request.user)
        return Response({"id": o.id, "status": o.status})

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        o = jobboard.cancel_open_role(self.get_object(), request.data.get("reason"), request.user)
        return Response({"id": o.id, "status": o.status})

    @action(detail=True, methods=["post"])
    def invite(self, request, pk=None):
        made = jobboard.invite_freelancers(self.get_object(), request.data.get("freelancers") or [], request.user)
        return Response({"invited": made}, status=201)


class ApplicationViewSet(ManagerViewSet):
    queryset = JobApplication.objects.all()

    @action(detail=True, methods=["post"])
    def decision(self, request, pk=None):
        a = jobboard.decide_application(self.get_object(), request.data.get("action"), request.data.get("reason"), request.user)
        return Response({"id": a.id, "status": a.status})

    @action(detail=True, methods=["post"], url_path="withdraw-offer")
    def withdraw_offer(self, request, pk=None):
        a = jobboard.withdraw_offer(self.get_object(), request.data.get("reason"), request.user)
        return Response({"id": a.id, "status": a.status})


class InvitationViewSet(ManagerViewSet):
    """invitations/<pk>/cancel/."""
    queryset = Invitation.objects.select_related("freelancer__user", "open_role__project_role__project")

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        inv = jobboard.cancel_invitation(self.get_object(), request.user)
        return Response({"id": inv.id, "status": inv.status})
