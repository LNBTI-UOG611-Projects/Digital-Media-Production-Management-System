import re
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from rest_framework import serializers

from apps.accounts.models import User
from apps.clients.models import Client, ClientContact

from .models import AddOn, Enquiry, Package, Quotation, QuotationItem


class _CatalogueSerializer(serializers.ModelSerializer):
    """Shared rules for packages and add-ons."""

    usage_count = serializers.SerializerMethodField(help_text="Quotation lines that use this item.")

    def get_usage_count(self, obj) -> int:
        annotated = getattr(obj, "usage_count", None)  # set by the viewset's list query
        return annotated if annotated is not None else obj.quotationitem_set.count()

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter a name.")
        clash = self.Meta.model.objects.filter(name__iexact=value, deleted_at__isnull=True)  # a deleted name can be reused
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        existing = clash.first()
        if existing:
            raise serializers.ValidationError(f"There is already a {self.Meta.model._meta.verbose_name} called \"{existing.name}\".")
        return value

    def validate_description(self, value):
        return value.strip()

    def validate(self, attrs):
        if self.instance is not None and self.instance.deleted_at:
            raise serializers.ValidationError({"detail": "This item is deleted. Restore it before changing it."})
        return attrs

    @staticmethod
    def _price(value):
        if value < Decimal("0"):
            raise serializers.ValidationError("The price cannot be negative.")
        return value


class PackageSerializer(_CatalogueSerializer):
    class Meta:
        model = Package
        fields = ("id", "name", "service_type", "description", "base_price", "revision_limit", "is_active",
                  "deleted_at", "usage_count", "created_at", "updated_at")
        read_only_fields = ("id", "deleted_at", "usage_count", "created_at", "updated_at")

    def validate_base_price(self, value):
        return self._price(value)

    def validate_revision_limit(self, value):
        if value > 20:
            raise serializers.ValidationError("Use 20 revisions or fewer.")
        return value


class AddOnSerializer(_CatalogueSerializer):
    class Meta:
        model = AddOn
        fields = ("id", "name", "description", "price", "is_active", "deleted_at", "usage_count", "created_at",
                  "updated_at")
        read_only_fields = ("id", "deleted_at", "usage_count", "created_at", "updated_at")

    def validate_price(self, value):
        return self._price(value)


# ---------------------------------------------------------------- enquiries

def _person(user):
    return user.get_full_name() or user.username


class EnquirySerializer(serializers.ModelSerializer):
    """One enquiry as the owner reviews it. Only internal_note can be written here: status changes go
    through EnquiryStatusSerializer so each one is checked and logged."""

    status_label = serializers.CharField(source="get_status_display", read_only=True)
    client = serializers.SerializerMethodField()
    contact = serializers.SerializerMethodField()
    reviewed_by = serializers.SerializerMethodField()
    quotation_count = serializers.SerializerMethodField()
    latest_quotation = serializers.SerializerMethodField()
    request_type_label = serializers.CharField(source="get_request_type_display", read_only=True)
    package = serializers.SerializerMethodField()
    addons = serializers.SerializerMethodField()

    class Meta:
        model = Enquiry
        
        fields = ("id", "client", "contact", "source", "request_type", "request_type_label", "package", "addons",
                  "service_type", "event_date", "budget", "details", "location", "reference_links", "status",
                  "status_label", "internal_note", "info_request", "decline_reason", "reviewed_by", "reviewed_at",
                  "quotation_count", "latest_quotation", "created_at", "updated_at")
        read_only_fields = tuple(f for f in fields if f != "internal_note")

    # contacts and quotations are prefetched by the viewset, so .all() does not query again
    def _contacts(self, obj):
        return list(obj.client.contacts.all())

    def get_client(self, obj):
        c = obj.client
        contacts = self._contacts(obj)
        name = c.company_name or (_person(contacts[0].user) if contacts else f"Client #{c.pk}")
        return {"id": c.pk, "name": name, "type": c.client_type, "loyalty_tier": c.loyalty_tier}

    def get_contact(self, obj):
        contacts = self._contacts(obj)
        if not contacts:
            return None
        u = contacts[0].user
        return {"name": _person(u), "email": u.email, "phone": u.phone, "position": contacts[0].position}

    def get_package(self, obj):
        p = obj.package
        return {"id": p.pk, "name": p.name, "base_price": str(p.base_price)} if p else None

    def get_addons(self, obj):  # prefetched by the viewset
        return [{"id": a.pk, "name": a.name, "price": str(a.price)} for a in obj.addons.all()]

    def get_reviewed_by(self, obj):
        return _person(obj.reviewed_by) if obj.reviewed_by else None

    def get_quotation_count(self, obj) -> int:
        return len(obj.quotations.all())

    def get_latest_quotation(self, obj):
        quotes = sorted(obj.quotations.all(), key=lambda q: (q.version, q.pk))
        if not quotes:
            return None
        q = quotes[-1]
        return {"id": q.pk, "version": q.version, "status": q.status, "total": str(q.total)}

    def validate_internal_note(self, value):
        return value.strip()


