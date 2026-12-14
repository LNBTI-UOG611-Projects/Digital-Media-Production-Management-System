from datetime import date, timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.chatbot.models import ChatMessage, ChatSession, FaqArticle
from apps.clients.models import Client, ClientContact
from apps.deliverables.models import Deliverable, DeliverableVersion, ProofComment, RevisionRequest
from apps.finance.models import Invoice, InvoiceItem, Payment
from apps.notifications.models import Notification
from apps.projects.models import Project, ProjectComment, ProjectRole
from apps.ratings.models import Rating
from apps.sales.models import AddOn, Enquiry, Package, Quotation, QuotationItem


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="Lova@1234", role=role, **kw)


class ClientApiTestCase(TestCase):
    """Two clients. "Me" (Ceylon Tea) has a project in review with one deliverable visible to me."""

    def setUp(self):
        now = timezone.now()
        self.manager = make("dilani", "manager")
        self.editor = make("tharindu", "employee", first_name="Tharindu")
        self.me = make("ceylontea", "client", first_name="Amal")
        self.client_co = Client.objects.create(client_type="company", company_name="Ceylon Tea")
        ClientContact.objects.create(client=self.client_co, user=self.me)

        self.other = make("othercorp", "client")
        self.other_co = Client.objects.create(client_type="company", company_name="Other Corp")
        ClientContact.objects.create(client=self.other_co, user=self.other)

        package = Package.objects.create(name="Professional", service_type="Videography", base_price=Decimal("180000"), revision_limit=1)
        enquiry = Enquiry.objects.create(client=self.client_co, service_type="Videography", status="accepted")
        self.accepted_quote = Quotation.objects.create(enquiry=enquiry, total=Decimal("180000"), status="accepted")
        QuotationItem.objects.create(quotation=self.accepted_quote, package=package, amount=Decimal("180000"))

        self.project = Project.objects.create(client=self.client_co, title="Spring TVC", stage="review", quotation=self.accepted_quote)
        self.other_project = Project.objects.create(client=self.other_co, title="Other job", stage="review")

        role = ProjectRole.objects.create(project=self.project, role_type="Editor")
        self.assignment = Assignment.objects.create(project_role=role, user=self.editor, from_time=now, to_time=now + timedelta(hours=4))

        self.tvc = Deliverable.objects.create(project=self.project, name="30s spot", type="video", status="in_review")
        self.v1 = DeliverableVersion.objects.create(deliverable=self.tvc, submitted_by=self.editor, version_no=1, proof_link="https://x.io/v1", visibility="client_visible")
        self.hidden = Deliverable.objects.create(project=self.project, name="Cut-down", type="video", status="in_review")
        DeliverableVersion.objects.create(deliverable=self.hidden, submitted_by=self.editor, version_no=1, proof_link="https://x.io/internal", visibility="internal")
        self.other_deliverable = Deliverable.objects.create(project=self.other_project, name="Theirs", type="video", status="in_review")
        DeliverableVersion.objects.create(deliverable=self.other_deliverable, submitted_by=self.editor, version_no=1, proof_link="https://x.io/o", visibility="client_visible")

        ProjectComment.objects.create(project=self.project, author=self.manager, client_visible=True, body="Shoot done!")
        ProjectComment.objects.create(project=self.project, author=self.manager, client_visible=False, body="Internal: client is slow")

        self.api = APIClient()
        self.api.force_authenticate(self.me)

    def team_notes(self, kind):
        return Notification.objects.filter(user=self.manager, kind=kind)


