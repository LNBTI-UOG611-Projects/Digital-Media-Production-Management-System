from django.db.models import Count
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.clients.models import Client, ClientContact
from apps.sales.models import AddOn, Enquiry, Package, Quotation

from ..common import find
from ..exceptions import RuleViolation
from ..filters import ClientFilter, QuotationFilter
from ..serializers import ClientDetailSerializer, ClientRowSerializer, ContactRowSerializer, QuotationDetailSerializer, QuotationRowSerializer
from ..services import clients, quotations
from ..services.clients import client_name
from .base import ManagerViewSet


class ClientViewSet(ManagerViewSet):
    """clients/ (GET ?status=&q=, POST), clients/<pk>/ (GET, PATCH), clients/<pk>/archive/, clients/<pk>/contacts/."""
    queryset = Client.objects.all()
    filterset_class = ClientFilter

    def list(self, request):
        qs = self.filter_queryset(Client.objects.prefetch_related("contacts__user")
                                  .annotate(n_projects=Count("projects", distinct=True)).order_by("company_name", "id"))
        counts = dict(Client.objects.values_list("status").annotate(n=Count("id")))
        return Response({"results": ClientRowSerializer(qs, many=True).data,
                         "counts": {"active": counts.get("active", 0), "archived": counts.get("archived", 0)}})

    def create(self, request):
        return Response({"id": clients.create_client(request.data, request.user).id}, status=201)

    def retrieve(self, request, pk=None):
        return Response(ClientDetailSerializer(self.get_object()).data)

    def partial_update(self, request, pk=None):
        return Response({"id": clients.edit_client(self.get_object(), request.data, request.user).id})

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        """{"archive": true} archives, {"archive": false} restores."""
        c = clients.archive_client(self.get_object(), request.data.get("archive", True) is not False, request.user)
        return Response({"id": c.id, "status": c.status})

    @action(detail=True, methods=["post"], url_path="contacts")
    def add_contact(self, request, pk=None):
        c = find(Client, pk, status="active")
        return Response(ContactRowSerializer(clients.add_contact(c, request.data, request.user)).data, status=201)


class ContactViewSet(ManagerViewSet):
    queryset = ClientContact.objects.select_related("client", "user")

    def partial_update(self, request, pk=None):
        return Response(ContactRowSerializer(clients.edit_contact(self.get_object(), request.data, request.user)).data)

    def destroy(self, request, pk=None):
        clients.remove_contact(self.get_object(), request.user)
        return Response(status=204)


class QuotationViewSet(ManagerViewSet):
    """quotations/ (GET ?status=&client=&q=, POST draft for a client or a request), quotations/<pk>/ (GET, PATCH draft), send/, decision/, options/."""
    queryset = Quotation.objects.all()
    filterset_class = QuotationFilter

    def list(self, request):
        qs = self.filter_queryset(Quotation.objects.select_related("enquiry__client", "project")
                                  .prefetch_related("enquiry__client__contacts__user").order_by("-created_at"))
        return Response({"results": QuotationRowSerializer(qs, many=True).data, "statuses": list(quotations.STATUSES)})

    @action(detail=False, methods=["get"])
    def options(self, request):
        """Clients, packages and add-ons for the quotation form."""
        active = Client.objects.filter(status="active").prefetch_related("contacts__user").order_by("company_name", "id")
        return Response({
            "clients": [{"id": c.id, "name": client_name(c), "client_type": c.client_type} for c in active],
            "packages": [{"id": p.id, "name": p.name, "price": p.base_price} for p in Package.objects.order_by("name")],
            "addons": [{"id": a.id, "name": a.name, "price": a.price} for a in AddOn.objects.order_by("name")],
        })

    def create(self, request):
        """{"enquiry": id, ...} quotes a client's request; otherwise {"client": id, ...} starts a fresh one."""
        if request.data.get("enquiry"):
            q = quotations.quote_request(find(Enquiry, request.data["enquiry"]), request.data, request.user)
            return Response({"id": q.id, "total": q.total}, status=201)
        if not request.data.get("client"):
            raise RuleViolation("Choose a client.", field="client", code="required")
        q = quotations.create_quotation(find(Client, request.data["client"]), request.data, request.user)
        return Response({"id": q.id, "total": q.total}, status=201)

    def retrieve(self, request, pk=None):
        return Response(QuotationDetailSerializer(self.get_object()).data)

    def partial_update(self, request, pk=None):
        q = quotations.edit_quotation(self.get_object(), request.data, request.user)
        return Response({"id": q.id, "total": q.total})

    @action(detail=True, methods=["post"])
    def send(self, request, pk=None):
        q = quotations.send_quotation(self.get_object(), request.user)
        return Response({"id": q.id, "status": q.status})

    @action(detail=True, methods=["post"])
    def decision(self, request, pk=None):
        """Record the client's answer: {"decision": "accepted" | "rejected", "reason": "..."}."""
        q = quotations.decide_quotation(self.get_object(), request.data.get("decision"), request.data.get("reason"), request.user)
        return Response({"id": q.id, "status": q.status})
