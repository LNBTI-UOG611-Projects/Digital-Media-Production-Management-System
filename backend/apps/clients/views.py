"""Client portal API (Member 1). Every endpoint is for signed-in clients and shows only their company's data.

GET   /api/client/dashboard/
GET   /api/client/projects/                     GET  /api/client/projects/{id}/
POST  /api/client/deliverables/{id}/approve/    POST /api/client/deliverables/{id}/request-changes/  {comment}
POST  /api/client/assignments/{id}/rate/        {overall: 1-5, comment}
GET   /api/client/quotations/                   POST /api/client/quotations/{id}/respond/  {response, reason}
POST  /api/client/enquiries/                    {request_type, service_type, package, addons, title, brief, ...}
GET   /api/client/invoices/                     GET  /api/client/invoices/{id}/   (lines, payments, bill-to: for printing)
GET   /api/client/invoices/payment-options/
POST  /api/client/invoices/{id}/pay/            {amount, card_name, card_number, expiry, cvc}   card, test mode only
POST  /api/client/invoices/{id}/slips/          {amount, paid_on, reference, slip_link}         bank slip, staff check it
POST  /api/client/chat/                         {message, session?}   ask the FAQ bot
GET   /api/client/chat/{session}/               POST /api/client/chat/{session}/handover/
"""
import re
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.chatbot.models import ChatMessage, ChatSession, FaqArticle
from apps.deliverables.models import Deliverable, DeliverableVersion, ProofComment, RevisionRequest
from apps.finance.models import Invoice
from apps.projects.models import Project, ProjectComment, ProjectRole
from apps.ratings.models import Rating
from apps.sales.models import Enquiry, Quotation, QuotationItem
from core.notify import notify
from core.permissions import IsClient

from . import payments
from .serializers import (
    RATEABLE_STAGES,
    ChangeRequestSerializer,
    ChatInputSerializer,
    ClientDeliverableSerializer,
    ClientInvoiceDetailSerializer,
    ClientInvoiceSerializer,
    ClientEnquirySerializer,
    ClientQuotationSerializer,
    ProjectDetailSerializer,
    ProjectListSerializer,
    QuotationResponseSerializer,
    RatingInputSerializer,
    money,
    revision_limit,
)

HIDDEN_QUOTATIONS = ("draft", "pending_approval", "superseded")  # not shown to clients
FINISHED_STAGES = ("paid", "closed")


def client_of(user):
    contact = getattr(user, "client_contact", None)
    if contact is None:
        raise PermissionDenied("Your client account has not been set up yet. Please contact us.")
    return contact.client


def tell_team(message, *, title, kind, link=""):
    """Notify the people who manage client work (owner and managers)."""
    notify(User.objects.filter(role__in=("owner", "manager"), is_active=True), message, title=title, kind=kind, link=link)


def name_of(user):
    return user.get_full_name() or user.username


class ClientViewMixin:
    permission_classes = [IsClient]

    @property
    def client(self):
        if not hasattr(self, "_client"):
            self._client = client_of(self.request.user)
        return self._client


def project_queryset(client):
    return (
        Project.objects.filter(client=client)
        .select_related("quotation")
        .prefetch_related("quotation__items__package")
        .order_by("-start_date", "-id")
    )


def deliverable_prefetch():
    return Prefetch(
        "deliverables",
        queryset=Deliverable.objects.order_by("id").prefetch_related(
            Prefetch("versions", queryset=DeliverableVersion.objects.prefetch_related("revision_requests"))
        ),
    )


# ---- Dashboard ------------------------------------------------------------------------

class DashboardView(ClientViewMixin, APIView):
    def get(self, request):
        client = self.client
        projects = list(project_queryset(client).prefetch_related(deliverable_prefetch()))
        active = [p for p in projects if p.stage not in FINISHED_STAGES]
        to_review = [
            {"deliverable_id": d.id, "name": d.name, "project_id": p.id, "project_title": p.title}
            for p in projects
            for d in p.deliverables.all()
            if ClientDeliverableSerializer(d).data["can_respond"]
        ]
        quotes = Quotation.objects.filter(enquiry__client=client, status="sent").select_related("enquiry")
        invoices = ClientInvoiceSerializer(
            Invoice.objects.filter(project__client=client).exclude(status__in=("paid", "cancelled")).select_related("project").prefetch_related("payments__refund"),
            many=True,
        ).data
        updates = (
            ProjectComment.objects.filter(project__client=client, client_visible=True)
            .select_related("project", "author")
            .order_by("-created_at")[:5]
        )
        return Response({
            "client_name": client.display_name,
            "active_projects": ProjectListSerializer(active, many=True).data,
            "to_review": to_review,
            "open_quotations": [{"id": q.id, "version": q.version, "service_type": q.enquiry.service_type, "total": money(q.total), "expiry": q.expiry} for q in quotes],
            "unpaid_invoices": invoices,
            "amount_due": money(sum((Decimal(i["balance"]) for i in invoices), start=Decimal(0))),
            "updates": [
                {"id": c.id, "project_id": c.project_id, "project_title": c.project.title, "body": c.body, "author": name_of(c.author), "created_at": c.created_at}
                for c in updates
            ],
        })


