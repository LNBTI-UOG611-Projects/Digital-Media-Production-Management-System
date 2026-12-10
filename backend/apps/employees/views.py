"""Employee portal API (Member 1). Every endpoint here is for signed-in employees and shows only their own data.

GET   /api/employee/dashboard/
GET   /api/tasks/?mine=true[&status=]          PATCH /api/tasks/{id}/  (status only)
GET   /api/schedule/me/?from=&to=              GET   /api/call-sheets/{id}/
GET   /api/deliverables/?mine=true             POST  /api/deliverables/{id}/versions/
GET   /api/leave-requests/   POST              GET   /api/leave-requests/balance/
GET   /api/timesheets/?from=&to=   POST        POST  /api/assignments/{id}/check-in/
GET   /api/expense-claims/   POST
GET   /api/ratings/me/summary/
"""
from datetime import timedelta

from django.db import transaction
from django.db.models import Max, Prefetch
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.assignments.models import Assignment, Task
from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.notifications.models import Notification
from apps.projects.models import CallSheet
from core.notify import notify
from core.permissions import IsEmployee

from .models import AttendanceLog, ExpenseClaim
from .serializers import (
    CallSheetSerializer,
    DeliverableSerializer,
    DeliverableVersionSerializer,
    ExpenseClaimSerializer,
    LeaveRequestSerializer,
    ScheduleItemSerializer,
    TaskSerializer,
    TaskStatusSerializer,
    TimesheetSerializer,
)
from .services import leave_balance, rating_summary

INACTIVE = ("cancelled", "declined")
CHECK_IN_EARLY = timedelta(hours=2)  # how early before the call an employee may check in


def employee_profile(user):
    profile = getattr(user, "employee_profile", None)
    if profile is None:
        raise PermissionDenied("Your employee profile has not been set up yet. Please contact your manager.")
    return profile


def my_assignments(user):
    return Assignment.objects.filter(user=user).exclude(status__in=INACTIVE)


def my_project_ids(user):
    return my_assignments(user).values("project_role__project_id")


def tell_manager(profile, message, *, title, kind, link=""):
    if profile.manager_id:
        notify(profile.manager_id, message, title=title, kind=kind, link=link)


def date_param(request, name, default):
    raw = request.query_params.get(name)
    if not raw:
        return default
    value = parse_date(raw)
    if value is None:
        raise ValidationError({name: "Use the date format YYYY-MM-DD."})
    return value


class EmployeeViewMixin:
    permission_classes = [IsEmployee]

    @property
    def profile(self):
        if not hasattr(self, "_profile"):
            self._profile = employee_profile(self.request.user)
        return self._profile

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.request.user.is_authenticated and getattr(self.request.user, "role", None) == "employee":
            context["employee"] = self.profile
        return context


# ---- Dashboard ------------------------------------------------------------------

class DashboardView(EmployeeViewMixin, APIView):
    def get(self, request):
        user, profile = request.user, self.profile
        now, today = timezone.now(), timezone.localdate()
        assignments = my_assignments(user).select_related("project_role__project").prefetch_related(
            "project_role__project__call_sheets", "attendance_logs"
        )
        upcoming = assignments.filter(to_time__gte=now).order_by("from_time")
        tasks = Task.objects.filter(assignment__user=user)
        open_tasks = tasks.exclude(status="done")
        summary = rating_summary(user)
        return Response({
            "profile": {
                "name": user.get_full_name() or user.username,
                "job_title": profile.job_title,
                "manager": profile.manager.get_full_name() if profile.manager else None,
            },
            "today": ScheduleItemSerializer(
                assignments.filter(from_time__date__lte=today, to_time__date__gte=today).order_by("from_time"), many=True
            ).data,
            "upcoming": ScheduleItemSerializer(upcoming.filter(from_time__date__gt=today)[:5], many=True).data,
            "tasks": {
                "todo": tasks.filter(status="todo").count(),
                "in_progress": tasks.filter(status="in_progress").count(),
                "overdue": open_tasks.filter(due_date__lt=today).count(),
                "due_soon": TaskSerializer(
                    open_tasks.filter(due_date__isnull=False).select_related("project", "assignment__project_role").order_by("due_date")[:5],
                    many=True,
                ).data,
            },
            "leave_balance": leave_balance(profile, today.year),
            "pending_leave_requests": profile.leave_requests.filter(status="pending").count(),
            "pending_expense_claims": profile.expense_claims.filter(status=ExpenseClaim.Status.PENDING).count(),
            "unread_notifications": Notification.objects.filter(user=user, is_read=False).count(),
            "composite_score": summary["composite_score"],
        })


# ---- Tasks ------------------------------------------------------------------------

