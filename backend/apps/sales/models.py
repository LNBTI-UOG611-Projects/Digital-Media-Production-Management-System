from django.conf import settings
from django.db import models
from core.models import TimeStampedModel


class Enquiry(TimeStampedModel):
    class Status(models.TextChoices):
        NEW = "new", "New"
        IN_REVIEW = "in_review", "In review"
        INFO_REQUESTED = "info_requested", "Waiting for client"
        QUOTED = "quoted", "Quoted"          # set when a quotation is sent
        ACCEPTED = "accepted", "Accepted"    # set when the client accepts a quotation
        DECLINED = "declined", "Declined"


    class RequestType(models.TextChoices):
        QUOTATION = "quotation", "Quotation request"
        BOOKING = "booking", "Booking request"
        INQUIRY = "inquiry", "General question"

    client = models.ForeignKey("clients.Client", on_delete=models.CASCADE, related_name="enquiries")

    source = models.CharField(max_length=50, default="website")
    # What the client asked for from the client portal; enquiries made by staff are quotation requests.
    request_type = models.CharField(max_length=20, choices=RequestType.choices, default=RequestType.QUOTATION,
                                    db_default=RequestType.QUOTATION)
    package = models.ForeignKey("sales.Package", null=True, blank=True, on_delete=models.SET_NULL, related_name="enquiries")
    addons = models.ManyToManyField("sales.AddOn", blank=True, related_name="enquiries")
    service_type = models.CharField(max_length=100)
    event_date = models.DateField(null=True, blank=True)
    budget = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    details = models.TextField(blank=True)  # what the client asked for, in their words
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NEW)
    # Filled in by the owner while reviewing
    internal_note = models.TextField(blank=True)   # seen by the Lova team only
    info_request = models.TextField(blank=True)    # the last question sent to the client
    decline_reason = models.TextField(blank=True)  # shown to the client
    reviewed_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
                                    related_name="reviewed_enquiries")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    # creative brief written by the client
    location = models.CharField(max_length=255, blank=True, default="", db_default="")
    brief = models.TextField(blank=True, default="", db_default="")
    reference_links = models.TextField(blank=True, default="", db_default="")  # one link per line
    # talent preferences (employees only, never freelancers)
    preferred_talent = models.ManyToManyField(
        settings.AUTH_USER_MODEL, blank=True, related_name="preferred_on_enquiries"
    )
    preference_note = models.TextField(blank=True, default="", db_default="")

    class Meta:
        verbose_name_plural = "enquiries"

    def __str__(self):
        return f"Enquiry #{self.pk} ({self.service_type})"


class Package(TimeStampedModel):
    class ServiceType(models.TextChoices):
        # Same wording as Enquiry.service_type, so a quotation can offer the packages for an enquiry's service.
        PHOTOGRAPHY = "Photography", "Photography"
        VIDEOGRAPHY = "Videography", "Videography"
        VOICE_OVER = "Voice-over", "Voice-over"
        PRESENTING = "Presenting", "Presenting"

    name = models.CharField(max_length=255)
    service_type = models.CharField(max_length=100, choices=ServiceType.choices, default=ServiceType.PHOTOGRAPHY)
    description = models.TextField(blank=True)
    base_price = models.DecimalField(max_digits=12, decimal_places=2)
    revision_limit = models.PositiveSmallIntegerField(default=2)
    is_active = models.BooleanField(default=True)  # archived packages stay on old quotations but can't be quoted again
    deleted_at = models.DateTimeField(null=True, blank=True)  # set when the owner deletes it; the row is kept

    def __str__(self):
        return self.name


class AddOn(TimeStampedModel):
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=12, decimal_places=2)
    is_active = models.BooleanField(default=True)
    deleted_at = models.DateTimeField(null=True, blank=True)  # set when the owner deletes it; the row is kept

    def __str__(self):
        return self.name


class Quotation(TimeStampedModel):
    """One version of a quotation for an enquiry. A new version is a new row with version + 1.
    total = sum of the item amounts - discount."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PENDING_APPROVAL = "pending_approval", "Awaiting approval"  # a large discount needs the owner's sign-off
        SENT = "sent", "Sent"
        ACCEPTED = "accepted", "Accepted"
        REJECTED = "rejected", "Rejected"
        SUPERSEDED = "superseded", "Replaced by a newer version"

    enquiry = models.ForeignKey(Enquiry, on_delete=models.CASCADE, related_name="quotations")
    version = models.PositiveSmallIntegerField(default=1)
    expiry = models.DateField(null=True, blank=True)
    discount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_reason = models.CharField(max_length=255, blank=True)
    notes = models.TextField(blank=True)  # terms and notes shown to the client
    total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
                                   related_name="quotations_created")
    sent_at = models.DateTimeField(null=True, blank=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("enquiry_id", "version")

    def __str__(self):
        return f"Quotation #{self.pk} v{self.version}"


class QuotationItem(TimeStampedModel):
    """One line: a package, an add-on, or a custom line with its own description. amount = the line total."""
    quotation = models.ForeignKey(Quotation, on_delete=models.CASCADE, related_name="items")
    package = models.ForeignKey(Package, null=True, blank=True, on_delete=models.PROTECT)
    addon = models.ForeignKey(AddOn, null=True, blank=True, on_delete=models.PROTECT)
    description = models.CharField(max_length=255, blank=True, db_default='')  # the name of a custom line, or extra detail
    quantity = models.DecimalField(max_digits=8, decimal_places=2, default=1, db_default=1)  # decimal, e.g. 1.5 days
    unit_price = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2)  # quantity x unit_price

    class Meta:
        ordering = ("id",)
