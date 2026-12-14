"""Projects and costing for the owner (the manager may read).

GET    /api/owner/projects/                          every project with its money figures
                                                     ?stage=production,review  ?search=<title or client>
GET    /api/owner/projects/{id}/                     one project: figures, cost breakdown, expenses, crew,
                                                     roles and client invoices
POST   /api/owner/projects/{id}/expenses/            {category, amount}  owner only
DELETE /api/owner/projects/{id}/expenses/{expense}/  owner only

How the numbers are worked out (the dashboard's "profit by project" uses the same rules):
- revenue      the accepted quotation's total, else the sum of the project's invoices
- cost         expenses + freelancer invoices
- profit       revenue - cost;  margin = profit / revenue
- crew_budget  the sum of the role rates: what the crew was planned to cost
- forecast     revenue - (expenses + the larger of crew billed and crew budget): where profit is heading
               once every planned role has been paid
- received     verified client payments less refunds;  outstanding = invoiced - received
"""
from decimal import Decimal

from django.db.models import Prefetch, Q
from django.utils import timezone
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from apps.assignments.models import Assignment
from apps.clients.models import ClientContact
from apps.finance.models import Expense, FreelancerInvoice, Invoice, Payment
from apps.reports import audit
from core.permissions import IsOwner, IsOwnerOrManager

from .models import Project, ProjectRole

ZERO = Decimal("0")
THIN_MARGIN = 20  # percent: below this a profitable project is flagged as thin
STAGES = [s for s, _ in Project.Stage.choices]
OPEN_INVOICE = ("unpaid", "pending_verification", "sent", "overdue")
EXPENSE_CATEGORIES = ("travel", "equipment_rental", "studio", "permits", "props", "catering", "transport",
                      "accommodation", "software", "printing", "other")
MAX_EXPENSE = Decimal("100000000")


def money(v) -> float:
    return float(v or 0)


def _label(value: str) -> str:
    return value.replace("_", " ").capitalize()


def _name(user):
    return user.get_full_name() or user.username


def _queryset():
    return (Project.objects.select_related("client", "quotation")
            .prefetch_related(
                Prefetch("client__contacts", ClientContact.objects.select_related("user").order_by("id")),
                "expenses",
                Prefetch("invoices", Invoice.objects.prefetch_related(
                    Prefetch("payments", Payment.objects.select_related("refund"))).order_by("due_date", "id")),
                Prefetch("roles", ProjectRole.objects.prefetch_related(
                    Prefetch("assignments", Assignment.objects.select_related("user").prefetch_related(
                        Prefetch("freelancer_invoices", FreelancerInvoice.objects.select_related("payout"))))
                ).order_by("id")),
            ).order_by("-start_date", "-id"))


def _client_name(client):
    if client.company_name:
        return client.company_name
    contact = next(iter(client.contacts.all()), None)
    return _name(contact.user) if contact else f"Client #{client.pk}"


def _received(invoice) -> Decimal:
    total = ZERO
    for p in invoice.payments.all():
        if p.verified:
            refund = getattr(p, "refund", None)
            total += p.amount - (refund.amount if refund else ZERO)
    return total


def _crew_lines(project):
    for role in project.roles.all():
        for a in role.assignments.all():
            for fi in a.freelancer_invoices.all():
                yield role, a, fi


def figures(project, today=None):
    """All the money numbers for one project (expects the prefetches in _queryset)."""
    expenses = sum((e.amount for e in project.expenses.all()), ZERO)
    crew_billed = sum((fi.amount for _, _, fi in _crew_lines(project)), ZERO)
    crew_paid = sum((fi.payout.amount for _, _, fi in _crew_lines(project) if getattr(fi, "payout", None)), ZERO)
    crew_budget = sum((r.rate or ZERO for r in project.roles.all()), ZERO)
    invoices = list(project.invoices.all())
    invoiced = sum((i.amount for i in invoices), ZERO)
    received = sum((_received(i) for i in invoices), ZERO)
    quoted = project.quotation.total if project.quotation and project.quotation.total else ZERO
    revenue = quoted or invoiced
    cost = expenses + crew_billed
    profit = revenue - cost
    forecast_cost = expenses + max(crew_billed, crew_budget)
    margin = round(float(profit / revenue * 100), 1) if revenue else None

    if not cost:
        health = "no_costs"
    elif profit < 0:
        health = "loss"
    elif margin is not None and margin < THIN_MARGIN:
        health = "thin"
    else:
        health = "healthy"

    overdue = [i for i in invoices if i.status in OPEN_INVOICE and today and i.due_date and i.due_date < today]
    return {
        "revenue": money(revenue), "quoted": money(quoted), "invoiced": money(invoiced),
        "received": money(received), "outstanding": money(max(invoiced - received, ZERO)),
        "to_invoice": money(max(revenue - invoiced, ZERO)),
        "expenses": money(expenses), "crew_billed": money(crew_billed), "crew_paid": money(crew_paid),
        "crew_budget": money(crew_budget), "cost": money(cost), "profit": money(profit), "margin": margin,
        "forecast_cost": money(forecast_cost), "forecast_profit": money(revenue - forecast_cost),
        "health": health, "over_budget": crew_billed > crew_budget > 0,
        "overdue_invoices": len(overdue),
    }


