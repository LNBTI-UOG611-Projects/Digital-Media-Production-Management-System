from datetime import timedelta

from django.db import transaction
from django.db.models import Count, F, Prefetch, Q
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response

from apps.reports import audit
from core.permissions import IsOwner, IsOwnerOrManager

from apps.clients.models import Client, ClientContact
from apps.accounts.models import User
from core.notify import notify
from apps.projects.models import Project
from apps.reports.models import AuditLog

from .models import AddOn, Enquiry, Package, Quotation, QuotationItem
from .serializers import (EDITABLE, AddOnSerializer, EnquirySerializer, EnquiryStatusSerializer,
                          InfoRequestSerializer, PackageSerializer, QuotationSerializer, QuotationWriteSerializer,
                          StaffEnquirySerializer, discount_percent, DEFAULT_VALID_DAYS)

TRUE = ("1", "true", "yes")


class _CatalogueViewSet(viewsets.ModelViewSet):
    """Owner manages the catalogue; the manager may only read it.

    GET    list      ?status=active|archived|deleted  ?active=true|false  ?search=<text>
                     Without a filter every item is listed, deleted ones last with deleted_at set.
    POST   create
    PATCH  update    (PUT is not offered; send only the fields that change). Refused for a deleted item.
    DELETE destroy   Marks the item deleted (deleted_at, is_active=false); the row stays so it can be shown
                     and restored, and quotations that already use it keep it.
    POST   {id}/restore/   Brings a deleted item back as active.
    """
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    entity = ""
    usage_relation = "quotationitem"

    def get_permissions(self):
        return [IsOwnerOrManager()] if self.request.method in ("GET", "HEAD", "OPTIONS") else [IsOwner()]

    def get_queryset(self):
        qs = (self.queryset.annotate(usage_count=Count(self.usage_relation))
              .order_by(F("deleted_at").desc(nulls_first=True), "-is_active", *self.ordering))
        state = self.request.query_params.get("status", "").strip().lower()
        if state == "active":
            qs = qs.filter(is_active=True, deleted_at__isnull=True)
        elif state == "archived":
            qs = qs.filter(is_active=False, deleted_at__isnull=True)
        elif state == "deleted":
            qs = qs.filter(deleted_at__isnull=False)
        active = self.request.query_params.get("active")
        if active is not None:
            qs = qs.filter(is_active=active.lower() in TRUE)
        search = self.request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(name__icontains=search)
        return qs

    def _label(self, obj):
        return f"{self.entity} '{obj.name}' (#{obj.pk})"

    def perform_create(self, serializer):
        obj = serializer.save()
        audit.record(self.request.user, f"created {self._label(obj)}", self.entity)

    def perform_update(self, serializer):
        before = serializer.instance.is_active
        obj = serializer.save()
        verb = "updated"
        if before != obj.is_active:
            verb = "restored" if obj.is_active else "archived"
        audit.record(self.request.user, f"{verb} {self._label(obj)}", self.entity)

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        if obj.deleted_at is None:
            obj.deleted_at = timezone.now()
            obj.is_active = False
            obj.save(update_fields=["deleted_at", "is_active", "updated_at"])
            audit.record(request.user, f"deleted {self._label(obj)}", self.entity)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    def restore(self, request, pk=None):
        obj = self.get_object()
        if obj.deleted_at is None:
            return Response({"detail": f"This {self.entity} is not deleted."}, status=status.HTTP_409_CONFLICT)
        clash = (type(obj).objects.filter(name__iexact=obj.name, deleted_at__isnull=True).exclude(pk=obj.pk).first())
        if clash:
            return Response({"detail": f"Another {self.entity} is already called \"{clash.name}\". "
                                       f"Rename that one first, then restore this."},
                            status=status.HTTP_409_CONFLICT)
        obj.deleted_at = None
        obj.is_active = True
        obj.save(update_fields=["deleted_at", "is_active", "updated_at"])
        audit.record(request.user, f"restored deleted {self._label(obj)}", self.entity)
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data)


