from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.clients.models import ClientContact
from apps.deliverables.models import Deliverable
from apps.finance.models import Invoice, Payment
from apps.notifications.models import Notification
from apps.reports.models import AuditLog

from .testbase import make
from .base import EditCase

TODAY = lambda: str(timezone.localdate())  # noqa: E731


class BillingCase(EditCase):
    def invoice(self, project=None, kind="deposit", lines=None, **extra):
        lines = lines or [{"description": "Deposit", "quantity": 1, "unit_price": "50000"}]
        return self.post(f"projects/{(project or self.small).id}/invoices/", {"type": kind, "items": lines, **extra})

    def pay(self, inv_id, amount, **extra):
        return self.post(f"invoices/{inv_id}/payments/", {"amount": str(amount), "method": "bank_transfer", "paid_on": TODAY(), "reference": "TX1", **extra})


class InvoiceTests(BillingCase):
    def test_create_totals_the_lines_and_tells_the_client(self):
        contact = make("cl", "client")
        ClientContact.objects.create(client=self.company, user=contact)
        r = self.invoice(lines=[{"description": "Shoot day", "quantity": 2, "unit_price": "30000"},
                                {"description": "Editing hours", "quantity": "3.5", "unit_price": "2000"}], due_date="2026-12-20")
        self.assertEqual(r.status_code, 201)
        inv = Invoice.objects.get(pk=r.data["id"])
        self.assertEqual((inv.amount, inv.status, inv.items.count()), (Decimal("67000.00"), "unpaid", 2))
        self.assertTrue(Notification.objects.filter(user=contact, message__contains="67,000.00").exists())

    def test_one_live_invoice_of_each_type(self):
        first = self.invoice().data["id"]
        self.assertIn("type", self.invoice().data)
        self.assertIn("type", self.invoice(kind="extra").data)
        self.post(f"invoices/{first}/cancel/", {"reason": "Wrong amount"})
        self.assertEqual(self.invoice().status_code, 201)

    def test_edit_while_unpaid_but_not_below_what_was_paid(self):
        inv = self.invoice().data["id"]
        self.pay(inv, 20000)
        r = self.patch(f"invoices/{inv}/", {"items": [{"description": "Deposit", "unit_price": "15000"}]})
        self.assertIn("20,000.00", str(r.data["items"]))
        r = self.patch(f"invoices/{inv}/", {"items": [{"description": "Deposit", "unit_price": "20000"}]})
        self.assertEqual(r.data["status"], "paid")  # lowering the total to what was paid settles it
        self.assertEqual(self.patch(f"invoices/{inv}/", {"due_date": "2026-12-31"}).status_code, 400)  # paid: read-only

    def test_cancel_needs_a_reason_and_no_payments(self):
        inv = self.invoice().data["id"]
        self.assertIn("reason", self.post(f"invoices/{inv}/cancel/").data)
        pay = self.pay(inv, 100).data["id"]
        self.assertIn("Void", self.post(f"invoices/{inv}/cancel/", {"reason": "Duplicate"}).data["detail"])
        self.post(f"payments/{pay}/void/", {"reason": "Typed twice"})
        self.assertEqual(self.post(f"invoices/{inv}/cancel/", {"reason": "Duplicate"}).data["status"], "cancelled")
        self.assertEqual(self.pay(inv, 1).status_code, 400)

    def test_no_new_invoices_once_paid_or_cancelled(self):
        for stage in ("paid", "cancelled"):
            self.set_stage(self.small, stage)
            self.assertEqual(self.invoice().status_code, 400)

    def test_employee_gets_403(self):
        emp = self.employee("emp")
        self.assertEqual(self.invoice().status_code, 201)
        inv = Invoice.objects.get()
        self.api.force_authenticate(emp)
        self.assertEqual(self.invoice().status_code, 403)
        self.assertEqual(self.get("invoices/").status_code, 403)
        self.assertEqual(self.pay(inv.id, 1).status_code, 403)
        self.assertEqual(self.post(f"invoices/{inv.id}/cancel/", {"reason": "mine"}).status_code, 403)