class EnquiryStatusSerializer(serializers.Serializer):
    """PATCH /api/enquiries/{id}/status/  body {status, reason?}"""

    # Where the owner can move an enquiry from each status. Quoted and accepted are set by quotations.
    MOVES = {
        Enquiry.Status.NEW: (Enquiry.Status.IN_REVIEW, Enquiry.Status.DECLINED),
        Enquiry.Status.IN_REVIEW: (Enquiry.Status.DECLINED,),
        Enquiry.Status.INFO_REQUESTED: (Enquiry.Status.IN_REVIEW, Enquiry.Status.DECLINED),
        Enquiry.Status.DECLINED: (Enquiry.Status.IN_REVIEW,),
    }

    status = serializers.ChoiceField(choices=Enquiry.Status.choices)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=2000)

    def validate(self, data):
        current = self.instance.status
        target = data["status"]
        if target == current:
            raise serializers.ValidationError({"status": f"This enquiry is already {self.instance.get_status_display().lower()}."})
        if target not in self.MOVES.get(current, ()):
            if current in (Enquiry.Status.QUOTED, Enquiry.Status.ACCEPTED):
                msg = f"This enquiry is {self.instance.get_status_display().lower()}, so its status follows its quotation."
            else:
                msg = (f"An enquiry that is {self.instance.get_status_display().lower()} cannot be moved to "
                       f"{Enquiry.Status(target).label.lower()}.")
            raise serializers.ValidationError({"status": msg})
        data["reason"] = data.get("reason", "").strip()
        if target == Enquiry.Status.DECLINED and not data["reason"]:
            raise serializers.ValidationError({"reason": "Tell the client why the enquiry is declined."})
        return data


class InfoRequestSerializer(serializers.Serializer):
    """POST /api/enquiries/{id}/request-info/  body {message}"""

    OPEN = (Enquiry.Status.NEW, Enquiry.Status.IN_REVIEW, Enquiry.Status.INFO_REQUESTED)

    message = serializers.CharField(max_length=2000)

    def validate_message(self, value):
        value = value.strip()
        if len(value) < 10:
            raise serializers.ValidationError("Write a question of at least 10 characters.")
        return value

    def validate(self, data):
        if self.instance.status not in self.OPEN:
            raise serializers.ValidationError(
                {"message": f"This enquiry is {self.instance.get_status_display().lower()}, so you cannot ask for more information."})
        return data


# ---------------------------------------------------------------- quotations

DEFAULT_VALID_DAYS = 14
EDITABLE = (Quotation.Status.DRAFT, Quotation.Status.PENDING_APPROVAL)


def discount_percent(subtotal: Decimal, discount: Decimal) -> float:
    return round(float(discount / subtotal * 100), 1) if subtotal else 0.0


