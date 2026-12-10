from decimal import Decimal

from rest_framework import serializers

from apps.deliverables.models import Deliverable
from apps.finance.models import Invoice
from apps.projects.models import Project
from apps.sales.models import Quotation

DEFAULT_REVISION_LIMIT = 2
CLIENT_VISIBLE = "client_visible"


def revision_limit(project):
    """Revision rounds included in the project's package (from its accepted quotation)."""
    quotation = project.quotation
    if quotation:
        for item in quotation.items.all():
            if item.package_id:
                return item.package.revision_limit
    return DEFAULT_REVISION_LIMIT


def package_name(project):
    quotation = project.quotation
    if quotation:
        for item in quotation.items.all():
            if item.package_id:
                return item.package.name
    return None


def money(value):
    """Amounts go out as text with 2 decimals, like DRF's DecimalField ("1500.00")."""
    return f"{Decimal(value):.2f}"


def person(user):
    return user.get_full_name() or user.username


# ---- Projects ---------------------------------------------------------------------

class ProjectListSerializer(serializers.ModelSerializer):
    package = serializers.SerializerMethodField()

    class Meta:
        model = Project
        fields = ["id", "title", "stage", "start_date", "end_date", "package"]

    def get_package(self, obj):
        return package_name(obj)


class ClientDeliverableSerializer(serializers.ModelSerializer):
    """A deliverable as the client sees it: only versions the team has made visible to the client."""

    latest_version = serializers.SerializerMethodField()
    revisions_used = serializers.SerializerMethodField()
    can_respond = serializers.SerializerMethodField()

    class Meta:
        model = Deliverable
        fields = ["id", "name", "type", "status", "latest_version", "revisions_used", "can_respond"]

    def _visible(self, obj):
        versions = sorted(obj.versions.all(), key=lambda v: v.version_no)
        latest = versions[-1] if versions else None
        return latest if latest and latest.visibility == CLIENT_VISIBLE else None

    def get_latest_version(self, obj):
        v = self._visible(obj)
        if v is None:
            return None
        return {"version_no": v.version_no, "proof_link": v.proof_link, "final_link": v.final_link, "created_at": v.created_at}

    def get_revisions_used(self, obj):
        return sum(len(v.revision_requests.all()) for v in obj.versions.all())

    def get_can_respond(self, obj):
        return obj.status == "in_review" and self._visible(obj) is not None


class ProjectDetailSerializer(ProjectListSerializer):
    revision_limit = serializers.SerializerMethodField()
    deliverables = ClientDeliverableSerializer(many=True, read_only=True)
    crew = serializers.SerializerMethodField()
    updates = serializers.SerializerMethodField()
    can_rate = serializers.SerializerMethodField()

    class Meta(ProjectListSerializer.Meta):
        fields = ProjectListSerializer.Meta.fields + ["revision_limit", "deliverables", "crew", "updates", "can_rate"]

    def get_revision_limit(self, obj):
        return revision_limit(obj)

    def get_can_rate(self, obj):
        return obj.stage in RATEABLE_STAGES

    def get_crew(self, obj):
        me = self.context["request"].user
        crew = []
        for role in obj.roles.all():
            for a in role.assignments.all():
                if a.status in ("cancelled", "declined"):
                    continue
                mine = next((r for r in a.ratings.all() if r.rater_id == me.id), None)
                crew.append({
                    "assignment_id": a.id,
                    "name": person(a.user),
                    "role_type": role.role_type,
                    "my_rating": int(mine.overall) if mine else None,
                })
        return crew

    def get_updates(self, obj):
        comments = sorted((c for c in obj.comments.all() if c.client_visible), key=lambda c: c.created_at, reverse=True)
        return [{"id": c.id, "body": c.body, "author": person(c.author), "created_at": c.created_at} for c in comments]


RATEABLE_STAGES = ("review", "delivered", "paid", "closed")


# ---- Quotations ------------------------------------------------------------------

class ClientQuotationSerializer(serializers.ModelSerializer):
    service_type = serializers.CharField(source="enquiry.service_type", read_only=True)
    items = serializers.SerializerMethodField()

    class Meta:
        model = Quotation
        fields = ["id", "version", "status", "expiry", "total", "service_type", "items", "created_at"]

    def get_items(self, obj):
        rows = []
        for item in obj.items.all():
            name = item.package.name if item.package_id else item.addon.name if item.addon_id else "Custom item"
            kind = "package" if item.package_id else "addon" if item.addon_id else "custom"
            rows.append({"id": item.id, "name": name, "kind": kind, "amount": money(item.amount)})
        return rows


class QuotationResponseSerializer(serializers.Serializer):
    response = serializers.ChoiceField(choices=["accepted", "rejected"])
    reason = serializers.CharField(required=False, allow_blank=True, max_length=1000)


# ---- Invoices --------------------------------------------------------------------

class ClientInvoiceSerializer(serializers.ModelSerializer):
    project_title = serializers.CharField(source="project.title", read_only=True)
    paid = serializers.SerializerMethodField()
    balance = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields = ["id", "type", "project", "project_title", "amount", "paid", "balance", "due_date", "status", "created_at"]

    @staticmethod
    def _paid(obj):
        return sum((p.amount for p in obj.payments.all() if p.verified), start=Decimal(0))

    def get_paid(self, obj):
        return money(self._paid(obj))

    def get_balance(self, obj):
        return money(max(obj.amount - self._paid(obj), Decimal(0)))


# ---- Actions ---------------------------------------------------------------------

class ChangeRequestSerializer(serializers.Serializer):
    comment = serializers.CharField(min_length=10, max_length=2000, error_messages={"min_length": "Please describe the changes (at least 10 characters)."})
    time_stamp = serializers.CharField(required=False, allow_blank=True, max_length=20)


class RatingInputSerializer(serializers.Serializer):
    overall = serializers.IntegerField(min_value=1, max_value=5)
    comment = serializers.CharField(required=False, allow_blank=True, max_length=1000)


class ChatInputSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=1000, trim_whitespace=True)
    session = serializers.IntegerField(required=False)