class TaskViewSet(EmployeeViewMixin, mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self):
        qs = Task.objects.filter(assignment__user=self.request.user).select_related("project", "assignment__project_role")
        wanted = self.request.query_params.get("status")
        if wanted:
            qs = qs.filter(status=wanted)
        return qs.order_by("status", "due_date", "id")

    def get_serializer_class(self):
        return TaskStatusSerializer if self.action == "partial_update" else TaskSerializer

    def partial_update(self, request, *args, **kwargs):
        task = self.get_object()
        serializer = TaskStatusSerializer(task, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        was_done = task.status == "done"
        serializer.save()
        if task.status == "done" and not was_done:
            tell_manager(
                self.profile,
                f"{request.user.get_full_name() or request.user.username} finished \"{task.title}\" ({task.project.title}).",
                title="Task completed", kind="task_done", link=f"/manager/projects/{task.project_id}",
            )
        return Response(TaskSerializer(task).data)


# ---- Schedule and call sheets -------------------------------------------------------

class ScheduleView(EmployeeViewMixin, APIView):
    def get(self, request):
        today = timezone.localdate()
        start = date_param(request, "from", today)
        end = date_param(request, "to", today + timedelta(days=30))
        if end < start:
            raise ValidationError({"to": "'to' cannot be before 'from'."})
        items = (
            my_assignments(request.user)
            .filter(from_time__date__lte=end, to_time__date__gte=start)
            .select_related("project_role__project")
            .prefetch_related("project_role__project__call_sheets", "attendance_logs")
            .order_by("from_time")
        )
        return Response({"from": start, "to": end, "results": ScheduleItemSerializer(items, many=True).data})


class CallSheetViewSet(EmployeeViewMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = CallSheetSerializer

    def get_queryset(self):  # only call sheets of projects the employee works on (404 otherwise)
        return CallSheet.objects.filter(project_id__in=my_project_ids(self.request.user)).select_related("project")


# ---- Deliverables -----------------------------------------------------------------------

class DeliverableViewSet(EmployeeViewMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = DeliverableSerializer

    def get_queryset(self):
        return (
            Deliverable.objects.filter(project_id__in=my_project_ids(self.request.user))
            .select_related("project")
            .prefetch_related(Prefetch("versions", queryset=DeliverableVersion.objects.select_related("submitted_by")))
            .order_by("project_id", "id")
        )

    @action(detail=True, methods=["post"])
    def versions(self, request, pk=None):
        deliverable = self.get_object()
        serializer = DeliverableVersionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            # lock the deliverable so two uploads at once cannot get the same version number
            deliverable = Deliverable.objects.select_for_update().get(pk=deliverable.pk)
            last = deliverable.versions.aggregate(n=Max("version_no"))["n"] or 0
            version = serializer.save(deliverable=deliverable, submitted_by=request.user, version_no=last + 1)
            deliverable.status = "in_review"
            deliverable.save(update_fields=["status", "updated_at"])
        tell_manager(
            self.profile,
            f"Version {version.version_no} of \"{deliverable.name}\" ({deliverable.project.title}) is ready for review.",
            title="New deliverable version", kind="deliverable_submitted", link=f"/manager/projects/{deliverable.project_id}",
        )
        return Response(DeliverableVersionSerializer(version).data, status=status.HTTP_201_CREATED)


# ---- Leave ------------------------------------------------------------------------------

class LeaveRequestViewSet(EmployeeViewMixin, mixins.ListModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    serializer_class = LeaveRequestSerializer

    def get_queryset(self):
        return self.profile.leave_requests.order_by("-from_date", "-id")

    def perform_create(self, serializer):
        leave = serializer.save(employee=self.profile)
        user = self.request.user
        tell_manager(
            self.profile,
            f"{user.get_full_name() or user.username} asked for {leave.get_leave_type_display().lower()} leave "
            f"from {leave.from_date} to {leave.to_date} ({leave.days} day(s)).",
            title="Leave request", kind="leave_requested", link="/manager/leave",
        )

    @action(detail=False, methods=["get"])
    def balance(self, request):
        year = request.query_params.get("year")
        year = int(year) if year and year.isdigit() else timezone.localdate().year
        return Response(leave_balance(self.profile, year))


# ---- Timesheets and check-in -----------------------------------------------------------------

class TimesheetViewSet(EmployeeViewMixin, mixins.ListModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    serializer_class = TimesheetSerializer

    def get_queryset(self):
        qs = self.profile.timesheets.order_by("-day")
        today = timezone.localdate()
        if self.action == "list":
            start = date_param(self.request, "from", today - timedelta(days=30))
            end = date_param(self.request, "to", today)
            qs = qs.filter(day__gte=start, day__lte=end)
        return qs

    def perform_create(self, serializer):
        serializer.save(employee=self.profile)


class CheckInView(EmployeeViewMixin, APIView):
    def post(self, request, pk):
        self.profile  # must be a set-up employee
        assignment = get_object_or_404(my_assignments(request.user), pk=pk)
        now = timezone.now()
        if now < assignment.from_time - CHECK_IN_EARLY:
            raise ValidationError({"detail": "Check-in opens 2 hours before the call time."})
        if now > assignment.to_time:
            raise ValidationError({"detail": "This shoot has already ended."})
        with transaction.atomic():
            assignment = Assignment.objects.select_for_update().get(pk=assignment.pk)
            if assignment.attendance_logs.exists():
                raise ValidationError({"detail": "You have already checked in for this shoot."})
            log = AttendanceLog.objects.create(assignment=assignment, check_in=now)
            if assignment.status == "confirmed":
                assignment.status = "in_progress"
                assignment.save(update_fields=["status", "updated_at"])
        return Response(
            {"assignment": assignment.id, "check_in": log.check_in, "late": now > assignment.from_time},
            status=status.HTTP_201_CREATED,
        )


# ---- Expense claims ------------------------------------------------------------------------

class ExpenseClaimViewSet(EmployeeViewMixin, mixins.ListModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    serializer_class = ExpenseClaimSerializer

    def get_queryset(self):
        return self.profile.expense_claims.select_related("project")

    def perform_create(self, serializer):
        claim = serializer.save(employee=self.profile)
        user = self.request.user
        tell_manager(
            self.profile,
            f"{user.get_full_name() or user.username} claimed LKR {claim.amount:,.2f} for {claim.category} ({claim.project.title}).",
            title="Expense claim", kind="expense_claimed", link="/manager/expense-claims",
        )


# ---- Ratings ------------------------------------------------------------------------------

class MyRatingSummaryView(EmployeeViewMixin, APIView):
    def get(self, request):
        self.profile
        return Response(rating_summary(request.user))