# ---- Projects ---------------------------------------------------------------------------

class ProjectViewSet(ClientViewMixin, viewsets.ReadOnlyModelViewSet):
    def get_queryset(self):
        qs = project_queryset(self.client)
        if self.action == "retrieve":
            qs = qs.prefetch_related(
                deliverable_prefetch(),
                Prefetch("roles", queryset=ProjectRole.objects.order_by("id").prefetch_related(
                    Prefetch("assignments", queryset=Assignment.objects.select_related("user").prefetch_related("ratings").order_by("from_time"))
                )),
                Prefetch("comments", queryset=ProjectComment.objects.select_related("author")),
            )
        return qs

    def get_serializer_class(self):
        return ProjectDetailSerializer if self.action == "retrieve" else ProjectListSerializer


class DeliverableActionsView(ClientViewMixin, APIView):
    """POST approve | request-changes on the latest version the client can see."""

    def post(self, request, pk, action):
        with transaction.atomic():
            deliverable = get_object_or_404(
                Deliverable.objects.select_for_update().filter(project__client=self.client).select_related("project"), pk=pk
            )
            versions = list(deliverable.versions.order_by("version_no"))
            latest = versions[-1] if versions else None
            if deliverable.status != "in_review" or latest is None or latest.visibility != "client_visible":
                raise ValidationError({"detail": "This deliverable is not waiting for your review."})
            project = deliverable.project

            if action == "approve":
                deliverable.status = "approved"
                deliverable.save(update_fields=["status", "updated_at"])
                message = f"{self.client.display_name} approved \"{deliverable.name}\" (v{latest.version_no}) on {project.title}."
                title, kind = "Deliverable approved", "deliverable_approved"
            else:
                data = ChangeRequestSerializer(data=request.data)
                data.is_valid(raise_exception=True)
                used = RevisionRequest.objects.filter(version__deliverable=deliverable).count()
                limit = revision_limit(project)
                round_no = used + 1
                RevisionRequest.objects.create(version=latest, round_no=round_no, billable=round_no > limit)
                ProofComment.objects.create(
                    version=latest, author=request.user,
                    time_stamp=data.validated_data.get("time_stamp", ""), comment_text=data.validated_data["comment"],
                )
                deliverable.status = "changes_requested"
                deliverable.save(update_fields=["status", "updated_at"])
                extra = " This round is over the package limit and may be billed." if round_no > limit else ""
                message = f"{self.client.display_name} asked for changes to \"{deliverable.name}\" (round {round_no} of {limit}).{extra}"
                title, kind = "Changes requested", "revision_requested"

        tell_team(message, title=title, kind=kind, link=f"/manager/projects/{project.id}")
        fresh = Deliverable.objects.prefetch_related("versions__revision_requests").get(pk=deliverable.pk)
        return Response(ClientDeliverableSerializer(fresh).data)


