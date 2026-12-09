"""Query-string filters for the Manager lists (django-filter). The parameter names and their defaults are the API's own:

    projects     ?stage= (default: every stage except cancelled)  ?q= title or client
    clients      ?status= (default active)  ?q= company or contact name/email/phone
    quotations   ?status= (draft|sent|accepted|rejected; anything else is ignored)  ?client=  ?q=
    invoices     ?status= (open = unpaid or partially paid)  ?project=  ?q=
    leave        ?status= (default pending; all = every status)
    freelancers  ?tier=
    deliverables ?queue= (default pending = waiting for quality control; anything else = all)
    open roles / equipment bookings  ?status=

CharFilter (not choice/number filters) everywhere, so a value the API never validated is still not rejected with a 400,
and strip=False wherever the API used the raw value (only the ?q= searches were ever trimmed).
"""
import django_filters as df
from django.db.models import Q

from apps.clients.models import Client
from apps.deliverables.models import DeliverableVersion
from apps.employees.models import LeaveRequest
from apps.finance.models import Invoice
from apps.freelancers.models import FreelancerProfile, OpenRole
from apps.projects.models import Project
from apps.resources.models import OPEN_MAINTENANCE, EquipmentBooking, MaintenanceLog, StudioBooking
from apps.sales.models import Quotation

from .services.money import OPEN_INVOICE
from .services.quotations import STATUSES as QUOTATION_STATUSES
from .services.rules import QC_PENDING


class ManagerFilterSet(df.FilterSet):
    """A FilterSet with defaults for parameters the request leaves out."""
    defaults: dict = {}

    def __init__(self, data=None, *args, **kwargs):
        if self.defaults:
            data = data.copy() if data is not None else {}
            for name, value in self.defaults.items():
                if name not in data:
                    data[name] = value
        super().__init__(data, *args, **kwargs)


class _Search(df.CharFilter):
    """Case-insensitive 'contains' over several fields, any of which may match (one search box)."""

    def __init__(self, *fields, distinct=True, **kwargs):
        self.fields = fields
        super().__init__(**kwargs)
        self.distinct = distinct

    def filter(self, qs, value):
        if not value:
            return qs
        cond = Q()
        for f in self.fields:
            cond |= Q(**{f"{f}__icontains": value})
        qs = qs.filter(cond)
        return qs.distinct() if self.distinct else qs


class _StageFilter(df.CharFilter):
    def filter(self, qs, value):
        return qs.filter(stage=value) if value else qs.exclude(stage=Project.Stage.CANCELLED)  # cancelled projects are archived


class ProjectFilter(df.FilterSet):
    stage = _StageFilter(strip=False)
    q = _Search("title", "client__company_name", distinct=False, strip=False)

    class Meta:
        model = Project
        fields = ()


class ClientOptionFilter(df.FilterSet):
    q = _Search("company_name", "contacts__user__first_name", "contacts__user__last_name", "contacts__user__email")

    class Meta:
        model = Client
        fields = ()


class _ClientStatusFilter(df.CharFilter):
    def filter(self, qs, value):
        return qs.filter(status=value or "active")


class ClientFilter(df.FilterSet):
    status = _ClientStatusFilter(strip=False)
    q = _Search("company_name", "contacts__user__first_name", "contacts__user__last_name", "contacts__user__email", "contacts__user__phone")

    class Meta:
        model = Client
        fields = ()


class _KnownStatusFilter(df.CharFilter):
    def __init__(self, known, **kwargs):
        self.known = known
        super().__init__(**kwargs)

    def filter(self, qs, value):
        return qs.filter(status=value) if value in self.known else qs


class QuotationFilter(df.FilterSet):
    status = _KnownStatusFilter(QUOTATION_STATUSES, strip=False)
    client = df.CharFilter(field_name="enquiry__client_id", strip=False)
    q = _Search("enquiry__service_type", "enquiry__client__company_name",
                "enquiry__client__contacts__user__first_name", "enquiry__client__contacts__user__last_name")

    class Meta:
        model = Quotation
        fields = ()


class _InvoiceStatusFilter(df.CharFilter):
    def filter(self, qs, value):
        if value == "open":
            return qs.filter(status__in=OPEN_INVOICE)
        return qs.filter(status=value) if value else qs


class InvoiceFilter(df.FilterSet):
    status = _InvoiceStatusFilter(strip=False)
    project = df.CharFilter(field_name="project_id", strip=False)
    q = _Search("project__title", "project__client__company_name")

    class Meta:
        model = Invoice
        fields = ()


class _LeaveStatusFilter(df.CharFilter):
    def filter(self, qs, value):
        return qs if value == "all" else qs.filter(status=value)


class LeaveFilter(ManagerFilterSet):
    defaults = {"status": "pending"}
    status = _LeaveStatusFilter(strip=False)

    class Meta:
        model = LeaveRequest
        fields = ()


class FreelancerFilter(df.FilterSet):
    tier = df.CharFilter(strip=False)

    class Meta:
        model = FreelancerProfile
        fields = ()


class _QueueFilter(df.CharFilter):
    def filter(self, qs, value):
        return qs.filter(**QC_PENDING) if value == "pending" else qs


class DeliverableFilter(ManagerFilterSet):
    defaults = {"queue": "pending"}
    queue = _QueueFilter(strip=False)

    class Meta:
        model = DeliverableVersion
        fields = ()


class OpenRoleFilter(df.FilterSet):
    status = df.CharFilter(strip=False)

    class Meta:
        model = OpenRole
        fields = ()


class EquipmentBookingFilter(df.FilterSet):
    status = df.CharFilter(strip=False)
    equipment = df.NumberFilter(field_name="equipment_id")

    class Meta:
        model = EquipmentBooking
        fields = ()


class StudioBookingFilter(df.FilterSet):
    """?status=booked|cancelled (default: every booking), ?studio=<id>."""
    status = df.CharFilter(strip=False)
    studio = df.NumberFilter(field_name="studio_id")

    class Meta:
        model = StudioBooking
        fields = ()


class MaintenanceFilter(df.FilterSet):
    """?status=open (scheduled + in progress), scheduled, in_progress or completed; ?equipment=<id>."""
    status = df.CharFilter(method="by_status")
    equipment = df.NumberFilter(field_name="equipment_id")

    class Meta:
        model = MaintenanceLog
        fields = ()

    def by_status(self, qs, name, value):
        return qs.filter(status__in=OPEN_MAINTENANCE) if value == "open" else qs.filter(status=value)
