from datetime import timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.clients.models import Client
from apps.finance.models import Expense, FreelancerInvoice, Invoice, Payment, Payout, Refund
from apps.reports.models import AuditLog
from apps.sales.models import Enquiry, Quotation

from .models import Project, ProjectRole

URL = "/api/owner/projects/"


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="x", role=role, **kw)


def as_user(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


class ProjectCostingTests(TestCase):
    def setUp(self):
        self.owner = make("nimal", "owner")
        self.api = as_user(self.owner)
        self.today = timezone.localdate()
        client = Client.objects.create(client_type="company", company_name="Ceylon Foods")
        quote = Quotation.objects.create(enquiry=Enquiry.objects.create(client=client, service_type="Videography"),
                                         total=Decimal("300000"))
        self.project = Project.objects.create(client=client, title="Tea Campaign", stage="production",
                                              is_large=True, quotation=quote)
        self.other = Project.objects.create(client=client, title="Old job", stage="closed")

        fl = make("ruwan", "freelancer", first_name="Ruwan", last_name="Bandara")
        role = ProjectRole.objects.create(project=self.project, role_type="Videographer", rate=60000)
        ProjectRole.objects.create(project=self.project, role_type="Editor", rate=40000)
        now = timezone.now()
        a = Assignment.objects.create(project_role=role, user=fl, from_time=now, to_time=now + timedelta(hours=8))
        fi = FreelancerInvoice.objects.create(assignment=a, amount=70000, status="approved")
        Payout.objects.create(freelancer_invoice=fi, amount=70000, paid_on=self.today)
        Expense.objects.create(project=self.project, category="travel", amount=20000)
        Expense.objects.create(project=self.project, category="travel", amount=5000)
        Expense.objects.create(project=self.project, category="studio", amount=15000)

        paid = Invoice.objects.create(project=self.project, type="deposit", amount=150000, status="paid")
        pay = Payment.objects.create(invoice=paid, amount=150000, method="online", verified=True)
        Refund.objects.create(payment=pay, amount=10000)
        Invoice.objects.create(project=self.project, type="final", amount=150000, status="unpaid",
                               due_date=self.today - timedelta(days=3))

    def test_figures(self):
        rows = {r["title"]: r for r in self.api.get(URL).data}
        r = rows["Tea Campaign"]
        self.assertEqual(r["client"], "Ceylon Foods")
        self.assertEqual(r["revenue"], 300000.0)          # the quotation total
        self.assertEqual(r["expenses"], 40000.0)
        self.assertEqual(r["crew_billed"], 70000.0)
        self.assertEqual(r["crew_paid"], 70000.0)
        self.assertEqual(r["crew_budget"], 100000.0)
        self.assertEqual(r["cost"], 110000.0)
        self.assertEqual(r["profit"], 190000.0)
        self.assertEqual(r["margin"], 63.3)
        self.assertEqual(r["forecast_cost"], 140000.0)    # the 100,000 crew budget is above the 70,000 billed
        self.assertEqual(r["forecast_profit"], 160000.0)
        self.assertEqual(r["invoiced"], 300000.0)
        self.assertEqual(r["received"], 140000.0)         # less the refund
        self.assertEqual(r["outstanding"], 160000.0)
        self.assertEqual(r["overdue_invoices"], 1)
        self.assertEqual(r["health"], "healthy")
        self.assertEqual(rows["Old job"]["health"], "no_costs")
        self.assertIsNone(rows["Old job"]["margin"])

    def test_health_flags(self):
        Expense.objects.create(project=self.project, category="other", amount=150000)  # profit 40,000 of 300,000
        self.assertEqual(self.api.get(f"{URL}{self.project.id}/").data["health"], "thin")
        Expense.objects.create(project=self.project, category="other", amount=100000)
        self.assertEqual(self.api.get(f"{URL}{self.project.id}/").data["health"], "loss")

    def test_filters(self):
        titles = lambda q: [r["title"] for r in self.api.get(f"{URL}{q}").data]
        self.assertEqual(titles("?stage=closed"), ["Old job"])
        self.assertEqual(titles("?stage=production,review"), ["Tea Campaign"])
        self.assertEqual(titles("?search=tea"), ["Tea Campaign"])
        self.assertEqual(sorted(titles("?search=ceylon")), ["Old job", "Tea Campaign"])

    def test_detail(self):
        d = self.api.get(f"{URL}{self.project.id}/").data
        self.assertEqual([(b["key"], b["amount"]) for b in d["cost_breakdown"]],
                         [("crew", 70000.0), ("travel", 25000.0), ("studio", 15000.0)])
        self.assertEqual(d["crew"][0]["person"], "Ruwan Bandara")
        self.assertEqual(d["crew"][0]["paid"], 70000.0)
        self.assertEqual([r["people"] for r in d["roles"]], [["Ruwan Bandara"], []])
        self.assertEqual([i["overdue"] for i in d["invoices"]], [False, True])
        self.assertEqual(len(d["expense_list"]), 3)

    def test_add_and_remove_expense(self):
        r = self.api.post(f"{URL}{self.project.id}/expenses/", {"category": "Equipment rental", "amount": "12500"},
                          format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["expenses"], 52500.0)
        added = Expense.objects.get(category="equipment_rental")
        self.assertTrue(AuditLog.objects.filter(action__startswith="added expense 'Equipment rental' LKR 12,500").exists())

        r = self.api.delete(f"{URL}{self.project.id}/expenses/{added.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["expenses"], 40000.0)
        other_expense = Expense.objects.create(project=self.other, category="x", amount=1)
        self.assertEqual(self.api.delete(f"{URL}{self.project.id}/expenses/{other_expense.id}/").status_code, 404)

    def test_expense_validation(self):
        r = self.api.post(f"{URL}{self.project.id}/expenses/", {"category": " ", "amount": "0"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(set(r.data), {"category", "amount"})

    def test_permissions(self):
        manager = as_user(make("dilani", "manager"))
        self.assertEqual(manager.get(URL).status_code, 200)
        self.assertEqual(manager.get(f"{URL}{self.project.id}/").status_code, 200)
        self.assertEqual(manager.post(f"{URL}{self.project.id}/expenses/", {"category": "travel", "amount": "1"},
                                      format="json").status_code, 403)
        for role in ("employee", "freelancer", "client"):
            self.assertEqual(as_user(make(f"u_{role}", role)).get(URL).status_code, 403, role)
        self.assertEqual(APIClient().get(URL).status_code, 401)