class QuotationItemSerializer(serializers.ModelSerializer):
    kind = serializers.SerializerMethodField()
    name = serializers.SerializerMethodField()
    unit_price = serializers.SerializerMethodField()
    revision_limit = serializers.SerializerMethodField()

    class Meta:
        model = QuotationItem
        fields = ("id", "kind", "package", "addon", "name", "description", "quantity", "unit_price", "amount",
                  "revision_limit")

    def get_kind(self, obj):
        return "package" if obj.package_id else "addon" if obj.addon_id else "custom"

    def get_name(self, obj):
        return obj.package.name if obj.package_id else obj.addon.name if obj.addon_id else obj.description

    def get_unit_price(self, obj):
        return str((obj.amount / (obj.quantity or 1)).quantize(Decimal("0.01")))

    def get_revision_limit(self, obj):
        return obj.package.revision_limit if obj.package_id else None


class QuotationSerializer(serializers.ModelSerializer):
    """A quotation version as the owner sees it."""

    status_label = serializers.CharField(source="get_status_display", read_only=True)
    enquiry = serializers.SerializerMethodField()
    items = QuotationItemSerializer(many=True, read_only=True)
    subtotal = serializers.SerializerMethodField()
    discount_percent = serializers.SerializerMethodField()
    is_expired = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()

    class Meta:
        model = Quotation
        fields = ("id", "enquiry", "version", "status", "status_label", "is_expired", "can_edit", "items", "subtotal",
                  "discount", "discount_percent", "discount_reason", "total", "expiry", "notes", "created_by",
                  "sent_at", "responded_at", "created_at", "updated_at")

    def get_enquiry(self, obj):
        e = obj.enquiry
        contacts = list(e.client.contacts.all())
        name = e.client.company_name or (_person(contacts[0].user) if contacts else f"Client #{e.client_id}")
        return {"id": e.pk, "client_name": name, "service_type": e.service_type, "event_date": e.event_date,
                "budget": str(e.budget) if e.budget is not None else None, "status": e.status,
                "contact_email": contacts[0].user.email if contacts else None}

    def _subtotal(self, obj):
        return sum((i.amount for i in obj.items.all()), Decimal("0"))

    def get_subtotal(self, obj):
        return str(self._subtotal(obj).quantize(Decimal("0.01")))

    def get_discount_percent(self, obj) -> float:
        return discount_percent(self._subtotal(obj), obj.discount)

    def get_is_expired(self, obj) -> bool:
        return obj.status == Quotation.Status.SENT and obj.expiry is not None and obj.expiry < timezone.localdate()

    def get_can_edit(self, obj) -> bool:
        return obj.status in EDITABLE

    def get_created_by(self, obj):
        return _person(obj.created_by) if obj.created_by else None


class LineInputSerializer(serializers.Serializer):
    """One line sent by the builder: a package, an add-on, or a custom line (description + unit_price).
    Package and add-on lines always use the catalogue price; give a discount instead of changing it."""

    package = serializers.PrimaryKeyRelatedField(queryset=Package.objects.all(), required=False, allow_null=True)
    addon = serializers.PrimaryKeyRelatedField(queryset=AddOn.objects.all(), required=False, allow_null=True)
    description = serializers.CharField(required=False, allow_blank=True, max_length=255)
    quantity = serializers.IntegerField(min_value=1, max_value=99, default=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)

    def validate(self, data):
        package, addon = data.get("package"), data.get("addon")
        description = data.get("description", "").strip()
        if package and addon:
            raise serializers.ValidationError("A line is either a package or an add-on, not both.")
        item = package or addon
        if item:
            allowed = self.context.get("kept", set())  # archived items already on this quotation may stay
            if not item.is_active and (type(item).__name__, item.pk) not in allowed:
                raise serializers.ValidationError(f"\"{item.name}\" is archived and cannot be quoted.")
            price = item.base_price if package else item.price
        else:
            if not description:
                raise serializers.ValidationError("Give the custom line a description.")
            price = data.get("unit_price")
            if price is None:
                raise serializers.ValidationError("Give the custom line a price.")
            if price < 0:
                raise serializers.ValidationError("A price cannot be negative.")
        return {"package": package, "addon": addon, "description": description, "quantity": data["quantity"],
                "amount": price * data["quantity"]}


