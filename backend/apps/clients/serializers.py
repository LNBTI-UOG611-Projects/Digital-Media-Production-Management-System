from decimal import Decimal

from django.utils import timezone
from rest_framework import serializers

from apps.deliverables.models import Deliverable
from apps.finance.models import Invoice
from apps.manager.services.money import balance_of, counts_as_paid, paid_on_invoice, pending_on_invoice
from apps.projects.models import Project
from apps.sales.models import AddOn, Enquiry, Package, Quotation

from .payments import can_client_pay, payable_amount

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
    """paid counts recorded, verified payments less refunds (the Manager billing rule); pending is bank slips still
    waiting to be checked; payable is what the client can still send now."""
    project_title = serializers.CharField(source="project.title", read_only=True)
    paid = serializers.SerializerMethodField()
    balance = serializers.SerializerMethodField()
    pending = serializers.SerializerMethodField()
    payable = serializers.SerializerMethodField()
    can_pay = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields = ["id", "type", "project", "project_title", "amount", "paid", "balance", "pending", "payable", "can_pay",
                  "due_date", "status", "created_at"]

    def get_paid(self, obj):
        return money(paid_on_invoice(obj))

    def get_balance(self, obj):
        return money(balance_of(obj))

    def get_pending(self, obj):
        return money(pending_on_invoice(obj))

    def get_payable(self, obj):
        return money(payable_amount(obj))

    def get_can_pay(self, obj):
        return can_client_pay(obj)


def payment_state(p):
    if p.status == "rejected":
        return "rejected"
    return "confirmed" if counts_as_paid(p) else "awaiting_confirmation"


class ClientInvoiceDetailSerializer(ClientInvoiceSerializer):
    """One invoice with its lines, payments (voided ones left out) and who it is billed to, for viewing and printing."""
    items = serializers.SerializerMethodField()
    payments = serializers.SerializerMethodField()
    bill_to = serializers.SerializerMethodField()

    class Meta(ClientInvoiceSerializer.Meta):
        fields = ClientInvoiceSerializer.Meta.fields + ["items", "payments", "bill_to"]

    def get_items(self, obj):
        return [{"id": i.id, "description": i.description, "quantity": money(i.quantity), "unit_price": money(i.unit_price),
                 "amount": money(i.amount)} for i in obj.items.all()]

    def get_payments(self, obj):
        return [
            {"id": p.id, "amount": money(p.amount), "method": p.method, "paid_on": p.paid_on, "reference": p.reference,
             "slip_link": p.slip_link or "", "state": payment_state(p), "note": p.void_reason if p.status == "rejected" else "",
             "refunded": money(p.refund.amount) if getattr(p, "refund", None) else None, "created_at": p.created_at}
            for p in sorted(obj.payments.all(), key=lambda p: (p.created_at, p.id))
            if p.status != "void"
        ]

    def get_bill_to(self, obj):
        client = obj.project.client
        return {"name": client.display_name, "address": client.address}


# ---- Requests (enquiries) -------------------------------------------------------

class ClientEnquirySerializer(serializers.Serializer):
    """POST /api/client/enquiries/  a booking, quotation request or general question from the client portal.

    A general question needs only service_type and message. Bookings and quotation requests need a package, a project
    title and a brief; a booking also needs a date that has not passed.
    """
    request_type = serializers.ChoiceField(choices=Enquiry.RequestType.choices)
    service_type = serializers.CharField(max_length=100)
    package = serializers.PrimaryKeyRelatedField(queryset=Package.objects.filter(is_active=True), required=False, allow_null=True,
                                                 error_messages={"does_not_exist": "That package is no longer offered. Please choose another."})
    addons = serializers.PrimaryKeyRelatedField(queryset=AddOn.objects.filter(is_active=True), many=True, required=False,
                                                error_messages={"does_not_exist": "One of the add-ons is no longer offered."})
    title = serializers.CharField(max_length=200, required=False, allow_blank=True)
    brief = serializers.CharField(max_length=4000, required=False, allow_blank=True)
    audience = serializers.CharField(max_length=500, required=False, allow_blank=True)
    tone = serializers.CharField(max_length=500, required=False, allow_blank=True)
    languages = serializers.CharField(max_length=200, required=False, allow_blank=True)
    location = serializers.CharField(max_length=255, required=False, allow_blank=True)
    event_date = serializers.DateField(required=False, allow_null=True)
    budget = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0"), required=False, allow_null=True)
    reference_links = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    message = serializers.CharField(max_length=4000, required=False, allow_blank=True)

    def validate_reference_links(self, value):
        links = [line.strip() for line in value.splitlines() if line.strip()]
        bad = [link for link in links if not link.lower().startswith(("http://", "https://"))]
        if bad:
            raise serializers.ValidationError("Enter full links starting with https://, one per line.")
        return "\n".join(links)

    def validate(self, data):
        kind = data["request_type"]
        errors = {}
        if kind == Enquiry.RequestType.INQUIRY:
            if len(data.get("message", "").strip()) < 10:
                errors["message"] = "Please write your question (at least 10 characters)."
        else:
            if not data.get("package"):
                errors["package"] = "Choose a package."
            elif data["package"].service_type != data["service_type"]:
                errors["package"] = f"That package is for {data['package'].service_type}. Choose a {data['service_type']} package."
            if not data.get("title", "").strip():
                errors["title"] = "Give your project a short name."
            if len(data.get("brief", "").strip()) < 20:
                errors["brief"] = "Tell us a little more (at least 20 characters)."
            if kind == Enquiry.RequestType.BOOKING and not data.get("event_date"):
                errors["event_date"] = "Choose a preferred date."
        if data.get("event_date") and data["event_date"] < timezone.localdate():
            errors["event_date"] = "This date has already passed."
        if errors:
            raise serializers.ValidationError(errors)
        return data

    @staticmethod
    def details_text(data):
        """The request in one readable text, for the team's review screen."""
        if data["request_type"] == Enquiry.RequestType.INQUIRY:
            return data["message"].strip()
        lines = [data["title"].strip(), "", data["brief"].strip()]
        extra = [("Audience", data.get("audience")), ("Tone", data.get("tone")), ("Languages", data.get("languages"))]
        extra = [f"{name}: {value.strip()}" for name, value in extra if value and value.strip()]
        if extra:
            lines += [""] + extra
        package, addons = data.get("package"), data.get("addons") or []
        if package:
            estimate = package.base_price + sum((a.price for a in addons), Decimal(0))
            chosen = f"Package: {package.name} (LKR {package.base_price:,.2f})"
            if addons:
                chosen += " + " + ", ".join(f"{a.name} (LKR {a.price:,.2f})" for a in addons)
            lines += ["", chosen, f"Estimate: LKR {estimate:,.2f}"]
        if data.get("message", "").strip():
            lines += ["", f"Note: {data['message'].strip()}"]
        return "\n".join(lines)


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
