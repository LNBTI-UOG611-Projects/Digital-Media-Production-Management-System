from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.clients.models import Client
from apps.finance.models import Expense, FreelancerInvoice, Invoice, Payment
from apps.freelancers.models import FreelancerProfile
from apps.projects.models import CallSheet, Project, ProjectRole

URL = "/api/owner/dashboard/"


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="x", role=role, **kw)


class OwnerDashboardTests(TestCase):
    def setUp(self):
        self.owner = make("nimal", "owner", first_name="Nimal")
        self.api = APIClient()
        self.api.force_authenticate(self.owner)
        self.today = timezone.localdate()
        client = Client.objects.create(client_type="company", company_name="Ceylon Foods")
        self.project = Project.objects.create(client=client, title="Tea Campaign", stage="production", is_large=True)
        Project.objects.create(client=client, title="Old job", stage="closed")

    def test_only_owner_can_see_it(self):
        for role in ("manager", "employee", "freelancer", "client"):
            api = APIClient()
            api.force_authenticate(make(f"u_{role}", role))
            self.assertEqual(api.get(URL).status_code, 403, role)
        self.assertEqual(APIClient().get(URL).status_code, 401)

    def test_kpis_and_pipeline(self):
        overdue = Invoice.objects.create(project=self.project, type="deposit", amount=100000, status="unpaid",
                                         due_date=self.today - timedelta(days=5))
        paid = Invoice.objects.create(project=self.project, type="final", amount=50000, status="paid")
        Payment.objects.create(invoice=paid, amount=50000, method="online", verified=True)
        Payment.objects.create(invoice=overdue, amount=99, method="online", verified=False)  # not verified: not revenue

        data = self.api.get(URL).data
        self.assertEqual(data["user"]["name"], "Nimal")
        self.assertEqual(data["kpis"]["revenue_this_month"], 50000.0)
        self.assertEqual(data["kpis"]["active_projects"], 1)
        self.assertEqual(data["kpis"]["unpaid_invoices_total"], 100000.0)
        self.assertEqual(data["kpis"]["unpaid_invoices_count"], 1)
        counts = {row["stage"]: row["count"] for row in data["pipeline"]}
        self.assertEqual(counts["production"], 1)
        self.assertEqual(counts["closed"], 1)
        self.assertEqual(len(data["pipeline"]), len(Project.Stage.choices))
        self.assertTrue(any(a["kind"] == "overdue_invoice" and a["ref_id"] == overdue.id for a in data["alerts"]))

    def test_payout_approval_profit_and_schedule(self):
        fl = make("ruwan", "freelancer", first_name="Ruwan", last_name="Bandara")
        FreelancerProfile.objects.create(user=fl, tier="approved")
        role = ProjectRole.objects.create(project=self.project, role_type="Videographer", rate=40000)
        now = timezone.now()
        a = Assignment.objects.create(project_role=role, user=fl, from_time=now - timedelta(hours=1), to_time=now + timedelta(hours=8))
        FreelancerInvoice.objects.create(assignment=a, amount=40000, status="submitted")
        Expense.objects.create(project=self.project, category="travel", amount=10000)
        Invoice.objects.create(project=self.project, type="deposit", amount=200000, status="paid")
        CallSheet.objects.create(project=self.project, call_time=now, notes="Hotel lobby")

        data = self.api.get(URL).data
        self.assertEqual(data["kpis"]["pending_approvals"], 1)
        self.assertEqual(data["approvals"][0]["kind"], "payout")
        self.assertEqual(data["approvals"][0]["amount"], 40000.0)
        self.assertEqual(data["profit_by_project"], [{
            "project_id": self.project.id, "title": "Tea Campaign", "client": "Ceylon Foods", "stage": "production",
            "revenue": 200000.0, "cost": 50000.0, "profit": 150000.0,
        }])
        self.assertEqual(len(data["todays_schedule"]), 1)
        self.assertEqual(data["todays_schedule"][0]["crew_count"], 1)
