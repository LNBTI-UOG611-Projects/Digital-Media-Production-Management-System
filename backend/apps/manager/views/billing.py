from rest_framework.decorators import action
from rest_framework.response import Response

from apps.finance.models import Invoice, Payment

from ..filters import InvoiceFilter
from ..serializers import InvoiceDetailSerializer, InvoiceRowSerializer
from ..services import billing
from ..services.money import OPEN_INVOICE, ZERO, balance_of
from .base import ManagerViewSet


class InvoiceViewSet(ManagerViewSet):
    """invoices/ (GET ?status=&project=&q=), invoices/<pk>/ (GET, PATCH), cancel/, payments/ (POST).
    Invoices are created from a project: POST projects/<pk>/invoices/."""
    queryset = Invoice.objects.all()
    filterset_class = InvoiceFilter

    def list(self, request):
        qs = self.filter_queryset(Invoice.objects.select_related("project__client")
                                  .prefetch_related("payments__refund", "project__client__contacts__user").order_by("-created_at"))
        rows = InvoiceRowSerializer(qs, many=True).data
        open_rows = [r for r in rows if r["status"] in OPEN_INVOICE]
        return Response({"results": rows, "summary": {"outstanding": sum((r["balance"] for r in open_rows), ZERO),
                                                      "open": len(open_rows), "overdue": sum(1 for r in open_rows if r["overdue"])}})

    def retrieve(self, request, pk=None):
        return Response(InvoiceDetailSerializer(self.get_object()).data)

    def partial_update(self, request, pk=None):
        inv, status = billing.edit_invoice(self.get_object(), request.data, request.user)
        return Response({"id": inv.id, "amount": inv.amount, "status": status})

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        inv = billing.cancel_invoice(self.get_object(), request.data.get("reason"), request.user)
        return Response({"id": inv.id, "status": inv.status})

    @action(detail=True, methods=["post"])
    def payments(self, request, pk=None):
        inv = self.get_object()
        p, status = billing.record_payment(inv, request.data, request.user)
        return Response({"id": p.id, "invoice_status": status, "balance": balance_of(inv)}, status=201)


class PaymentViewSet(ManagerViewSet):
    queryset = Payment.objects.all()

    def partial_update(self, request, pk=None):
        p, status = billing.edit_payment(self.get_object(), request.data, request.user)
        return Response({"id": p.id, "invoice_status": status, "balance": balance_of(p.invoice)})

    @action(detail=True, methods=["post"])
    def void(self, request, pk=None):
        p, status = billing.void_payment(self.get_object(), request.data.get("reason"), request.user)
        return Response({"id": p.id, "status": p.status, "invoice_status": status, "balance": balance_of(p.invoice)})

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        """Approve a client's bank slip (an unverified payment)."""
        p, status = billing.approve_payment(self.get_object(), request.user)
        return Response({"id": p.id, "verified": p.verified, "invoice_status": status, "balance": balance_of(p.invoice)})

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        """Reject a client's bank slip: {reason}."""
        p = billing.reject_payment(self.get_object(), request.data.get("reason"), request.user)
        return Response({"id": p.id, "status": p.status, "invoice_status": p.invoice.status, "balance": balance_of(p.invoice)})