class AccessTests(ClientApiTestCase):
    URLS = ["/api/client/dashboard/", "/api/client/projects/", "/api/client/quotations/", "/api/client/invoices/"]

    def test_anonymous_is_rejected(self):
        for url in self.URLS:
            self.assertEqual(APIClient().get(url).status_code, 401, url)

    def test_other_roles_are_rejected(self):
        api = APIClient()
        api.force_authenticate(self.editor)
        for url in self.URLS:
            self.assertEqual(api.get(url).status_code, 403, url)

    def test_client_without_company_gets_clear_message(self):
        lonely = make("lonely", "client")
        api = APIClient()
        api.force_authenticate(lonely)
        res = api.get("/api/client/projects/")
        self.assertEqual(res.status_code, 403)
        self.assertIn("not been set up", res.json()["detail"])

    def test_cannot_see_or_touch_another_clients_data(self):
        self.assertEqual([p["id"] for p in self.api.get("/api/client/projects/").json()], [self.project.id])
        self.assertEqual(self.api.get(f"/api/client/projects/{self.other_project.id}/").status_code, 404)
        self.assertEqual(self.api.post(f"/api/client/deliverables/{self.other_deliverable.id}/approve/").status_code, 404)


class ProjectTests(ClientApiTestCase):
    def test_detail_shows_only_client_visible_work(self):
        data = self.api.get(f"/api/client/projects/{self.project.id}/").json()
        self.assertEqual(data["package"], "Professional")
        self.assertEqual(data["revision_limit"], 1)
        by_name = {d["name"]: d for d in data["deliverables"]}
        self.assertEqual(by_name["30s spot"]["latest_version"]["proof_link"], "https://x.io/v1")
        self.assertTrue(by_name["30s spot"]["can_respond"])
        self.assertIsNone(by_name["Cut-down"]["latest_version"])  # internal version stays hidden
        self.assertFalse(by_name["Cut-down"]["can_respond"])
        self.assertEqual([u["body"] for u in data["updates"]], ["Shoot done!"])
        self.assertEqual(data["crew"], [{"assignment_id": self.assignment.id, "name": "Tharindu", "role_type": "Editor", "my_rating": None}])

    def test_dashboard(self):
        data = self.api.get("/api/client/dashboard/").json()
        self.assertEqual(data["client_name"], "Ceylon Tea")
        self.assertEqual([d["deliverable_id"] for d in data["to_review"]], [self.tvc.id])
        self.assertEqual([p["id"] for p in data["active_projects"]], [self.project.id])


class DeliverableActionTests(ClientApiTestCase):
    def test_approve(self):
        res = self.api.post(f"/api/client/deliverables/{self.tvc.id}/approve/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["status"], "approved")
        self.assertEqual(self.team_notes("deliverable_approved").count(), 1)
        # cannot answer twice
        self.assertEqual(self.api.post(f"/api/client/deliverables/{self.tvc.id}/approve/").status_code, 400)

    def test_cannot_respond_to_internal_version(self):
        self.assertEqual(self.api.post(f"/api/client/deliverables/{self.hidden.id}/approve/").status_code, 400)

    def test_request_changes_records_round_and_comment(self):
        res = self.api.post(f"/api/client/deliverables/{self.tvc.id}/request-changes/", {"comment": "Logo appears too late at 0:12."})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["status"], "changes_requested")
        self.assertEqual(res.json()["revisions_used"], 1)
        rr = RevisionRequest.objects.get()
        self.assertEqual((rr.round_no, rr.billable), (1, False))
        self.assertEqual(ProofComment.objects.get().comment_text, "Logo appears too late at 0:12.")
        self.assertEqual(self.team_notes("revision_requested").count(), 1)

    def test_round_over_package_limit_is_billable(self):
        RevisionRequest.objects.create(version=self.v1, round_no=1)
        v2 = DeliverableVersion.objects.create(deliverable=self.tvc, submitted_by=self.editor, version_no=2, proof_link="https://x.io/v2", visibility="client_visible")
        self.api.post(f"/api/client/deliverables/{self.tvc.id}/request-changes/", {"comment": "Music still too loud here."})
        rr = RevisionRequest.objects.get(version=v2)
        self.assertEqual((rr.round_no, rr.billable), (2, True))
        self.assertIn("may be billed", self.team_notes("revision_requested").get().message)

    def test_change_request_needs_a_comment(self):
        res = self.api.post(f"/api/client/deliverables/{self.tvc.id}/request-changes/", {"comment": "no"})
        self.assertEqual(res.status_code, 400)
        self.assertIn("comment", res.json())
        self.assertFalse(RevisionRequest.objects.exists())


