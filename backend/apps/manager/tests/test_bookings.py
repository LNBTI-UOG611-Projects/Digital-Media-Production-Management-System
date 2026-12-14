from datetime import date, timedelta
from decimal import Decimal

from apps.projects.models import Project
from apps.sales.models import Enquiry

from .testbase import ManagerCase


class BookingTests(ManagerCase):
    def setUp(self):
        super().setUp()
        self.day = date.today() + timedelta(days=10)
        self.booking = Enquiry.objects.create(client=self.company, kind="booking", service_type="Photography", event_date=self.day,
                                              budget=Decimal("80000"), details="Project: Launch shoot\n\nPhotos of the launch.")
        self.question = Enquiry.objects.create(client=self.company, kind="inquiry", service_type="General inquiry", details="Do you travel?")
        Enquiry.objects.create(client=self.company, kind="booking", service_type="Videography", status="declined")

    def test_manager_sees_open_bookings_without_a_quotation(self):
        data = self.get("bookings/?kind=booking").json()
        self.assertEqual([r["id"] for r in data["results"]], [self.booking.id])
        row = data["results"][0]
        self.assertEqual((row["client"]["name"], row["service"], row["quotations"], row["can_make_project"]), ("Test Co", "Photography", 0, True))
        self.assertEqual(data["open"], {"quotation": 0, "booking": 1, "inquiry": 1})
        self.assertEqual(len(self.get("bookings/?kind=booking&show=all").json()["results"]), 2)

    def test_booking_becomes_a_project_once(self):
        res = self.post(f"bookings/{self.booking.id}/project/", {"title": "Launch shoot"})
        self.assertEqual(res.status_code, 201)
        p = Project.objects.get(pk=res.json()["id"])
        self.assertEqual((p.client, p.title, p.start_date, p.budget, p.stage, p.quotation), (self.company, "Launch shoot", self.day, Decimal("80000"), "quoted", None))
        self.assertIn("Photos of the launch.", p.notes)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.status, "accepted")
        self.assertEqual(self.post(f"bookings/{self.booking.id}/project/").status_code, 400)
        self.assertEqual(Project.objects.filter(client=self.company).count(), 3)  # the 2 from setUp + this one

    def test_question_cannot_become_a_project(self):
        self.assertEqual(self.post(f"bookings/{self.question.id}/project/").status_code, 400)

    def test_clients_cannot_read_bookings(self):
        from .testbase import make
        self.assertEqual(self.get("bookings/", user=make("cli", "client")).status_code, 403)