class RateAssignmentView(ClientViewMixin, APIView):
    def post(self, request, pk):
        assignment = get_object_or_404(
            Assignment.objects.filter(project_role__project__client=self.client)
            .exclude(status__in=("cancelled", "declined"))
            .select_related("project_role__project", "user"),
            pk=pk,
        )
        project = assignment.project_role.project
        if project.stage not in RATEABLE_STAGES:
            raise ValidationError({"detail": "You can rate the crew once the work is ready for review."})
        data = RatingInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        rating, created = Rating.objects.update_or_create(
            assignment=assignment, rater=request.user,
            defaults={"rater_type": "client", "overall": data.validated_data["overall"], "comment": data.validated_data.get("comment", "")},
        )
        if created:
            notify(assignment.user, f"A client rated your work on {project.title}.", title="New rating", kind="rating_received", link="/employee/feedback")
        return Response(
            {"assignment_id": assignment.id, "my_rating": int(rating.overall)},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


# ---- Quotations -------------------------------------------------------------------------

def quotation_queryset(client):
    return (
        Quotation.objects.filter(enquiry__client=client)
        .exclude(status__in=HIDDEN_QUOTATIONS)
        .select_related("enquiry")
        .prefetch_related(Prefetch("items", queryset=QuotationItem.objects.select_related("package", "addon").order_by("id")))
        .order_by("-created_at", "-id")
    )


class QuotationViewSet(ClientViewMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = ClientQuotationSerializer

    def get_queryset(self):
        return quotation_queryset(self.client)


class QuotationRespondView(ClientViewMixin, APIView):
    def post(self, request, pk):
        data = QuotationResponseSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        answer, reason = data.validated_data["response"], data.validated_data.get("reason", "").strip()
        with transaction.atomic():
            quote = get_object_or_404(
                Quotation.objects.select_for_update().filter(enquiry__client=self.client).select_related("enquiry"), pk=pk
            )
            if quote.status != "sent":
                raise ValidationError({"detail": "This quotation is no longer waiting for your answer."})
            if answer == "accepted" and quote.expiry and quote.expiry < timezone.localdate():
                raise ValidationError({"detail": "This quotation has expired. Please ask us for an updated one."})
            quote.status = answer
            quote.save(update_fields=["status", "updated_at"])
            if answer == "accepted":
                quote.enquiry.status = "accepted"
                quote.enquiry.save(update_fields=["status", "updated_at"])

        who = self.client.display_name
        if answer == "accepted":
            tell_team(f"{who} accepted quotation #{quote.id} (v{quote.version}, LKR {quote.total:,.2f}). Time to set up the project.",
                      title="Quotation accepted", kind="quotation_accepted", link=f"/manager/quotations/{quote.id}")
        else:
            tell_team(f"{who} declined quotation #{quote.id} (v{quote.version}).{f' Reason: {reason}' if reason else ''}",
                      title="Quotation declined", kind="quotation_rejected", link=f"/manager/quotations/{quote.id}")
        return Response(ClientQuotationSerializer(quotation_queryset(self.client).get(pk=quote.pk)).data)


# ---- Invoices ---------------------------------------------------------------------------

class InvoiceViewSet(ClientViewMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    def get_serializer_class(self):
        return ClientInvoiceSerializer if self.action == "list" else ClientInvoiceDetailSerializer

    def get_queryset(self):
        return (
            Invoice.objects.filter(project__client=self.client)
            .select_related("project__client")
            .prefetch_related("payments__refund", "items")
            .order_by("-created_at", "-id")
        )

    @action(detail=False, url_path="payment-options")
    def payment_options(self, request):
        """How clients can pay: card in test mode (with the test cards), and the bank account for transfers."""
        return Response({
            "card": {"available": settings.PAYMENTS_TEST_MODE, "test_mode": settings.PAYMENTS_TEST_MODE,
                     "test_cards": {"success": payments.TEST_CARD_OK, "declined": payments.TEST_CARD_DECLINED}},
            "bank": settings.BANK_DETAILS,
        })

    @action(detail=True, methods=["post"])
    def pay(self, request, pk=None):
        """Pay by card (test mode): {amount, card_name, card_number, expiry: MM/YY, cvc}."""
        payment, _ = payments.pay_by_card(self.get_object(), request.data, request.user)
        return Response({"payment": payment.id, "reference": payment.reference, "confirmed": payment.verified, "invoice": self._fresh(pk)},
                        status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def slips(self, request, pk=None):
        """Send a bank-transfer slip for checking: {amount, paid_on, reference, slip_link}."""
        payment = payments.submit_slip(self.get_object(), request.data, request.user)
        return Response({"payment": payment.id, "invoice": self._fresh(pk)}, status=status.HTTP_201_CREATED)

    def _fresh(self, pk):
        return ClientInvoiceDetailSerializer(self.get_queryset().get(pk=pk)).data


# ---- Requests (enquiries) ----------------------------------------------------------------

REQUEST_TITLES = {
    Enquiry.RequestType.BOOKING: "New booking request",
    Enquiry.RequestType.QUOTATION: "New quotation request",
    Enquiry.RequestType.INQUIRY: "New question from a client",
}


class EnquiryView(ClientViewMixin, APIView):
    """POST /api/client/enquiries/  send a booking, quotation request or question. Every owner and manager is told,
    with a link to accept or decline it on their enquiries page."""

    def post(self, request):
        s = ClientEnquirySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        data = s.validated_data
        with transaction.atomic():
            enquiry = Enquiry.objects.create(
                client=self.client, source="client_portal", request_type=data["request_type"],
                service_type=data["service_type"].strip(), package=data.get("package"), event_date=data.get("event_date"),
                budget=data.get("budget"), details=ClientEnquirySerializer.details_text(data),
                location=data.get("location", "").strip(), brief=data.get("brief", "").strip(),
                reference_links=data.get("reference_links", ""),
            )
            enquiry.addons.set(data.get("addons") or [])
            title = REQUEST_TITLES[enquiry.request_type]
            when = f" on {enquiry.event_date:%d %b %Y}" if enquiry.event_date else ""
            message = f"{self.client.display_name}: {enquiry.service_type}{when} (#{enquiry.pk}). Please accept or decline it."
            for role, base in (("owner", "/owner/enquiries"), ("manager", "/manager/enquiries")):
                notify(User.objects.filter(role=role, is_active=True), message, title=title, kind="enquiry",
                       link=f"{base}?id={enquiry.pk}")
        return Response({"id": enquiry.pk, "request_type": enquiry.request_type, "status": enquiry.status},
                        status=status.HTTP_201_CREATED)


# ---- Chatbot ----------------------------------------------------------------------------

WORD = re.compile(r"[a-z]{3,}")
STOP = {"the", "and", "for", "you", "your", "are", "can", "how", "what", "does", "with", "this", "that", "have", "much", "will", "about", "our"}
NO_ANSWER = "Sorry, I don't know the answer to that yet. Press \"Talk to a person\" and a member of our team will reply here."


def best_faq(question):
    words = set(WORD.findall(question.lower())) - STOP
    if not words:
        return None
    scored = []
    for faq in FaqArticle.objects.all():
        q_words = set(WORD.findall(faq.question.lower())) - STOP
        score = 2 * len(words & q_words) + len(words & (set(WORD.findall(faq.answer.lower())) - STOP))
        scored.append((score, faq.id, faq))
    scored.sort(key=lambda s: (-s[0], s[1]))
    return scored[0][2] if scored and scored[0][0] >= 2 else None


def message_data(m):
    return {"id": m.id, "sender": m.sender, "text": m.message_text, "created_at": m.created_at}


def chat_session(request, pk):
    return get_object_or_404(ChatSession, pk=pk, user=request.user)


def session_data(session):
    return {
        "session": session.id,
        "handed_off": session.handed_off,
        "messages": [message_data(m) for m in session.messages.order_by("created_at", "id")],
    }


class ChatView(ClientViewMixin, APIView):
    def post(self, request):
        data = ChatInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        self.client  # must be a set-up client
        text = data.validated_data["message"]
        if data.validated_data.get("session"):
            session = chat_session(request, data.validated_data["session"])
        else:
            session = ChatSession.objects.create(user=request.user, audience="client")
        new = [ChatMessage.objects.create(session=session, sender="client", message_text=text)]
        if not session.handed_off:  # once a person has taken over, the bot stays quiet
            faq = best_faq(text)
            new.append(ChatMessage.objects.create(session=session, sender="bot", faq=faq, message_text=faq.answer if faq else NO_ANSWER))
        return Response(
            {"session": session.id, "handed_off": session.handed_off, "messages": [message_data(m) for m in new]},
            status=status.HTTP_201_CREATED,
        )


class ChatSessionView(ClientViewMixin, APIView):
    def get(self, request, pk):
        return Response(session_data(chat_session(request, pk)))


class ChatHandoverView(ClientViewMixin, APIView):
    def post(self, request, pk):
        session = chat_session(request, pk)
        if not session.handed_off:
            session.handed_off = True
            session.save(update_fields=["handed_off", "updated_at"])
            ChatMessage.objects.create(
                session=session, sender="bot",
                message_text="I've passed this conversation to our team. Someone will reply here during office hours (Mon–Fri, 9am–6pm).",
            )
            tell_team(f"{self.client.display_name} asked to talk to a person in the chat.",
                      title="Chat handed over", kind="chat_handover", link=f"/manager/chats/{session.id}")
        return Response(session_data(session))
