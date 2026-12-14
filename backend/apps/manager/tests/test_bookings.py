from datetime import date, timedelta
from decimal import Decimal

from apps.projects.models import Project
from apps.sales.models import Enquiry, Quotation

from .testbase import ManagerCase


class BookingTests(ManagerCase):
    def setUp(self):
        super().setUp()
        self.day = date.today() + timedelta(days=10)
        self.booking = Enquiry.objects.create(client=self.company, request_type="booking", service_type="Photography", event_date=self.day,
                                              budget=Decimal("80000"), details="Project: Launch shoot\n\nPhotos of the launch.")
        self.question = Enquiry.objects.create(client=self.company, request_type="inquiry", service_type="General inquiry", details="Do you travel?")
        Enquiry.objects.create(client=self.company, request_type="booking", service_type="Videography", status="declined")

    def test_manager_sees_open_bookings_without_a_quotation(self):
        data = self.get("bookings/?request_type=booking").json()
        self.assertEqual([r["id"] for r in data["results"]], [self.booking.id])
        row = data["results"][0]
        self.assertEqual((row["client"]["name"], row["service"], row["quotations"], row["can_make_project"]), ("Test Co", "Photography", 0, True))
        self.assertEqual(data["open"], {"quotation": 0, "booking": 1, "inquiry": 1})
        self.assertEqual(len(self.get("bookings/?request_type=booking&show=all").json()["results"]), 2)

    def test_booking_becomes_a_project_once(self):
        res = self.post(f"bookings/{self.booking.id}/project/", {"title": "Launch shoot"})
        self.assertEqual(res.status_code, 201)
        p = Project.objects.get(pk=res.json()["id"])
        self.assertEqual((p.client, p.title, p.start_date, p.budget, p.stage, p.quotation), (self.company, "Launch shoot", self.day, Decimal("80000"), "quoted", None))
        self.assertIn("Photos of the launch.", p.notes)
        self.assertEqual(p.enquiry_id, self.booking.id)
        self.assertEqual(self.get(f"bookings/{self.booking.id}/").json()["project_id"], p.id)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.status, "accepted")
        self.assertEqual(self.post(f"bookings/{self.booking.id}/project/").status_code, 400)
        self.assertEqual(Project.objects.filter(client=self.company).count(), 3)  # the 2 from setUp + this one

    def quote(self, enquiry, **extra):
        body = {"enquiry": enquiry.id, "service_type": "Launch photography", "event_date": str(self.day),
                "expiry": str(date.today() + timedelta(days=14)), "items": [{"description": "Photographer day", "quantity": 1, "unit_price": "60000"}]}
        return self.post("quotations/", {**body, **extra})

    def test_quoting_a_booking_uses_the_same_request(self):
        res = self.quote(self.booking)
        self.assertEqual(res.status_code, 201)
        q = Quotation.objects.get(pk=res.json()["id"])
        self.booking.refresh_from_db()
        self.assertEqual((q.enquiry_id, q.version, q.status), (self.booking.id, 1, "draft"))
        self.assertEqual((self.booking.status, self.booking.service_type), ("in_review", "Launch photography"))
        self.assertEqual(Enquiry.objects.filter(client=self.company).count(), 3)  # no second enquiry was made
        row = self.get(f"bookings/{self.booking.id}/").json()
        self.assertEqual((row["can_quote"], row["draft_quotation_id"]), (False, q.id))
        # a second draft for the same request is refused and points to the first
        again = self.quote(self.booking)
        self.assertEqual((again.status_code, again.json()["draft_id"]), (400, q.id))
        self.post(f"quotations/{q.id}/send/")
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.status, "quoted")
        self.assertEqual(self.quote(self.booking).status_code, 400)  # quoted: wait for the client's answer
        self.post(f"quotations/{q.id}/decision/", {"decision": "rejected"})
        v2 = self.quote(self.booking)  # rejected sends the request back to review, so a new version can be made
        self.assertEqual(Quotation.objects.get(pk=v2.json()["id"]).version, 2)

    def test_questions_and_closed_requests_cannot_be_quoted(self):
        self.assertEqual(self.quote(self.question).status_code, 400)
        self.assertFalse(self.get(f"bookings/{self.question.id}/").json()["can_quote"])
        declined = Enquiry.objects.get(status="declined")
        self.assertEqual(self.quote(declined).status_code, 400)

    def test_question_cannot_become_a_project(self):
        self.assertEqual(self.post(f"bookings/{self.question.id}/project/").status_code, 400)

    def test_clients_cannot_read_bookings(self):
        from .testbase import make
        self.assertEqual(self.get("bookings/", user=make("cli", "client")).status_code, 403)
