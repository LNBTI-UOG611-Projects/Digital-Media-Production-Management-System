from django.conf import settings
from django.db import models
from core.models import TimeStampedModel


class ProjectTemplate(TimeStampedModel):
    name = models.CharField(max_length=255)


class Project(TimeStampedModel):
    class Stage(models.TextChoices):
        ENQUIRY = "enquiry"
        QUOTED = "quoted"
        CONFIRMED = "confirmed"
        PRE_PRODUCTION = "pre_production"
        PRODUCTION = "production"
        POST_PRODUCTION = "post_production"
        REVIEW = "review"
        DELIVERED = "delivered"
        PAID = "paid"
        CLOSED = "closed"
        CANCELLED = "cancelled"  # archived: not part of the normal pipeline

    quotation = models.OneToOneField("sales.Quotation", null=True, blank=True, on_delete=models.SET_NULL, related_name="project")
    # The client request (booking or quotation request) the project came from. Set for projects made from a booking
    # and from a quotation (its enquiry); empty for walk-in projects with no request.
    enquiry = models.ForeignKey("sales.Enquiry", null=True, blank=True, on_delete=models.SET_NULL, related_name="projects")
    client = models.ForeignKey("clients.Client", on_delete=models.PROTECT, related_name="projects")
    template = models.ForeignKey(ProjectTemplate, null=True, blank=True, on_delete=models.SET_NULL)
    title = models.CharField(max_length=255)
    is_large = models.BooleanField(default=False)
    stage = models.CharField(max_length=20, choices=Stage.choices, default=Stage.ENQUIRY)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    location = models.CharField(max_length=255, blank=True, db_default='')
    budget = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    notes = models.TextField(blank=True, db_default='')
    cancel_reason = models.TextField(blank=True, db_default='')

    def __str__(self):
        return self.title

    def next_stage(self):
        if self.stage == self.Stage.CANCELLED:
            return None
        order = [s for s, _ in self.Stage.choices if s != self.Stage.CANCELLED]
        i = order.index(self.stage)
        return order[i + 1] if i + 1 < len(order) else None


class ProjectRole(TimeStampedModel):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="roles")
    role_type = models.CharField(max_length=100)
    rate = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    count = models.PositiveSmallIntegerField(default=1, db_default=1)  # how many people this role needs
    date = models.DateField(null=True, blank=True)       # empty: the project's dates
    start_time = models.TimeField(null=True, blank=True)  # empty: 09:00
    end_time = models.TimeField(null=True, blank=True)    # empty: 17:00
    status = models.CharField(max_length=20, default="active", db_default="active")  # active, cancelled (kept when crew history exists)


class CallSheet(TimeStampedModel):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="call_sheets")
    call_time = models.DateTimeField()
    notes = models.TextField(blank=True)


class ProjectComment(TimeStampedModel):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="project_comments")
    client_visible = models.BooleanField(default=False)
    body = models.TextField()