class PackageViewSet(_CatalogueViewSet):
    queryset = Package.objects.all()
    serializer_class = PackageSerializer
    entity = "package"
    ordering = ("service_type", "base_price", "name")

    def get_queryset(self):
        qs = super().get_queryset()
        service = self.request.query_params.get("service_type")
        return qs.filter(service_type=service) if service else qs


class AddOnViewSet(_CatalogueViewSet):
    queryset = AddOn.objects.all()
    serializer_class = AddOnSerializer
    entity = "add-on"
    ordering = ("name",)


@api_view(["GET"])
@permission_classes([IsOwnerOrManager])
def service_types(request):
    """GET /api/service-types/  the services a package can belong to."""
    return Response([{"value": v, "label": label} for v, label in Package.ServiceType.choices])


class EnquiryViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin,
                     viewsets.GenericViewSet):
    """Enquiry review. The owner and the manager both accept or decline requests (status); the rest is the owner's.

    GET   /api/enquiries/                 ?status=new,in_review  ?service_type=  ?search=
    GET   /api/enquiries/counts/          how many enquiries are in each status
    GET   /api/enquiries/{id}/            one enquiry, with its quotations, matching packages, other work that day
                                          and its history
    POST  /api/enquiries/                 {client | new_client:{...}, service_type, event_date, budget, details}
                                          a request taken by phone or in person; starts in review, ready to quote
    GET   /api/enquiries/clients/         every client, for choosing one when adding an enquiry
    PATCH /api/enquiries/{id}/            {internal_note}
    PATCH /api/enquiries/{id}/status/     {status, reason}  accept (new -> in_review), decline (reason required) or
                                          reopen. Owner or manager; the client is told when it is accepted or declined.
    POST  /api/enquiries/{id}/request-info/ {message}       ask the client a question; they are notified
    """
    serializer_class = EnquirySerializer
    http_method_names = ["get", "post", "patch", "head", "options"]
    OPEN = (Enquiry.Status.NEW, Enquiry.Status.IN_REVIEW, Enquiry.Status.INFO_REQUESTED)

    def get_permissions(self):
        # The manager runs bookings: they accept, decline, ask the client and quote without waiting for the owner.
        if self.request.method in ("GET", "HEAD", "OPTIONS") or self.action in ("status", "request_info"):
            return [IsOwnerOrManager()]
        return [IsOwner()]

    def get_queryset(self):
        qs = (Enquiry.objects.select_related("client", "reviewed_by", "package")
              .prefetch_related("addons")
              .prefetch_related(Prefetch("client__contacts", ClientContact.objects.select_related("user").order_by("id")),
                                "quotations")
              .order_by("-created_at", "-id"))
        if self.action != "list":
            return qs
        params = self.request.query_params
        statuses = [x for x in params.get("status", "").split(",") if x]
        if statuses:
            qs = qs.filter(status__in=statuses)
        if params.get("service_type"):
            qs = qs.filter(service_type=params["service_type"])
        search = params.get("search", "").strip()
        if search:
            match = (Q(details__icontains=search) | Q(client__company_name__icontains=search)
                     | Q(client__contacts__user__first_name__icontains=search)
                     | Q(client__contacts__user__last_name__icontains=search)
                     | Q(client__contacts__user__email__icontains=search))
            if search.lstrip("#").isdigit():
                match |= Q(pk=int(search.lstrip("#")))
            qs = qs.filter(match).distinct()
        return qs

    def retrieve(self, request, *args, **kwargs):
        enquiry = self.get_object()
        data = self.get_serializer(enquiry).data
        data["quotations"] = [
            {"id": q.pk, "version": q.version, "status": q.status, "total": str(q.total), "expiry": q.expiry,
             "created_at": q.created_at}
            for q in sorted(enquiry.quotations.all(), key=lambda q: (-q.version, -q.pk))
        ]
        data["packages"] = [
            {"id": p.pk, "name": p.name, "base_price": str(p.base_price), "revision_limit": p.revision_limit,
             "within_budget": enquiry.budget is None or p.base_price <= enquiry.budget}
            for p in Package.objects.filter(service_type=enquiry.service_type, is_active=True).order_by("base_price")
        ]
        data["same_day_projects"] = [] if not enquiry.event_date else [
            {"id": p.pk, "title": p.title, "stage": p.get_stage_display()}
            for p in Project.objects.filter(start_date__lte=enquiry.event_date)
                                    .filter(Q(end_date__gte=enquiry.event_date) | Q(end_date__isnull=True, start_date=enquiry.event_date))
                                    .exclude(stage=Project.Stage.CLOSED).order_by("start_date")[:10]
        ]
        data["other_enquiries"] = Enquiry.objects.filter(client=enquiry.client).exclude(pk=enquiry.pk).count()
        data["history"] = [
            {"at": a.at_time, "by": (a.user.get_full_name() or a.user.username) if a.user else "System", "action": a.action}
            for a in AuditLog.objects.filter(entity__in=("enquiry", "quotation"), action__contains=f"enquiry #{enquiry.pk}:")
                                     .select_related("user").order_by("-at_time", "-id")[:50]
        ]
        return Response(data)

    @action(detail=False)
    def counts(self, request):
        rows = dict(Enquiry.objects.values_list("status").annotate(n=Count("id")))
        counts = {value: rows.get(value, 0) for value, _ in Enquiry.Status.choices}
        counts["open"] = sum(counts[s] for s in self.OPEN)
        counts["all"] = sum(rows.values())
        return Response(counts)

    @action(detail=False)
    def clients(self, request):
        out = []
        for c in Client.objects.prefetch_related(Prefetch("contacts", ClientContact.objects.select_related("user").order_by("id"))):
            contact = next(iter(c.contacts.all()), None)
            person = (contact.user.get_full_name() or contact.user.username) if contact else ""
            out.append({"id": c.pk, "name": c.company_name or person or f"Client #{c.pk}", "type": c.client_type,
                        "contact": person, "email": contact.user.email if contact else ""})
        return Response(sorted(out, key=lambda r: r["name"].lower()))

    # ---- writes (owner only)

    def create(self, request, *args, **kwargs):
        s = StaffEnquirySerializer(data=request.data, context={"request": request})
        s.is_valid(raise_exception=True)
        enquiry = s.save()
        self._log(enquiry, "added (taken by staff)")
        enquiry = self.get_queryset().get(pk=enquiry.pk)
        return Response(self.get_serializer(enquiry).data, status=status.HTTP_201_CREATED)

    def _log(self, enquiry, text):
        audit.record(self.request.user, f"{text} enquiry #{enquiry.pk}: {enquiry.service_type} for {enquiry.client}",
                     "enquiry")

    def _tell_client(self, enquiry, message, title):
        notify([c.user for c in enquiry.client.contacts.select_related("user")], message, title=title, kind="enquiry", link="/client")

    def _tell_team(self, enquiry, message, title, kind):
        """Tell the other owners and managers what happened to a request, each with a link to their own page for it.
        Managers land on Bookings, where they quote it or turn it into a project."""
        for role, base in (("owner", "/owner/enquiries"), ("manager", "/manager/bookings")):
            staff = User.objects.filter(role=role, is_active=True).exclude(pk=self.request.user.pk)
            notify(staff, message, title=title, kind=kind, link=f"{base}?id={enquiry.pk}")

    def _actor(self):
        return self.request.user.get_full_name() or self.request.user.username

    def _about(self, enquiry):
        """e.g. "Ceylon Tea's booking request for Photography (#12)" """
        return (f"{enquiry.client.display_name}'s {enquiry.get_request_type_display().lower()} "
                f"for {enquiry.service_type} (#{enquiry.pk})")

    def _reviewed(self, enquiry):
        enquiry.reviewed_by = self.request.user
        enquiry.reviewed_at = timezone.now()

    def perform_update(self, serializer):
        enquiry = serializer.save()
        self._log(enquiry, "updated the note on")

    @action(detail=True, methods=["patch"])
    @transaction.atomic
    def status(self, request, pk=None):
        self.get_object()  # 404 / permission checks
        # Locked, so an owner and a manager answering the same request at once cannot both act on it.
        enquiry = Enquiry.objects.select_for_update().select_related("client").get(pk=pk)
        s = EnquiryStatusSerializer(enquiry, data=request.data)
        s.is_valid(raise_exception=True)
        target, reason = s.validated_data["status"], s.validated_data["reason"]
        was = enquiry.status
        enquiry.status = target
        self._reviewed(enquiry)
        if target == Enquiry.Status.DECLINED:
            enquiry.decline_reason = reason
            self._tell_client(enquiry, f"We are sorry, we cannot take on your {enquiry.service_type.lower()} enquiry "
                                       f"(#{enquiry.pk}). {reason}", title="Request declined")
            self._tell_team(enquiry, f"{self._actor()} declined {self._about(enquiry)}: {reason}",
                            "Request declined", "enquiry_declined")
            self._log(enquiry, "declined")
        elif was == Enquiry.Status.DECLINED:
            enquiry.decline_reason = ""
            self._log(enquiry, "reopened")
        elif was == Enquiry.Status.INFO_REQUESTED:
            self._log(enquiry, "resumed review of")
        elif was == Enquiry.Status.NEW:
            what = enquiry.get_request_type_display().lower()
            self._tell_client(enquiry, f"Good news: we have accepted your {what} for {enquiry.service_type.lower()} "
                                       f"(#{enquiry.pk}). We will send you a quotation shortly.",
                              title="Request accepted")
            self._tell_team(enquiry, f"{self._actor()} accepted {self._about(enquiry)}. It is ready to quote.",
                            "Request accepted", "enquiry_accepted")
            self._log(enquiry, "accepted")
        else:
            self._log(enquiry, "started review of")
        enquiry.save()
        return Response(self.get_serializer(self.get_queryset().get(pk=enquiry.pk)).data)

    @action(detail=True, methods=["post"], url_path="request-info")
    @transaction.atomic
    def request_info(self, request, pk=None):
        enquiry = self.get_object()
        s = InfoRequestSerializer(enquiry, data=request.data)
        s.is_valid(raise_exception=True)
        message = s.validated_data["message"]
        enquiry.status = Enquiry.Status.INFO_REQUESTED
        enquiry.info_request = message
        self._reviewed(enquiry)
        enquiry.save()
        self._tell_client(enquiry, f"We need a little more information about your {enquiry.service_type.lower()} "
                                   f"enquiry (#{enquiry.pk}): {message}", title="More information needed")
        self._tell_team(enquiry, f"{self._actor()} asked the client for more information on {self._about(enquiry)}: {message}",
                        "Waiting for the client", "enquiry_info_requested")
        self._log(enquiry, "asked the client for more information on")
        return Response(self.get_serializer(self.get_queryset().get(pk=enquiry.pk)).data)