def row(project, today):
    return {
        "id": project.id, "title": project.title, "client": _client_name(project.client),
        "client_id": project.client_id, "stage": project.stage, "stage_label": _label(project.stage),
        "stage_index": STAGES.index(project.stage) if project.stage in STAGES else 0,
        "is_large": project.is_large,
        "start_date": project.start_date.isoformat() if project.start_date else None,
        "end_date": project.end_date.isoformat() if project.end_date else None,
        "quotation": ({"id": project.quotation_id, "version": project.quotation.version}
                      if project.quotation_id else None),
        **figures(project, today),
    }


def detail(project, today):
    data = row(project, today)
    by_category: dict[str, Decimal] = {}
    for e in project.expenses.all():
        by_category[e.category] = by_category.get(e.category, ZERO) + e.amount
    crew_billed = Decimal(str(data["crew_billed"]))
    breakdown = [{"key": k, "label": _label(k), "amount": money(v)}
                 for k, v in sorted(by_category.items(), key=lambda kv: -kv[1])]
    if crew_billed:
        breakdown.insert(0, {"key": "crew", "label": "Crew (freelancers)", "amount": money(crew_billed)})
    data["cost_breakdown"] = breakdown
    data["expense_list"] = [
        {"id": e.id, "category": e.category, "category_label": _label(e.category), "amount": money(e.amount),
         "created_at": e.created_at.isoformat()}
        for e in sorted(project.expenses.all(), key=lambda e: e.created_at, reverse=True)
    ]
    data["crew"] = [
        {"id": fi.id, "person": _name(a.user), "role": role.role_type, "amount": money(fi.amount),
         "status": fi.status, "paid": money(fi.payout.amount) if getattr(fi, "payout", None) else None,
         "paid_on": fi.payout.paid_on.isoformat() if getattr(fi, "payout", None) else None}
        for role, a, fi in _crew_lines(project)
    ]
    data["roles"] = [
        {"id": r.id, "role": r.role_type, "rate": money(r.rate) if r.rate is not None else None,
         "people": [_name(a.user) for a in r.assignments.all() if a.status not in ("cancelled", "declined")]}
        for r in project.roles.all()
    ]
    data["invoices"] = [
        {"id": i.id, "type": i.type, "type_label": _label(i.type), "amount": money(i.amount), "status": i.status,
         "status_label": _label(i.status), "due_date": i.due_date.isoformat() if i.due_date else None,
         "received": money(_received(i)),
         "overdue": bool(i.status in OPEN_INVOICE and i.due_date and i.due_date < today)}
        for i in project.invoices.all()
    ]
    data["stages"] = [{"value": s, "label": _label(s)} for s in STAGES]
    data["expense_categories"] = [{"value": c, "label": _label(c)} for c in EXPENSE_CATEGORIES]
    return data


class ExpenseInput(serializers.Serializer):
    category = serializers.CharField(max_length=100)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2)

    def validate_category(self, value):
        value = value.strip().lower().replace(" ", "_").replace("-", "_")
        if not value:
            raise serializers.ValidationError("Choose or type a category.")
        return value

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError("Enter an amount above zero.")
        if value > MAX_EXPENSE:
            raise serializers.ValidationError("That amount is too large. Check the number.")
        return value


class ProjectCostingViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    def get_permissions(self):
        return [IsOwnerOrManager()] if self.request.method in ("GET", "HEAD", "OPTIONS") else [IsOwner()]

    def get_queryset(self):
        qs = _queryset()
        stages = [s for s in self.request.query_params.get("stage", "").split(",") if s in STAGES]
        if stages:
            qs = qs.filter(stage__in=stages)
        search = self.request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(Q(title__icontains=search) | Q(client__company_name__icontains=search)
                           | Q(client__contacts__user__first_name__icontains=search)
                           | Q(client__contacts__user__last_name__icontains=search)).distinct()
        return qs

    @staticmethod
    def _today():
        return timezone.localdate()

    def list(self, request, *args, **kwargs):
        today = self._today()
        return Response([row(p, today) for p in self.get_queryset()])

    def retrieve(self, request, *args, **kwargs):
        return Response(detail(self.get_object(), self._today()))

    def _fresh(self, pk):
        return Response(detail(_queryset().get(pk=pk), self._today()))

    @action(detail=True, methods=["post"], url_path="expenses")
    def add_expense(self, request, pk=None):
        project = self.get_object()
        s = ExpenseInput(data=request.data)
        s.is_valid(raise_exception=True)
        e = Expense.objects.create(project=project, **s.validated_data)
        audit.record(request.user, f"added expense '{_label(e.category)}' LKR {e.amount:,.0f} "
                                   f"to project '{project.title}' (#{project.pk})", "expense")
        return Response(detail(_queryset().get(pk=project.pk), self._today()), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["delete"], url_path=r"expenses/(?P<expense_id>\d+)")
    def remove_expense(self, request, pk=None, expense_id=None):
        project = self.get_object()
        e = project.expenses.filter(pk=expense_id).first()
        if e is None:
            raise NotFound("That expense is not on this project.")
        audit.record(request.user, f"removed expense '{_label(e.category)}' LKR {e.amount:,.0f} "
                                   f"from project '{project.title}' (#{project.pk})", "expense")
        e.delete()
        return self._fresh(project.pk)
