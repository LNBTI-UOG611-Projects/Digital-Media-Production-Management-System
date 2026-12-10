from django.utils import timezone
from rest_framework import serializers

from apps.assignments.models import Assignment, Task
from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.projects.models import CallSheet, Project

from .models import ExpenseClaim, LeaveRequest, Timesheet


# ---- Tasks ------------------------------------------------------------------

class TaskSerializer(serializers.ModelSerializer):
    project_title = serializers.CharField(source="project.title", read_only=True)
    role_type = serializers.CharField(source="assignment.project_role.role_type", read_only=True, default=None)

    class Meta:
        model = Task
        fields = ["id", "title", "status", "due_date", "project", "project_title", "role_type", "updated_at"]
        read_only_fields = ["id", "title", "due_date", "project", "project_title", "role_type", "updated_at"]


class TaskStatusSerializer(serializers.ModelSerializer):
    """PATCH /api/tasks/{id}/ may change the status and nothing else."""
    STATUSES = ("todo", "in_progress", "done")

    status = serializers.ChoiceField(choices=STATUSES)

    class Meta:
        model = Task
        fields = ["status"]

    def validate(self, attrs):
        extra = set(self.initial_data) - {"status"}
        if extra:
            raise serializers.ValidationError({f: "You can only change the status of a task." for f in sorted(extra)})
        return attrs


# ---- Schedule and call sheets -------------------------------------------------

class ScheduleItemSerializer(serializers.ModelSerializer):
    project_id = serializers.IntegerField(source="project_role.project_id", read_only=True)
    project_title = serializers.CharField(source="project_role.project.title", read_only=True)
    role_type = serializers.CharField(source="project_role.role_type", read_only=True)
    call_sheets = serializers.SerializerMethodField()
    checked_in = serializers.SerializerMethodField()

    class Meta:
        model = Assignment
        fields = ["id", "project_id", "project_title", "role_type", "status", "from_time", "to_time", "call_sheets", "checked_in"]

    def get_call_sheets(self, obj):
        return [{"id": c.id, "call_time": c.call_time} for c in obj.project_role.project.call_sheets.all()]

    def get_checked_in(self, obj):
        return any(True for _ in obj.attendance_logs.all())


class CallSheetSerializer(serializers.ModelSerializer):
    project_title = serializers.CharField(source="project.title", read_only=True)
    crew = serializers.SerializerMethodField()

    class Meta:
        model = CallSheet
        fields = ["id", "project", "project_title", "call_time", "notes", "crew"]

    def get_crew(self, obj):
        crew = (
            Assignment.objects.filter(project_role__project=obj.project)
            .exclude(status__in=("cancelled", "declined"))
            .select_related("user", "project_role")
            .order_by("from_time")
        )
        return [
            {
                "name": a.user.get_full_name() or a.user.username,
                "role_type": a.project_role.role_type,
                "phone": a.user.phone,
                "from_time": a.from_time,
                "to_time": a.to_time,
            }
            for a in crew
        ]


# ---- Deliverables -------------------------------------------------------------

class DeliverableVersionSerializer(serializers.ModelSerializer):
    submitted_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DeliverableVersion
        fields = ["id", "version_no", "proof_link", "final_link", "visibility", "link_status", "submitted_by_name", "created_at"]
        read_only_fields = ["id", "version_no", "visibility", "link_status", "submitted_by_name", "created_at"]
        extra_kwargs = {"final_link": {"required": False, "allow_null": True, "allow_blank": True}}

    def get_submitted_by_name(self, obj):
        return obj.submitted_by.get_full_name() or obj.submitted_by.username

    def _check_link(self, value):
        if not value.startswith(("http://", "https://")):
            raise serializers.ValidationError("Enter a full link starting with https://")
        serializers.URLField().run_validation(value)
        return value

    def validate_proof_link(self, value):
        if not value:
            raise serializers.ValidationError("A proof link is required.")
        return self._check_link(value.strip())

    def validate_final_link(self, value):
        return self._check_link(value.strip()) if value else None


