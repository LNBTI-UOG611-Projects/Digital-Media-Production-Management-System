from django.conf import settings
from django.db import models
from core.models import TimeStampedModel


class EmployeeProfile(TimeStampedModel):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="employee_profile")
    manager = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="managed_employees")
    job_title = models.CharField(max_length=255)
    day_rate = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    notes = models.TextField(blank=True, db_default='')  # manager's notes about this employee
    # shown to clients on the talent pages
    bio = models.TextField(blank=True, default="", db_default="")
    languages = models.CharField(max_length=255, blank=True, default="", db_default="")  # comma separated, e.g. "Sinhala,English"
    show_in_talent = models.BooleanField(default=True, db_default=True)
    # leave balance = annual_leave_days - approved annual leave days this year
    annual_leave_days = models.PositiveSmallIntegerField(default=14, db_default=14)


class LeaveRequest(TimeStampedModel):
    class Type(models.TextChoices):
        ANNUAL = "annual"
        SICK = "sick"
        CASUAL = "casual"
        UNPAID = "unpaid"

    employee = models.ForeignKey(EmployeeProfile, on_delete=models.CASCADE, related_name="leave_requests")
    leave_type = models.CharField(max_length=20, choices=Type.choices, default=Type.ANNUAL, db_default=Type.ANNUAL)
    from_date = models.DateField()
    to_date = models.DateField()
    status = models.CharField(max_length=20, default="pending")  # pending, approved, rejected, cancelled
    reason = models.TextField(blank=True, db_default='')  # the employee's reason, or why the manager recorded it

    @property
    def days(self):
        return (self.to_date - self.from_date).days + 1


class Timesheet(TimeStampedModel):
    employee = models.ForeignKey(EmployeeProfile, on_delete=models.CASCADE, related_name="timesheets")
    day = models.DateField()
    hours = models.DecimalField(max_digits=5, decimal_places=2)


class AttendanceLog(TimeStampedModel):
    assignment = models.ForeignKey("assignments.Assignment", on_delete=models.CASCADE, related_name="attendance_logs")
    check_in = models.DateTimeField()


class ExpenseClaim(TimeStampedModel):
    """An employee asks to be paid back for money spent on a project. A Manager approves or rejects it."""

    class Status(models.TextChoices):
        PENDING = "pending"
        APPROVED = "approved"
        REJECTED = "rejected"

    employee = models.ForeignKey(EmployeeProfile, on_delete=models.CASCADE, related_name="expense_claims")
    project = models.ForeignKey("projects.Project", on_delete=models.PROTECT, related_name="expense_claims")
    category = models.CharField(max_length=100)  # travel, food, props, equipment hire, other
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    spent_on = models.DateField()
    description = models.TextField(blank=True)
    receipt_link = models.TextField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="reviewed_expense_claims")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