class QuotationWriteSerializer(serializers.ModelSerializer):
    """POST creates the next version as a draft; PATCH changes a draft (items, if sent, replace all lines)."""

    enquiry = serializers.PrimaryKeyRelatedField(queryset=Enquiry.objects.all())
    items = serializers.ListField(child=serializers.DictField(), allow_empty=False, write_only=True)
    expiry = serializers.DateField(required=False, allow_null=True)

    class Meta:
        model = Quotation
        fields = ("enquiry", "items", "discount", "discount_reason", "expiry", "notes")

    def _kept(self):
        if not self.instance:
            return set()
        return {("Package", i.package_id) for i in self.instance.items.all() if i.package_id} | \
               {("AddOn", i.addon_id) for i in self.instance.items.all() if i.addon_id}

    def validate_enquiry(self, enquiry):
        if self.instance and enquiry != self.instance.enquiry:
            raise serializers.ValidationError("A quotation cannot move to another enquiry.")
        if self.instance:
            return enquiry
        if enquiry.status in (Enquiry.Status.DECLINED, Enquiry.Status.ACCEPTED):
            raise serializers.ValidationError(
                f"This enquiry is {enquiry.get_status_display().lower()}, so it cannot get a new quotation.")
        open_draft = enquiry.quotations.filter(status__in=EDITABLE).first()
        if open_draft:
            raise serializers.ValidationError(
                f"Version {open_draft.version} of this quotation is still a draft. Edit that one instead.")
        return enquiry

    def validate_items(self, rows):
        lines, errors = [], []
        for row in rows:
            s = LineInputSerializer(data=row, context={"kept": self._kept()})
            if s.is_valid():
                lines.append(s.validated_data)
                errors.append({})
            else:
                errors.append(s.errors)
        if any(errors):
            # Report the first problem in words, so the builder can show it above the lines.
            first = next((i, e) for i, e in enumerate(errors) if e)
            msg = next(iter(first[1].values()))
            raise serializers.ValidationError(f"Line {first[0] + 1}: {msg[0] if isinstance(msg, list) else msg}")
        return lines

    def validate_discount_reason(self, value):
        return value.strip()

    def validate_notes(self, value):
        return value.strip()

    def validate_expiry(self, value):
        if value and value < timezone.localdate():
            raise serializers.ValidationError("The valid-until date cannot be in the past.")
        return value

    def validate(self, data):
        lines = data.get("items")
        subtotal = sum((l["amount"] for l in lines), Decimal("0")) if lines is not None else \
            sum((i.amount for i in self.instance.items.all()), Decimal("0"))
        discount = data.get("discount", self.instance.discount if self.instance else Decimal("0"))
        reason = data.get("discount_reason", self.instance.discount_reason if self.instance else "")
        if discount < 0:
            raise serializers.ValidationError({"discount": "The discount cannot be negative."})
        if discount > subtotal:
            raise serializers.ValidationError({"discount": "The discount cannot be more than the subtotal."})
        if discount > 0 and not reason:
            raise serializers.ValidationError({"discount_reason": "Say why you are giving a discount."})
        if discount == 0:
            data["discount_reason"] = ""
        data["_total"] = subtotal - discount
        return data

    @staticmethod
    def _save_lines(quotation, lines):
        quotation.items.all().delete()
        QuotationItem.objects.bulk_create(QuotationItem(quotation=quotation, **line) for line in lines)

    @transaction.atomic
    def create(self, data):
        lines, total = data.pop("items"), data.pop("_total")
        enquiry = data["enquiry"]
        last = enquiry.quotations.order_by("-version").first()
        data.setdefault("expiry", None)
        data["expiry"] = data["expiry"] or timezone.localdate() + timedelta(days=DEFAULT_VALID_DAYS)
        q = Quotation.objects.create(**data, version=(last.version + 1) if last else 1, total=total,
                                     created_by=self.context["request"].user)
        self._save_lines(q, lines)
        return q

    @transaction.atomic
    def update(self, q, data):
        lines, total = data.pop("items", None), data.pop("_total")
        data.pop("enquiry", None)
        for k, v in data.items():
            setattr(q, k, v)
        if not q.expiry:
            q.expiry = timezone.localdate() + timedelta(days=DEFAULT_VALID_DAYS)
        q.total = total
        q.status = Quotation.Status.DRAFT  # any change needs sending (and approving) again
        q.save()
        if lines is not None:
            self._save_lines(q, lines)
        return q