class RatingTests(ClientApiTestCase):
    def test_rate_and_update(self):
        url = f"/api/client/assignments/{self.assignment.id}/rate/"
        self.assertEqual(self.api.post(url, {"overall": 5, "comment": "Great"}).status_code, 201)
        self.assertEqual(Notification.objects.filter(user=self.editor, kind="rating_received").count(), 1)
        self.assertEqual(self.api.post(url, {"overall": 4}).status_code, 200)
        rating = Rating.objects.get()
        self.assertEqual((rating.rater_type, int(rating.overall)), ("client", 4))

    def test_rating_rules(self):
        url = f"/api/client/assignments/{self.assignment.id}/rate/"
        self.assertEqual(self.api.post(url, {"overall": 6}).status_code, 400)
        self.project.stage = "production"
        self.project.save()
        self.assertEqual(self.api.post(url, {"overall": 5}).status_code, 400)


class QuotationTests(ClientApiTestCase):
    def setUp(self):
        super().setUp()
        enquiry = Enquiry.objects.create(client=self.client_co, service_type="Photography", status="quoted")
        self.sent = Quotation.objects.create(enquiry=enquiry, version=2, total=Decimal("90000"), status="sent", expiry=date.today() + timedelta(days=7))
        Quotation.objects.create(enquiry=enquiry, version=3, status="draft")
        Quotation.objects.create(enquiry=enquiry, version=1, status="superseded")

    def test_list_hides_drafts_and_superseded(self):
        statuses = sorted(q["status"] for q in self.api.get("/api/client/quotations/").json())
        self.assertEqual(statuses, ["accepted", "sent"])

    def test_accept(self):
        res = self.api.post(f"/api/client/quotations/{self.sent.id}/respond/", {"response": "accepted"})
        self.assertEqual(res.status_code, 200)
        self.sent.refresh_from_db()
        self.assertEqual((self.sent.status, self.sent.enquiry.status), ("accepted", "accepted"))
        self.assertEqual(self.team_notes("quotation_accepted").count(), 1)
        self.assertEqual(self.api.post(f"/api/client/quotations/{self.sent.id}/respond/", {"response": "rejected"}).status_code, 400)

    def test_decline_with_reason(self):
        self.api.post(f"/api/client/quotations/{self.sent.id}/respond/", {"response": "rejected", "reason": "Too expensive"})
        self.sent.refresh_from_db()
        self.assertEqual(self.sent.status, "rejected")
        self.assertIn("Too expensive", self.team_notes("quotation_rejected").get().message)

    def test_cannot_accept_expired(self):
        self.sent.expiry = date.today() - timedelta(days=1)
        self.sent.save()
        self.assertEqual(self.api.post(f"/api/client/quotations/{self.sent.id}/respond/", {"response": "accepted"}).status_code, 400)


class InvoiceTests(ClientApiTestCase):
    def test_paid_counts_only_verified_payments(self):
        inv = Invoice.objects.create(project=self.project, type="deposit", amount=Decimal("100000"), status="unpaid")
        Payment.objects.create(invoice=inv, amount=Decimal("30000"), method="bank", verified=True)
        Payment.objects.create(invoice=inv, amount=Decimal("50000"), method="bank", verified=False)
        Invoice.objects.create(project=self.other_project, type="deposit", amount=Decimal("1"))
        data = self.api.get("/api/client/invoices/").json()
        self.assertEqual(len(data), 1)
        self.assertEqual((data[0]["paid"], data[0]["balance"]), ("30000.00", "70000.00"))


