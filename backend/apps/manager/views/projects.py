from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import User
from apps.assignments.models import Assignment, Task
from apps.clients.models import Client
from apps.projects.models import CallSheet, Project, ProjectRole, ProjectTemplate
from apps.sales.models import Quotation

from ..common import find, need, role_window, to_dt
from ..filters import ClientOptionFilter, ProjectFilter
from ..serializers import (AssignmentRowSerializer, ProjectRowSerializer, candidates_payload, client_option, project_payload,
                           stage_options)
from ..services import billing, crew, projects
from .base import ManagerViewSet


def _templates():
    return [{"id": t.id, "name": t.name} for t in ProjectTemplate.objects.order_by("name")]


class ProjectViewSet(ManagerViewSet):
    """projects/ (GET list, POST walk-in project), projects/<pk>/ (GET, PATCH) and the project's actions."""
    queryset = Project.objects.all()
    filterset_class = ProjectFilter

    def list(self, request):
        qs = self.filter_queryset(Project.objects.select_related("client").prefetch_related("roles__assignments").order_by("-created_at"))
        return Response({"results": ProjectRowSerializer(qs.distinct(), many=True).data, "stages": stage_options()})

    def create(self, request):
        p = projects.create_project(request.data, request.user)
        return Response({"id": p.id}, status=201)

    def retrieve(self, request, pk=None):
        return Response(project_payload(self.get_object()))

    def partial_update(self, request, pk=None):
        return Response(project_payload(projects.edit_project(self.get_object(), request.data, request.user)))

    @action(detail=False, methods=["post"], url_path="from-quotation")
    def from_quotation(self, request):
        p = projects.create_from_quotation(request.data, request.user)
        return Response({"id": p.id}, status=201)

    @action(detail=False, methods=["get"], url_path="quotations")
    def accepted_quotations(self, request):
        """Accepted quotations that do not have a project yet (for 'create project')."""
        qs = Quotation.objects.filter(status="accepted", project__isnull=True).select_related("enquiry__client")
        return Response({"results": [{"id": q.id, "client": q.enquiry.client.display_name, "service": q.enquiry.service_type,
                                      "total": q.total, "event_date": q.enquiry.event_date} for q in qs],
                         "templates": _templates()})

    @action(detail=False, methods=["get"], url_path="clients")
    def client_options(self, request):
        """Active clients for the 'new project' picker. ?q= searches company and contact names."""
        qs = ClientOptionFilter(request.query_params, queryset=Client.objects.filter(status="active")
                                .prefetch_related("contacts__user").order_by("company_name", "id")).qs
        return Response({"results": [client_option(c) for c in qs[:50]], "templates": _templates()})

    @action(detail=True, methods=["post"])
    def advance(self, request, pk=None):
        p = projects.move_stage(self.get_object(), request.user, waive_deposit=request.data.get("waive_deposit"))
        return Response({"stage": p.stage, "stage_label": projects.label(p.stage)})

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        p = self.get_object()
        released = projects.cancel_project(p, request.data.get("reason"), request.user)
        return Response({"stage": p.stage, "stage_label": projects.label(p.stage), **released})

    @action(detail=True, methods=["post"], url_path="roles")
    def add_role(self, request, pk=None):
        return Response({"id": projects.add_role(self.get_object(), request.data, request.user).id}, status=201)

    @action(detail=True, methods=["post"], url_path="tasks")
    def add_task(self, request, pk=None):
        return Response({"id": projects.add_task(self.get_object(), request.data, request.user).id}, status=201)

    @action(detail=True, methods=["post"], url_path="call-sheets")
    def add_call_sheet(self, request, pk=None):
        return Response({"id": projects.add_call_sheet(self.get_object(), request.data, request.user).id}, status=201)

    @action(detail=True, methods=["post"], url_path="invoices")
    def add_invoice(self, request, pk=None):
        inv = billing.create_invoice(self.get_object(), request.data, request.user)
        return Response({"id": inv.id, "amount": inv.amount}, status=201)


class RoleViewSet(ManagerViewSet):
    """roles/<pk>/ (PATCH edit, DELETE remove or archive; ?unassign=true releases the crew) and roles/<pk>/candidates/."""
    queryset = ProjectRole.objects.filter(status="active")

    def partial_update(self, request, pk=None):
        return Response({"id": projects.edit_role(self.get_object(), request.data, request.user).id})

    def destroy(self, request, pk=None):
        unassign = request.query_params.get("unassign") in ("1", "true")
        return Response(projects.remove_role(self.get_object(), unassign, request.user))

    @action(detail=True, methods=["get"])
    def candidates(self, request, pk=None):
        """Who could fill this role, best match first. ?from=&to= choose the time window (default: the role's window)."""
        role = find(ProjectRole, pk)  # removed roles can still be looked at
        start, end = role_window(role.project, role)
        if request.query_params.get("from"):
            start = to_dt(request.query_params["from"], "from")
        if request.query_params.get("to"):
            end = to_dt(request.query_params["to"], "to")
        allowed, rows = crew.candidates(role, start, end)
        return Response(candidates_payload(role, start, end, allowed, rows))


class TaskViewSet(ManagerViewSet):
    queryset = Task.objects.all()

    def partial_update(self, request, pk=None):
        t = projects.edit_task(self.get_object(), request.data, request.user)
        return Response({"id": t.id, "status": t.status})

    def destroy(self, request, pk=None):
        projects.delete_task(self.get_object(), request.user)
        return Response(status=204)


class CallSheetViewSet(ManagerViewSet):
    queryset = CallSheet.objects.all()

    def partial_update(self, request, pk=None):
        c = self.get_object()
        told = projects.edit_call_sheet(c, request.data, request.user)
        return Response({"id": c.id, "notified": told})

    def destroy(self, request, pk=None):
        projects.delete_call_sheet(self.get_object(), request.user)
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def notify(self, request, pk=None):
        return Response({"notified": projects.send_call_sheet(self.get_object(), request.user)})


class AssignmentViewSet(ManagerViewSet):
    """assignments/ (POST book), assignments/<pk>/ (PATCH edit, or {"status": "cancelled"}), assignments/<pk>/replace/."""
    queryset = Assignment.objects.all()

    def create(self, request):
        need(request.data, "project_role", "user")
        role = find(ProjectRole, request.data["project_role"])
        user = find(User, request.data["user"])
        return Response({"id": crew.assign_crew(role, user, request.data, request.user).id}, status=201)

    def partial_update(self, request, pk=None):
        a = self.get_object()
        if "status" in request.data:
            a = crew.cancel_assignment(a, request.data["status"], request.data.get("reason"), request.user)
            return Response({"id": a.id, "status": a.status})
        return Response(AssignmentRowSerializer(crew.edit_assignment(a, request.data, request.user)).data)

    @action(detail=True, methods=["post"])
    def replace(self, request, pk=None):
        need(request.data, "user")
        new = crew.replace_crew(self.get_object(), request.data["user"], request.data, request.user)
        return Response(AssignmentRowSerializer(new).data, status=201)