class DeliverableSerializer(serializers.ModelSerializer):
    project_title = serializers.CharField(source="project.title", read_only=True)
    latest_version = serializers.SerializerMethodField()
    version_count = serializers.SerializerMethodField()

    class Meta:
        model = Deliverable
        fields = ["id", "name", "type", "status", "project", "project_title", "version_count", "latest_version"]

    def get_latest_version(self, obj):
        versions = sorted(obj.versions.all(), key=lambda v: v.version_no)
        return DeliverableVersionSerializer(versions[-1]).data if versions else None

    def get_version_count(self, obj):
        return len(obj.versions.all())


# ---- Leave --------------------------------------------------------------------

class LeaveRequestSerializer(serializers.ModelSerializer):
    days = serializers.IntegerField(read_only=True)

    class Meta:
        model = LeaveRequest
        fields = ["id", "leave_type", "from_date", "to_date", "days", "reason", "status", "created_at"]
        read_only_fields = ["id", "days", "status", "created_at"]

    def validate(self, attrs):
        start, end = attrs["from_date"], attrs["to_date"]
        if end < start:
            raise serializers.ValidationError({"to_date": "The last day cannot be before the first day."})
        employee = self.context["employee"]
        overlap = employee.leave_requests.filter(
            from_date__lte=end, to_date__gte=start, status__in=("pending", "approved")
        )
        if overlap.exists():
            raise serializers.ValidationError({"from_date": "You already have leave requested for some of these days."})
        if attrs.get("leave_type", LeaveRequest.Type.ANNUAL) == LeaveRequest.Type.ANNUAL:
            from .services import leave_balance

            if start.year != end.year:
                raise serializers.ValidationError({"to_date": "Annual leave cannot cross into the next year. Split it into two requests."})
            balance = leave_balance(employee, start.year)
            days = (end - start).days + 1
            if days > balance["remaining"] - balance["pending"]:
                raise serializers.ValidationError(
                    {"to_date": f"You only have {balance['remaining'] - balance['pending']} annual leave day(s) left to request."}
                )
        return attrs


# ---- Timesheets ---------------------------------------------------------------

class TimesheetSerializer(serializers.ModelSerializer):
    class Meta:
        model = Timesheet
        fields = ["id", "day", "hours", "created_at"]
        read_only_fields = ["id", "created_at"]

    def validate_day(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError("You cannot log hours for a future day.")
        if self.context["employee"].timesheets.filter(day=value).exists():
            raise serializers.ValidationError("You have already logged hours for this day.")
        return value

    def validate_hours(self, value):
        if value <= 0 or value > 24:
            raise serializers.ValidationError("Hours must be more than 0 and at most 24.")
        return value


# ---- Expense claims -----------------------------------------------------------

class ExpenseClaimSerializer(serializers.ModelSerializer):
    project_title = serializers.CharField(source="project.title", read_only=True)
    project = serializers.PrimaryKeyRelatedField(queryset=Project.objects.all())

    class Meta:
        model = ExpenseClaim
        fields = [
            "id", "project", "project_title", "category", "amount", "spent_on", "description",
            "receipt_link", "status", "review_note", "reviewed_at", "created_at",
        ]
        read_only_fields = ["id", "project_title", "status", "review_note", "reviewed_at", "created_at"]

    def validate_project(self, project):
        user = self.context["request"].user
        if not Assignment.objects.filter(project_role__project=project, user=user).exists():
            raise serializers.ValidationError("You can only claim expenses for projects you work on.")
        return project

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError("The amount must be more than 0.")
        return value

    def validate_spent_on(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError("The date cannot be in the future.")
        return value

    def validate_receipt_link(self, value):
        value = value.strip()
        if not value.startswith(("http://", "https://")):
            raise serializers.ValidationError("Enter a full link to the receipt, starting with https://")
        serializers.URLField().run_validation(value)
        return value
