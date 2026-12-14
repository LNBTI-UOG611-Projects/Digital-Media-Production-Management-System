from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.clients.models import ClientContact
from apps.notifications.models import Notification
from apps.sales.models import Package, Quotation

from .testbase import make
from .base import EditCase


def soon(days=14):
    return str(timezone.localdate() + timedelta(days=days))


class QuotationTests(EditCase):
    def draft(self, **extra):
        body = {"client": self.company.id, "service_type": "Wedding film", "event_date": "2026-12-20", "expiry": soon(),
                "items": [{"description": "Videographer day", "quantity": 2, "unit_price": "45000"},
                          {"description": "Drone footage", "quantity": "1.5", "unit_price": "10000.333"}]}
        return self.post("quotations/", {**body, **extra})

    def test_totals_are_quantity_times_price_rounded_to_cents(self):
        r = self.draft()
        self.assertEqual(r.status_code, 201)
        q = Quotation.objects.get(pk=r.data["id"])
        # 2 x 45,000 = 90,000.00 ; 1.5 x 10,000.33 = 15,000.495 -> 15,000.50
        self.assertEqual([i.amount for i in q.items.order_by("id")], [Decimal("90000.00"), Decimal("15000.50")])
        self.assertEqual(q.total, Decimal("105000.50"))
        self.assertEqual((q.status, q.enquiry.client, q.enquiry.service_type), ("draft", self.company, "Wedding film"))

    def test_package_lines_use_the_package_price(self):
        pkg = Package.objects.create(name="Gold wedding", base_price=250000)
        r = self.draft(items=[{"package": pkg.id, "quantity": 1}])
        self.assertEqual(Quotation.objects.get(pk=r.data["id"]).total, Decimal("250000.00"))
        self.assertEqual(self.get(f"quotations/{r.data['id']}/").data["items"][0]["description"], "Gold wedding")

    def test_line_and_header_validation(self):
        self.assertIn("items", self.draft(items=[]).data)
        bad = self.draft(items=[{"description": "", "unit_price": 1}, {"description": "x", "quantity": 0, "unit_price": 1},
                                {"description": "y", "unit_price": "-4"}]).data["items"]
        self.assertEqual(len(bad), 3)
        self.assertIn("Line 2", str(bad[1]))
        self.assertIn("items", self.draft(items=[{"description": "Free", "unit_price": 0}]).data)  # total must be > 0
        self.assertIn("expiry", self.draft(expiry=soon(-1)).data)
        self.assertIn("service_type", self.draft(service_type="").data)

    def test_edit_only_while_draft_then_send_and_accept(self):
        qid = self.draft().data["id"]
        r = self.patch(f"quotations/{qid}/", {"items": [{"description": "Photographer", "quantity": 3, "unit_price": "20000"}]})
        self.assertEqual(r.data["total"], Decimal("60000.00"))
        contact = make("cl", "client")
        ClientContact.objects.create(client=self.company, user=contact)
        self.assertEqual(self.post(f"quotations/{qid}/decision/", {"decision": "accepted"}).status_code, 400)  # not sent yet
        self.assertEqual(self.post(f"quotations/{qid}/send/").data["status"], "sent")
        self.assertTrue(Notification.objects.filter(user=contact, message__contains="60,000.00").exists())
        self.assertEqual(self.patch(f"quotations/{qid}/", {"service_type": "Changed"}).status_code, 400)
        self.assertEqual(self.post(f"quotations/{qid}/send/").status_code, 400)
        self.assertEqual(self.post(f"quotations/{qid}/decision/", {"decision": "accepted"}).data["status"], "accepted")
        self.assertEqual([q["id"] for q in self.get("projects/quotations/").data["results"]], [qid])  # shows in New project
        self.assertEqual(self.post(f"quotations/{qid}/decision/", {"decision": "rejected"}).status_code, 400)

    def test_enquiry_is_quoted_only_after_sending(self):
        qid = self.draft().data["id"]
        enquiry = lambda: Quotation.objects.select_related("enquiry").get(pk=qid).enquiry  # noqa: E731
        self.assertEqual(enquiry().status, "in_review")  # a draft does not make the enquiry quoted
        self.post(f"quotations/{qid}/send/")
        self.assertEqual(enquiry().status, "quoted")
        self.assertIsNotNone(Quotation.objects.get(pk=qid).sent_at)
        self.post(f"quotations/{qid}/decision/", {"decision": "accepted"})
        self.assertEqual(enquiry().status, "accepted")

    def test_expired_quotation_cannot_be_accepted(self):
        qid = self.draft().data["id"]
        self.post(f"quotations/{qid}/send/")
        Quotation.objects.filter(pk=qid).update(expiry=timezone.localdate() - timedelta(days=1))
        self.assertIn("expired", self.post(f"quotations/{qid}/decision/", {"decision": "accepted"}).data["detail"])
        self.assertEqual(self.post(f"quotations/{qid}/decision/", {"decision": "rejected", "reason": "Too slow"}).data["status"], "rejected")

    def test_archived_client_and_permissions(self):
        self.company.status = "archived"
        self.company.save()
        self.assertIn("client", self.draft().data)
        emp = self.employee("emp")
        self.assertEqual(self.get("quotations/", user=emp).status_code, 403)
        self.assertEqual(self.post("quotations/", {}, user=emp).status_code, 403)
