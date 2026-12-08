"""Numbers for the owner dashboard (GET /api/owner/dashboard/).

Each function returns plain dicts/lists so the view can drop them straight into the response.
Money is returned as a float in LKR.
"""
from datetime import timedelta
from decimal import Decimal

from django.db.models import Avg, Count, DecimalField, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts.models import Certification
from apps.assignments.models import Assignment
from apps.finance.models import Expense, FreelancerInvoice, Invoice, Payment, Refund
from apps.projects.models import CallSheet, Project
from apps.ratings.models import Rating
from apps.resources.models import Equipment
from apps.sales.models import Quotation

ZERO = Value(Decimal("0"), output_field=DecimalField(max_digits=14, decimal_places=2))

ACTIVE_STAGES = (
    Project.Stage.CONFIRMED, Project.Stage.PRE_PRODUCTION, Project.Stage.PRODUCTION,
    Project.Stage.POST_PRODUCTION, Project.Stage.REVIEW,
)
UNPAID_INVOICE = ("unpaid", "pending_verification", "sent", "overdue")
LOW_RATING = Decimal("3.0")
CERT_WARNING_DAYS = 30


def money(value) -> float:
    return float(value or 0)


def _sum(qs, field="amount"):
    return qs.aggregate(total=Coalesce(Sum(field), ZERO))["total"]


def kpis(today):
    month_start = today.replace(day=1)
    payments = Payment.objects.filter(verified=True, created_at__date__gte=month_start)
    refunds = Refund.objects.filter(created_at__date__gte=month_start)
    unpaid = Invoice.objects.filter(status__in=UNPAID_INVOICE)
    return {
        "revenue_this_month": money(_sum(payments) - _sum(refunds)),
        "revenue_project_count": payments.values("invoice__project").distinct().count(),
        "active_projects": Project.objects.filter(stage__in=ACTIVE_STAGES).count(),
        "pending_approvals": len(pending_approvals()),
        "unpaid_invoices_total": money(_sum(unpaid)),
        "unpaid_invoices_count": unpaid.count(),
    }


def pipeline():
    counts = dict(Project.objects.values_list("stage").annotate(n=Count("id")))
    return [{"stage": value, "label": label, "count": counts.get(value, 0)} for value, label in Project.Stage.choices]


def pending_approvals():
    """Everything waiting on the owner. Grows as the approvals centre gains sources."""
    items = []
    for q in Quotation.objects.filter(status="pending_approval").select_related("enquiry__client"):
        items.append({
            "kind": "discount", "id": q.id,
            "title": f"Quotation v{q.version} for {q.enquiry.client}",
            "detail": f"{q.enquiry.service_type}, needs sign-off before it is sent",
            "amount": money(q.total),
        })
    for fi in FreelancerInvoice.objects.filter(status="submitted").select_related(
        "assignment__user", "assignment__project_role__project"
    ):
        a = fi.assignment
        items.append({
            "kind": "payout", "id": fi.id,
            "title": f"Freelancer payout: {a.user.get_full_name() or a.user.username}",
            "detail": f"{a.project_role.project.title}, {a.project_role.role_type}",
            "amount": money(fi.amount),
        })
    return items


def alerts(today):
    out = []
    overdue = Invoice.objects.filter(status__in=UNPAID_INVOICE, due_date__lt=today).select_related("project__client")
    for inv in overdue.order_by("due_date"):
        days = (today - inv.due_date).days
        out.append({
            "severity": "high", "kind": "overdue_invoice", "ref_id": inv.id,
            "message": f"{inv.type.title()} invoice #{inv.id} for {inv.project.title} ({inv.project.client}) is {days} days overdue.",
        })

    low = (
        Rating.objects.values("assignment__user").annotate(avg=Avg("overall")).filter(avg__lt=LOW_RATING)
        .values_list("assignment__user__first_name", "assignment__user__last_name", "avg")
    )
    for first, last, avg in low:
        out.append({
            "severity": "medium", "kind": "low_rating", "ref_id": None,
            "message": f"Average crew rating for {first} {last} is {avg:.1f}, below {LOW_RATING}.",
        })

    soon = today + timedelta(days=CERT_WARNING_DAYS)
    for c in Certification.objects.filter(expiry_date__gte=today, expiry_date__lte=soon).select_related("user"):
        out.append({
            "severity": "medium", "kind": "certification_expiring", "ref_id": c.id,
            "message": f"{c.name} for {c.user.get_full_name()} expires in {(c.expiry_date - today).days} days.",
        })

    in_repair = Equipment.objects.filter(status__in=("maintenance", "damaged")).count()
    if in_repair:
        out.append({
            "severity": "medium", "kind": "equipment_unavailable", "ref_id": None,
            "message": f"{in_repair} equipment item{'s' if in_repair != 1 else ''} in maintenance or damaged.",
        })
    return out


def todays_schedule(today):
    sheets = CallSheet.objects.filter(call_time__date=today).select_related("project").order_by("call_time")
    out = []
    for s in sheets:
        crew = (
            Assignment.objects.filter(project_role__project=s.project, from_time__date__lte=today, to_time__date__gte=today)
            .exclude(status__in=("cancelled", "declined")).values("user").distinct().count()
        )
        out.append({
            "id": s.id, "project_id": s.project_id, "title": s.project.title,
            "call_time": timezone.localtime(s.call_time).isoformat(), "notes": s.notes, "crew_count": crew,
        })
    return out


def profit_by_project():
    """Revenue is the accepted quotation total, else the sum of invoices. Cost is expenses plus freelancer invoices."""
    def total_of(model, path):
        return Coalesce(Subquery(
            model.objects.filter(**{path: OuterRef("pk")}).values(path).annotate(t=Sum("amount")).values("t")
        ), ZERO)

    projects = Project.objects.annotate(
        invoiced_total=total_of(Invoice, "project"),
        expense_total=total_of(Expense, "project"),
        crew_total=total_of(FreelancerInvoice, "assignment__project_role__project"),
    ).select_related("quotation", "client")

    rows = []
    for p in projects:
        revenue = p.quotation.total if p.quotation and p.quotation.total else p.invoiced_total
        cost = p.expense_total + p.crew_total
        if not cost:
            continue
        rows.append({
            "project_id": p.id, "title": p.title, "client": str(p.client), "stage": p.stage,
            "revenue": money(revenue), "cost": money(cost), "profit": money(revenue - cost),
        })
    return sorted(rows, key=lambda r: r["profit"], reverse=True)


def build(user):
    today = timezone.localdate()
    return {
        "user": {"name": user.first_name or user.username, "role": user.role},
        "date": today.isoformat(),
        "kpis": kpis(today),
        "pipeline": pipeline(),
        "alerts": alerts(today),
        "approvals": pending_approvals(),
        "todays_schedule": todays_schedule(today),
        "profit_by_project": profit_by_project(),
    }