# ---------------------------------------------------------------- quotations

# A manager's discount above this share of the subtotal waits for the owner's approval before it is sent.
APPROVAL_DISCOUNT_PERCENT = 10


class QuotationViewSet(viewsets.ModelViewSet):
    """Quotation builder with versions. Owner and manager build quotations; only the owner approves.

    GET    /api/quotations/                    ?status=draft,sent  ?enquiry=<id>  ?search=<client or #enquiry>
    GET    /api/quotations/{id}/               one version, with every version of the same enquiry
    POST   /api/quotations/                    {enquiry, items:[{package}|{addon}|{description, unit_price}, quantity],
                                                discount, discount_reason, expiry, notes}  -> next version, as a draft
    PATCH  /api/quotations/{id}/               change a draft (or one awaiting approval, which makes it a draft again)
    DELETE /api/quotations/{id}/               drafts only
    POST   /api/quotations/{id}/send/          send to the client (a manager's big discount waits for approval)
    POST   /api/quotations/{id}/approve/       owner: approve the discount and send
    POST   /api/quotations/{id}/revise/        copy a sent/rejected version into a new draft version
    POST   /api/quotations/{id}/respond/       {response: accepted|rejected}  record the client's answer
    """
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_permissions(self):
        return [IsOwner()] if self.action == "approve" else [IsOwnerOrManager()]

    def get_serializer_class(self):
        return QuotationWriteSerializer if self.action in ("create", "partial_update") else QuotationSerializer

    def get_queryset(self):
        qs = (Quotation.objects.select_related("enquiry__client", "created_by")
              .prefetch_related(Prefetch("enquiry__client__contacts",
                                         ClientContact.objects.select_related("user").order_by("id")),
                                Prefetch("items", QuotationItem.objects.select_related("package", "addon")))
              .order_by("-updated_at", "-id"))
        if self.action != "list":
            return qs
        params = self.request.query_params
        statuses = [x for x in params.get("status", "").split(",") if x]
        if statuses:
            qs = qs.filter(status__in=statuses)
        if params.get("enquiry", "").isdigit():
            qs = qs.filter(enquiry_id=int(params["enquiry"]))
        search = params.get("search", "").strip().lstrip("#")
        if search:
            match = (Q(enquiry__client__company_name__icontains=search)
                     | Q(enquiry__client__contacts__user__first_name__icontains=search)
                     | Q(enquiry__client__contacts__user__last_name__icontains=search))
            if search.isdigit():
                match |= Q(enquiry_id=int(search))
            qs = qs.filter(match).distinct()
        return qs

    def _out(self, q, code=status.HTTP_200_OK):
        return Response(QuotationSerializer(self.get_queryset().get(pk=q.pk)).data, status=code)

    def _log(self, q, verb, extra=""):
        audit.record(self.request.user, f"{verb} quotation v{q.version}{extra} for enquiry #{q.enquiry_id}: "
                                        f"{q.enquiry.service_type} for {q.enquiry.client}", "quotation")

    def _refuse(self, message):
        return Response({"detail": message}, status=status.HTTP_409_CONFLICT)

    def retrieve(self, request, *args, **kwargs):
        q = self.get_object()
        data = QuotationSerializer(q).data
        data["versions"] = [
            {"id": v.pk, "version": v.version, "status": v.status, "status_label": v.get_status_display(),
             "total": str(v.total), "created_at": v.created_at}
            for v in Quotation.objects.filter(enquiry=q.enquiry).order_by("-version")
        ]
        return Response(data)

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        s = QuotationWriteSerializer(data=request.data, context={"request": request})
        s.is_valid(raise_exception=True)
        q = s.save()
        self._log(q, "drafted")
        return self._out(q, status.HTTP_201_CREATED)

    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        q = self.get_object()
        if q.status not in EDITABLE:
            return self._refuse(f"Version {q.version} has been {q.get_status_display().lower()}, so it cannot be "
                                "changed. Make a new version instead.")
        s = QuotationWriteSerializer(q, data={**request.data, "enquiry": q.enquiry_id}, partial=True,
                                     context={"request": request})
        s.is_valid(raise_exception=True)
        s.save()
        self._log(q, "updated")
        return self._out(q)

    def destroy(self, request, *args, **kwargs):
        q = self.get_object()
        if q.status not in EDITABLE:
            return self._refuse("Only a draft can be deleted. Sent quotations are kept as a record.")
        self._log(q, "deleted draft")
        q.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    # ---- sending and approval

    def _deliver(self, q):
        """Send a quotation: earlier sent versions are replaced, the enquiry becomes quoted, the client is told."""
        now = timezone.now()
        Quotation.objects.filter(enquiry=q.enquiry, status=Quotation.Status.SENT).exclude(pk=q.pk) \
            .update(status=Quotation.Status.SUPERSEDED, updated_at=now)
        q.status, q.sent_at = Quotation.Status.SENT, now
        q.save(update_fields=["status", "sent_at", "updated_at"])
        e = q.enquiry
        if e.status != Enquiry.Status.QUOTED:
            e.status = Enquiry.Status.QUOTED
            e.save(update_fields=["status", "updated_at"])
        expiry = q.expiry.strftime("%d %b %Y") if q.expiry else "further notice"
        notify([c.user for c in e.client.contacts.select_related("user")],
               f"Your quotation for {e.service_type.lower()} (enquiry #{e.pk}) is ready: LKR {q.total:,.2f}, valid until {expiry}.",
               title="Quotation ready", kind="quotation_ready", link="/client/quotations")

    def _can_send(self, q):
        if not q.items.exists():
            return "Add at least one line before sending."
        if q.expiry and q.expiry < timezone.localdate():
            return "The valid-until date has passed. Change it before sending."
        if q.enquiry.status in (Enquiry.Status.DECLINED, Enquiry.Status.ACCEPTED):
            return f"The enquiry is {q.enquiry.get_status_display().lower()}, so this quotation cannot be sent."
        return None

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def send(self, request, pk=None):
        q = self.get_object()
        if q.status != Quotation.Status.DRAFT:
            return self._refuse(f"Version {q.version} is {q.get_status_display().lower()}, not a draft.")
        problem = self._can_send(q)
        if problem:
            return self._refuse(problem)
        subtotal = sum((i.amount for i in q.items.all()), 0)
        if request.user.role != "owner" and discount_percent(subtotal, q.discount) > APPROVAL_DISCOUNT_PERCENT:
            q.status = Quotation.Status.PENDING_APPROVAL
            q.save(update_fields=["status", "updated_at"])
            self._log(q, "asked approval for")
            return self._out(q)
        self._deliver(q)
        self._log(q, "sent")
        return self._out(q)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def approve(self, request, pk=None):
        q = self.get_object()
        if q.status != Quotation.Status.PENDING_APPROVAL:
            return self._refuse("This quotation is not waiting for approval.")
        problem = self._can_send(q)
        if problem:
            return self._refuse(problem)
        self._deliver(q)
        self._log(q, "approved and sent")
        return self._out(q)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def revise(self, request, pk=None):
        q = self.get_object()
        open_draft = Quotation.objects.filter(enquiry=q.enquiry, status__in=EDITABLE).first()
        if open_draft:
            return Response({"detail": f"Version {open_draft.version} is already a draft. Edit that one instead.",
                             "draft_id": open_draft.pk}, status=status.HTTP_409_CONFLICT)
        if q.enquiry.status in (Enquiry.Status.DECLINED, Enquiry.Status.ACCEPTED):
            return self._refuse(f"The enquiry is {q.enquiry.get_status_display().lower()}, so it cannot get a new version.")
        last = Quotation.objects.filter(enquiry=q.enquiry).order_by("-version").first()
        expiry = q.expiry if q.expiry and q.expiry >= timezone.localdate() else None
        new = Quotation.objects.create(
            enquiry=q.enquiry, version=last.version + 1, discount=q.discount, discount_reason=q.discount_reason,
            notes=q.notes, total=q.total, created_by=request.user,
            expiry=expiry or timezone.localdate() + timedelta(days=DEFAULT_VALID_DAYS))
        QuotationItem.objects.bulk_create(
            QuotationItem(quotation=new, package_id=i.package_id, addon_id=i.addon_id, description=i.description,
                          quantity=i.quantity, amount=i.amount) for i in q.items.all())
        self._log(new, "drafted", f" (from v{q.version})")
        return self._out(new, status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def respond(self, request, pk=None):
        q = self.get_object()
        answer = request.data.get("response")
        if answer not in (Quotation.Status.ACCEPTED, Quotation.Status.REJECTED):
            return Response({"response": ["Choose accepted or rejected."]}, status=status.HTTP_400_BAD_REQUEST)
        if q.status != Quotation.Status.SENT:
            return self._refuse("Only a quotation that has been sent can be accepted or rejected.")
        q.status, q.responded_at = answer, timezone.now()
        q.save(update_fields=["status", "responded_at", "updated_at"])
        e = q.enquiry
        # Accepted: the enquiry is won. Rejected: back to review, so a new version can be made.
        e.status = Enquiry.Status.ACCEPTED if answer == Quotation.Status.ACCEPTED else Enquiry.Status.IN_REVIEW
        e.save(update_fields=["status", "updated_at"])
        self._log(q, "recorded the client accepted" if answer == "accepted" else "recorded the client rejected")
        return self._out(q)