class PaymentMathTests(BillingCase):
    def setUp(self):
        super().setUp()
        self.inv = self.invoice(lines=[{"description": "Deposit", "unit_price": "100000"}]).data["id"]

    def detail(self):
        return self.get(f"invoices/{self.inv}/").data

    def test_partial_payments_reduce_the_balance_until_paid(self):
        r = self.pay(self.inv, "30000.50")
        self.assertEqual((r.data["invoice_status"], r.data["balance"]), ("partially_paid", Decimal("69999.50")))
        self.assertIn("amount", self.pay(self.inv, "69999.51").data)  # more than the balance
        r = self.pay(self.inv, "69999.50", method="cash")
        self.assertEqual((r.data["invoice_status"], r.data["balance"]), ("paid", Decimal("0.00")))
        d = self.detail()
        self.assertEqual((d["paid"], d["balance"], d["can_pay"]), (Decimal("100000.00"), Decimal("0.00"), False))
        self.assertEqual(self.pay(self.inv, 1).status_code, 400)
        self.assertTrue(AuditLog.objects.filter(action__contains="is now paid").exists())

    def test_void_and_edit_recalculate(self):
        a = self.pay(self.inv, 60000).data["id"]
        b = self.pay(self.inv, 40000).data["id"]
        self.assertEqual(Invoice.objects.get().status, "paid")
        r = self.post(f"payments/{b}/void/", {"reason": "Cheque bounced"})
        self.assertEqual((r.data["invoice_status"], r.data["balance"]), ("partially_paid", Decimal("40000.00")))
        self.assertEqual(Payment.objects.get(pk=b).status, "void")  # kept, not deleted
        self.assertEqual(self.patch(f"payments/{b}/", {"amount": "1"}).status_code, 400)  # void: read-only
        self.assertIn("100,000.00", str(self.patch(f"payments/{a}/", {"amount": "100000.01"}).data))
        r = self.patch(f"payments/{a}/", {"amount": "100000", "reference": "TX9"})
        self.assertEqual((r.data["invoice_status"], r.data["balance"]), ("paid", Decimal("0.00")))
        r = self.patch(f"payments/{a}/", {"amount": "99999"})
        self.assertEqual(r.data["invoice_status"], "partially_paid")

    def test_payment_validation(self):
        self.assertIn("amount", self.pay(self.inv, 0).data)
        self.assertIn("method", self.pay(self.inv, 10, method="barter").data)
        self.assertIn("paid_on", self.pay(self.inv, 10, paid_on=str(timezone.localdate() + timedelta(days=2))).data)
        self.assertIn("reason", self.post(f"payments/{self.pay(self.inv, 10).data['id']}/void/").data)


class StageGateTests(BillingCase):
    """Payments feed the existing gates: deposit paid before Confirmed, every live invoice paid before Paid."""

    def advance(self, user=None, **body):
        return self.post(f"projects/{self.small.id}/advance/", body, user=user)

    def test_deposit_payment_opens_the_confirmed_gate(self):
        inv = self.invoice().data["id"]
        self.pay(inv, 25000)
        self.assertIn("deposit", self.advance().data["detail"])  # half paid is not paid
        self.pay(inv, 25000)
        self.assertEqual(self.advance().data["stage"], "confirmed")

    def test_voiding_the_deposit_closes_the_gate_again(self):
        inv = self.invoice().data["id"]
        pay = self.pay(inv, 50000).data["id"]
        self.post(f"payments/{pay}/void/", {"reason": "Bounced"})
        self.assertEqual(self.advance().status_code, 400)

    def test_owner_waiver_still_works_without_any_invoice(self):
        self.assertEqual(self.advance(waive_deposit=True).status_code, 400)  # manager cannot waive
        self.assertEqual(self.advance(user=self.owner, waive_deposit=True).data["stage"], "confirmed")

    def test_paid_gate_counts_live_invoices_only(self):
        self.set_stage(self.small, "delivered")
        self.assertIn("no invoices", self.advance().data["detail"])
        dep = self.invoice().data["id"]
        fin = self.invoice(kind="final", lines=[{"description": "Balance", "unit_price": "80000"}]).data["id"]
        self.pay(dep, 50000)
        self.assertIn("Not every invoice", self.advance().data["detail"])
        self.post(f"invoices/{fin}/cancel/", {"reason": "Waived as goodwill"})
        self.assertEqual(self.advance().data["stage"], "paid")
        # once Paid, payments are history
        pay = Payment.objects.get().id
        self.assertEqual(self.post(f"payments/{pay}/void/", {"reason": "late"}).status_code, 400)

    def test_project_page_shows_balances(self):
        inv = self.invoice().data["id"]
        self.pay(inv, 10000)
        row = self.get(f"projects/{self.small.id}/").data["invoices"][0]
        self.assertEqual((row["id"], row["paid"], row["balance"], row["status"]), (inv, Decimal("10000.00"), Decimal("40000.00"), "partially_paid"))

    def test_deliverables_gate_unchanged(self):
        self.set_stage(self.small, "review")
        Deliverable.objects.create(project=self.small, name="Film", type="video", status="in_review")
        self.assertEqual(self.advance().status_code, 400)