class EnquiryRequestTests(ClientApiTestCase):
    def setUp(self):
        super().setUp()
        self.owner = make("nimal", "owner")
        self.package = Package.objects.get(name="Professional")
        self.addon = AddOn.objects.create(name="Drone", price=Decimal("15000"))
        self.old_addon = AddOn.objects.create(name="Old", price=Decimal("1"), is_active=False)

    def booking(self, **extra):
        body = {"request_type": "booking", "service_type": "Videography", "package": self.package.id, "addons": [self.addon.id],
                "title": "Launch film", "brief": "A two minute film for our new tea range launch.", "audience": "Young adults",
                "event_date": str(timezone.localdate() + timedelta(days=20)), "budget": "250000",
                "reference_links": "https://example.com/a\nhttps://example.com/b", **extra}
        return self.api.post("/api/client/enquiries/", body, format="json")

    def test_booking_is_saved_and_owner_and_manager_are_asked_to_decide(self):
        r = self.booking()
        self.assertEqual(r.status_code, 201, r.content)
        e = Enquiry.objects.get(pk=r.json()["id"])
        self.assertEqual((e.client, e.request_type, e.status, e.source, e.package), (self.client_co, "booking", "new", "client_portal", self.package))
        self.assertEqual(list(e.addons.all()), [self.addon])
        self.assertIn("Launch film", e.details)
        self.assertIn("Estimate: LKR 195,000.00", e.details)
        for user, link in ((self.owner, f"/owner/enquiries?id={e.id}"), (self.manager, f"/manager/enquiries?id={e.id}")):
            n = Notification.objects.get(user=user, kind="enquiry")
            self.assertEqual((n.title, n.link), ("New booking request", link))
        self.assertFalse(Notification.objects.filter(user=self.editor).exists())

    def test_rules(self):
        self.assertIn("event_date", self.booking(event_date=None).json())
        self.assertIn("event_date", self.booking(event_date=str(timezone.localdate() - timedelta(days=1))).json())
        self.assertIn("package", self.booking(package=None).json())
        voice = Package.objects.create(name="Radio spot", service_type="Voice-over", base_price=Decimal("30000"))
        self.assertIn("Voice-over", self.booking(package=voice.id).json()["package"][0])  # a package from another service
        self.assertIn("addons", self.booking(addons=[self.old_addon.id]).json())
        self.assertIn("brief", self.booking(brief="short").json())
        self.assertIn("reference_links", self.booking(reference_links="example.com").json())
        r = self.booking(request_type="quotation", event_date=None)  # a quotation request needs no date
        self.assertEqual(r.status_code, 201, r.content)

    def test_general_question_needs_only_a_message(self):
        r = self.api.post("/api/client/enquiries/", {"request_type": "inquiry", "service_type": "Voice-over", "message": "Do you record in Tamil too?"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(Enquiry.objects.get(pk=r.json()["id"]).details, "Do you record in Tamil too?")
        self.assertEqual(Notification.objects.get(user=self.owner).title, "New question from a client")

    def test_only_clients(self):
        api = APIClient()
        api.force_authenticate(self.manager)
        self.assertEqual(api.post("/api/client/enquiries/", {}, format="json").status_code, 403)


class PaymentTests(ClientApiTestCase):
    CARD = {"card_name": "Amal Perera", "card_number": "4242 4242 4242 4242", "expiry": "12/40", "cvc": "123"}

    def setUp(self):
        super().setUp()
        self.inv = Invoice.objects.create(project=self.project, type="deposit", amount=Decimal("100000"), status="unpaid")
        InvoiceItem.objects.create(invoice=self.inv, description="Deposit", quantity=1, unit_price=Decimal("100000"), amount=Decimal("100000"))

    def url(self, tail=""):
        return f"/api/client/invoices/{self.inv.id}/{tail}"

    def slip(self, amount, **extra):
        body = {"amount": str(amount), "paid_on": str(timezone.localdate()), "reference": "TT-1", "slip_link": "https://drive.google.com/slip", **extra}
        return self.api.post(self.url("slips/"), body, format="json")

    def test_detail_has_lines_and_bill_to_but_not_other_clients_invoices(self):
        d = self.api.get(self.url()).json()
        self.assertEqual((d["items"][0]["description"], d["bill_to"]["name"], d["can_pay"], d["payable"]), ("Deposit", "Ceylon Tea", True, "100000.00"))
        other = Invoice.objects.create(project=self.other_project, type="deposit", amount=Decimal("5"))
        self.assertEqual(self.api.get(f"/api/client/invoices/{other.id}/").status_code, 404)
        self.assertEqual(self.api.post(f"/api/client/invoices/{other.id}/pay/", {**self.CARD, "amount": "1"}, format="json").status_code, 404)

    def test_card_deposit_waits_for_the_managers_check(self):
        r = self.api.post(self.url("pay/"), {**self.CARD, "amount": "100000"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertTrue(r.json()["reference"].startswith("TEST-4242-"))
        self.assertFalse(r.json()["confirmed"])
        inv = r.json()["invoice"]
        self.assertEqual((inv["status"], inv["paid"], inv["pending"]), ("unpaid", "0.00", "100000.00"))
        self.assertEqual(inv["payments"][0]["state"], "awaiting_confirmation")
        self.assertTrue(self.team_notes("payment").exists())
        self.assertEqual(self.api.post(self.url("pay/"), {**self.CARD, "amount": "1"}, format="json").status_code, 400)  # all sent
        manager = APIClient()
        manager.force_authenticate(self.manager)
        payment = Payment.objects.get()
        self.assertEqual(manager.post(f"/api/manager/payments/{payment.id}/approve/").status_code, 200)
        self.inv.refresh_from_db()
        self.assertEqual(self.inv.status, "paid")

    def test_card_on_a_final_invoice_counts_at_once(self):
        self.inv.type = "final"
        self.inv.save()
        r = self.api.post(self.url("pay/"), {**self.CARD, "amount": "40000"}, format="json")
        inv = r.json()["invoice"]
        self.assertTrue(r.json()["confirmed"])
        self.assertEqual((inv["status"], inv["paid"], inv["balance"]), ("partially_paid", "40000.00", "60000.00"))
        self.assertEqual(inv["payments"][0]["state"], "confirmed")
        r = self.api.post(self.url("pay/"), {**self.CARD, "amount": "60000"}, format="json")
        self.assertEqual(r.json()["invoice"]["status"], "paid")

    def test_card_errors(self):
        post = lambda **kw: self.api.post(self.url("pay/"), {**self.CARD, "amount": "100", **kw}, format="json")  # noqa: E731
        self.assertIn("card_number", post(card_number="4000 0000 0000 0002").json())  # declined test card
        self.assertIn("card_number", post(card_number="4111 1111 1111 1112").json())  # fails the check digit
        self.assertIn("expiry", post(expiry="01/20").json())
        self.assertIn("cvc", post(cvc="1").json())
        self.assertIn("amount", post(amount="100000.01").json())
        self.assertFalse(Payment.objects.exists())
        with self.settings(PAYMENTS_TEST_MODE=False):
            self.assertEqual(post().status_code, 400)

    def test_slip_waits_for_staff_and_holds_back_its_amount(self):
        r = self.slip(70000)
        self.assertEqual(r.status_code, 201, r.content)
        inv = r.json()["invoice"]
        self.assertEqual((inv["status"], inv["paid"], inv["pending"], inv["payable"]), ("unpaid", "0.00", "70000.00", "30000.00"))
        self.assertEqual(inv["payments"][0]["state"], "awaiting_confirmation")
        self.assertFalse(Payment.objects.get().verified)
        self.assertIn("amount", self.slip(30000.01).json())  # more than is left after the pending slip
        self.assertEqual(self.team_notes("payment").count(), 1)

    def test_slip_validation(self):
        bad = self.slip(10, slip_link="not a link", paid_on=str(timezone.localdate() + timedelta(days=1))).json()
        self.assertEqual(set(bad), {"slip_link", "paid_on"})
        self.assertIn("amount", self.slip(0).json())

    def test_staff_approve_or_reject_a_slip(self):
        staff = APIClient()
        staff.force_authenticate(self.manager)
        a = self.slip(60000).json()["payment"]
        b = self.slip(40000).json()["payment"]
        self.assertEqual(staff.post(f"/api/manager/payments/{b}/reject/", {}, format="json").status_code, 400)  # needs a reason
        r = staff.post(f"/api/manager/payments/{b}/reject/", {"reason": "No money arrived"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        r = staff.post(f"/api/manager/payments/{a}/approve/", format="json")
        self.assertEqual((r.status_code, r.json()["invoice_status"]), (200, "partially_paid"))
        self.assertEqual(staff.post(f"/api/manager/payments/{a}/approve/", format="json").status_code, 400)  # already approved
        d = self.api.get(self.url()).json()
        self.assertEqual((d["paid"], d["pending"], d["payable"]), ("60000.00", "0.00", "40000.00"))
        self.assertEqual({p["state"] for p in d["payments"]}, {"confirmed", "rejected"})
        self.assertEqual([p["note"] for p in d["payments"] if p["state"] == "rejected"], ["No money arrived"])
        self.assertTrue(Notification.objects.filter(user=self.me, title="Payment slip rejected").exists())
        self.assertEqual(self.api.post(f"/api/manager/payments/{a}/approve/").status_code, 403)  # clients cannot approve

    def test_payment_options(self):
        d = self.api.get("/api/client/invoices/payment-options/").json()
        self.assertTrue(d["card"]["test_mode"])
        self.assertIn("account_number", d["bank"])


class ChatTests(ClientApiTestCase):
    def setUp(self):
        super().setUp()
        FaqArticle.objects.create(question="How many revisions are included in a package?", answer="Each package includes a set number of revision rounds.")
        FaqArticle.objects.create(question="How do I pay an invoice?", answer="Pay by bank transfer and upload the slip.")

    def test_bot_answers_from_faq(self):
        res = self.api.post("/api/client/chat/", {"message": "How many revisions do I get?"})
        self.assertEqual(res.status_code, 201)
        bot = res.json()["messages"][-1]
        self.assertEqual(bot["sender"], "bot")
        self.assertIn("revision rounds", bot["text"])
        session = res.json()["session"]
        res = self.api.post("/api/client/chat/", {"message": "Can I bring my dog?", "session": session})
        self.assertIn("Talk to a person", res.json()["messages"][-1]["text"])
        self.assertEqual(ChatMessage.objects.filter(session_id=session).count(), 4)

    def test_handover_silences_bot_and_tells_team(self):
        session = self.api.post("/api/client/chat/", {"message": "Hello there"}).json()["session"]
        res = self.api.post(f"/api/client/chat/{session}/handover/")
        self.assertTrue(res.json()["handed_off"])
        self.assertEqual(self.team_notes("chat_handover").count(), 1)
        res = self.api.post("/api/client/chat/", {"message": "Are you there?", "session": session})
        self.assertEqual([m["sender"] for m in res.json()["messages"]], ["client"])

    def test_cannot_read_someone_elses_chat(self):
        theirs = ChatSession.objects.create(user=self.other, audience="client")
        self.assertEqual(self.api.get(f"/api/client/chat/{theirs.id}/").status_code, 404)
        self.assertEqual(self.api.post("/api/client/chat/", {"message": "hi", "session": theirs.id}).status_code, 404)