# ---------------------------------------------------------------- enquiries added by staff

class NewClientSerializer(serializers.Serializer):
    """A client the studio adds itself (a phone call or walk-in). Their account has no password until
    the owner sets one on the Users page, so they cannot sign in yet."""
    client_type = serializers.ChoiceField(choices=["individual", "company"], default="individual")
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    company_name = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    position = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")

    def validate_first_name(self, v):
        v = v.strip()
        if not v:
            raise serializers.ValidationError("Enter a first name.")
        return v

    def validate_email(self, v):
        v = v.strip().lower()
        if User.objects.filter(email__iexact=v).exists():
            raise serializers.ValidationError("Someone already uses this email. If they are a client, choose them "
                                              "from the client list instead.")
        return v

    def validate(self, data):
        data["company_name"] = data["company_name"].strip()
        if data["client_type"] == "company" and not data["company_name"]:
            raise serializers.ValidationError({"company_name": "A company needs a company name."})
        if data["client_type"] == "individual":
            data["company_name"] = ""
        return data

    @transaction.atomic
    def create(self, data):
        base = re.sub(r"[^A-Za-z0-9_.-]", "", data["email"].split("@")[0])[:24] or "client"
        username, n = base, 1
        while User.objects.filter(username__iexact=username).exists():
            n += 1
            username = f"{base}{n}"
        user = User(username=username, email=data["email"], first_name=data["first_name"],
                    last_name=data["last_name"].strip(), phone=data["phone"].strip(), role=User.Role.CLIENT)
        user.set_unusable_password()
        user.save()
        client = Client.objects.create(client_type=data["client_type"], company_name=data["company_name"])
        ClientContact.objects.create(client=client, user=user, position=data["position"].strip())
        return client


class StaffEnquirySerializer(serializers.Serializer):
    """POST /api/enquiries/  record a request the studio took itself, so it can be quoted.
    Give client (an existing client's id) or new_client (their details)."""
    client = serializers.PrimaryKeyRelatedField(queryset=Client.objects.all(), required=False, allow_null=True)
    new_client = NewClientSerializer(required=False, allow_null=True)
    service_type = serializers.ChoiceField(choices=Package.ServiceType.choices)
    event_date = serializers.DateField(required=False, allow_null=True)
    budget = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True, min_value=Decimal("0"))
    details = serializers.CharField(required=False, allow_blank=True, default="", max_length=5000)

    def validate_event_date(self, v):
        if v and v < timezone.localdate():
            raise serializers.ValidationError("The event date cannot be in the past.")
        return v

    def validate(self, data):
        has_client, has_new = data.get("client") is not None, data.get("new_client") is not None
        if has_client == has_new:
            raise serializers.ValidationError({"client": "Choose a client, or add a new one."})
        return data

    @transaction.atomic
    def create(self, data):
        if data.get("new_client") is not None:
            nc = NewClientSerializer(data=self.initial_data["new_client"])
            nc.is_valid(raise_exception=True)
            client = nc.save()
        else:
            client = data["client"]
        user = self.context["request"].user
        return Enquiry.objects.create(
            client=client, source="staff", service_type=data["service_type"], event_date=data.get("event_date"),
            budget=data.get("budget"), details=data.get("details", "").strip(),
            status=Enquiry.Status.IN_REVIEW, reviewed_by=user, reviewed_at=timezone.now())
