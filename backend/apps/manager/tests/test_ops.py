from datetime import timedelta

from django.utils import timezone

from apps.accounts.models import Certification
from apps.assignments.models import Assignment
from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.notifications.models import Notification
from apps.ratings.models import PerformanceMetric, Rating
from apps.resources.models import CheckoutLog, Equipment, EquipmentBooking, Studio

from .testbase import ManagerCase, at, DAY


class DeliverableTests(ManagerCase):
    def setUp(self):
        super().setUp()
        self.crew = self.employee("editor")
        self.d = Deliverable.objects.create(project=self.small, name="Brand film", type="video", status="draft")
        self.v = DeliverableVersion.objects.create(deliverable=self.d, submitted_by=self.crew, version_no=1, proof_link="https://x/p", visibility="internal")

    def test_queue(self):
        d = self.get("deliverables/").data
        self.assertEqual((d["pending"], d["results"][0]["deliverable"], d["results"][0]["submitted_by"]), (1, "Brand film", "Editor"))

    def test_approve_sends_it_to_the_client(self):
        r = self.post(f"deliverables/{self.v.id}/qc/", {"decision": "approve"})
        self.assertEqual(r.data["visibility"], "client_visible")
        self.d.refresh_from_db()
        self.assertEqual(self.d.status, "in_review")
        self.assertEqual(self.get("deliverables/").data["pending"], 0)
        self.assertEqual(self.post(f"deliverables/{self.v.id}/qc/", {"decision": "approve"}).status_code, 400)  # already checked

    def test_return_needs_a_note_and_tells_the_editor(self):
        self.assertEqual(self.post(f"deliverables/{self.v.id}/qc/", {"decision": "return"}).status_code, 400)
        r = self.post(f"deliverables/{self.v.id}/qc/", {"decision": "return", "comments": "Audio is clipping at 0:42"})
        self.assertEqual(r.data["visibility"], "returned")
        self.assertTrue(Notification.objects.filter(user=self.crew, message__contains="clipping").exists())
        self.assertEqual(self.get("deliverables/?queue=all").data["results"][0]["notes"][0]["text"], "Audio is clipping at 0:42")

    def test_broken_link_blocks_approval(self):
        self.v.link_status = "broken"
        self.v.save()
        self.assertEqual(self.post(f"deliverables/{self.v.id}/qc/", {"decision": "approve"}).status_code, 400)


class EquipmentTests(ManagerCase):
    def setUp(self):
        super().setUp()
        self.cam = Equipment.objects.create(serial_no="C1", category="camera", status="available")
        self.drone = Equipment.objects.create(serial_no="D1", category="drone", status="available")

    def book(self, eq, project=None, start="2026-12-10T08:00", end="2026-12-10T18:00"):
        return self.post("equipment-bookings/", {"equipment": eq.id, "project": (project or self.small).id, "from_time": start, "to_time": end})

    def test_create_and_status(self):
        r = self.post("equipment/", {"serial_no": "L1", "category": "Lens", "daily_rate": "3000"})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(Equipment.objects.get(pk=r.data["id"]).category, "lens")
        self.assertEqual(self.post("equipment/", {"serial_no": "L1", "category": "lens"}).status_code, 400)  # duplicate
        up = self.api.patch(f"/api/manager/equipment/{self.cam.id}/", {"status": "maintenance"}, format="json")
        self.assertEqual(up.data["status"], "maintenance")
        self.assertEqual(self.api.patch(f"/api/manager/equipment/{self.cam.id}/", {"status": "lost"}, format="json").status_code, 400)
        names = {i["serial_no"]: i["status"] for i in self.get("equipment/").data["items"]}
        self.assertEqual(names["C1"], "maintenance")

    def test_booking_rules(self):
        self.assertEqual(self.book(self.cam).status_code, 201)
        self.assertEqual(self.book(self.cam, self.large, "2026-12-10T12:00", "2026-12-10T20:00").status_code, 400)  # overlap
        self.assertEqual(self.book(self.cam, end="2026-12-10T07:00").status_code, 400)  # ends before it starts
        self.cam.status = "damaged"; self.cam.save()
        self.assertEqual(self.book(self.cam, start="2026-12-12T08:00", end="2026-12-12T18:00").status_code, 400)

    def test_drone_needs_a_licensed_pilot_on_the_project(self):
        self.assertEqual(self.book(self.drone).status_code, 400)
        pilot = self.employee("pilot")
        Certification.objects.create(user=pilot, name="Drone Pilot Licence", expiry_date=DAY.replace(year=2027))
        Assignment.objects.create(project_role=self.role(self.small, "Drone Operator"), user=pilot, from_time=at(DAY), to_time=at(DAY, 17))
        self.assertEqual(self.book(self.drone).status_code, 201)

    def test_check_out_and_in(self):
        b = EquipmentBooking.objects.get(pk=self.book(self.cam).data["id"])
        self.assertEqual(self.post(f"equipment-bookings/{b.id}/check-in/", {}).status_code, 400)  # not out yet
        self.assertEqual(self.post(f"equipment-bookings/{b.id}/check-out/").data["status"], "checked_out")
        self.assertEqual(self.post(f"equipment-bookings/{b.id}/check-out/").status_code, 400)
        r = self.post(f"equipment-bookings/{b.id}/check-in/", {"condition": "Scratch on the hood", "damaged": True})
        self.assertEqual((r.data["status"], r.data["equipment_status"]), ("returned", "damaged"))
        log = CheckoutLog.objects.get(booking=b)
        self.assertEqual(log.condition_in, "Scratch on the hood")
        self.assertIsNotNone(log.in_at)

    def test_overdue_flag(self):
        EquipmentBooking.objects.create(equipment=self.cam, project=self.small, status="checked_out",
                                        from_time=timezone.now() - timedelta(days=3), to_time=timezone.now() - timedelta(days=1))
        self.assertTrue(self.get("equipment-bookings/").data["results"][0]["overdue"])

    def test_maintenance_log(self):
        self.cam.status = "maintenance"; self.cam.save()
        r = self.post("maintenance/", {"equipment": self.cam.id, "service_date": "2026-12-01", "status": "in_progress", "notes": "Cleaned sensor"})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self.post(f"maintenance/{r.data['id']}/complete/", {"completed_on": "2026-12-01"}).data["status"], "completed")
        self.cam.refresh_from_db()
        self.assertEqual((self.cam.status, self.cam.maintenance_logs.count()), ("available", 1))

    def test_studio_bookings_include_the_buffer(self):
        s = Studio.objects.create(name="Booth A", type="voice", hourly_rate=3500)
        body = {"studio": s.id, "project": self.small.id, "from_time": "2026-12-10T09:00", "to_time": "2026-12-10T13:00"}
        self.assertEqual(self.post("studio-bookings/", body).status_code, 201)
        near = {**body, "from_time": "2026-12-10T13:10", "to_time": "2026-12-10T15:00"}  # inside the 30 minute buffer
        self.assertEqual(self.post("studio-bookings/", near).status_code, 400)
        later = {**body, "from_time": "2026-12-10T14:00", "to_time": "2026-12-10T16:00"}
        self.assertEqual(self.post("studio-bookings/", later).status_code, 201)
        self.assertEqual(len(self.get("studio-bookings/").data["results"]), 2)


class RatingTests(ManagerCase):
    def setUp(self):
        super().setUp()
        self.e = self.employee("anna")
        self.a = Assignment.objects.create(project_role=self.role(self.small, "Photographer"), user=self.e, status="completed", from_time=at(DAY), to_time=at(DAY, 17))

    def rate(self, **extra):
        return self.post("ratings/", {"assignment": self.a.id, "overall": 4.5, **extra})

    def test_to_rate_list_and_creating_a_rating(self):
        self.assertEqual(self.get("ratings/to-rate/").data["results"][0]["person"], "Anna")
        r = self.rate(comment="Great", scores=[{"criterion": "quality", "stars": 5}, {"criterion": "punctuality", "stars": 4}])
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self.get("ratings/to-rate/").data["results"], [])
        self.assertEqual(Rating.objects.get().scores.count(), 2)
        self.assertEqual(self.rate().status_code, 400)  # only once

    def test_validation(self):
        self.assertEqual(self.rate(overall=6).status_code, 400)
        self.assertEqual(self.rate(overall=2).status_code, 400)  # low rating needs a comment
        self.assertEqual(self.rate(overall=2, comment="Late twice").status_code, 201)
        self.a.status = "confirmed"; self.a.save()
        other = Assignment.objects.create(project_role=self.role(self.large, "Photographer"), user=self.e, status="confirmed", from_time=at(DAY + timedelta(days=3)), to_time=at(DAY + timedelta(days=3), 17))
        self.assertEqual(self.post("ratings/", {"assignment": other.id, "overall": 4}).status_code, 400)  # not completed
        self.assertEqual(self.rate(scores=[{"criterion": "quality", "stars": 9}]).status_code, 400)

    def test_composite_score(self):
        self.rate(overall=4)
        PerformanceMetric.objects.create(assignment=self.a, objective_score=5)
        row = self.get("ratings/people/").data["results"][0]
        self.assertEqual((row["manager"], row["objective"]), (4.0, 5.0))
        self.assertEqual(row["composite"], round((0.4 * 4 + 0.3 * 5) / 0.7, 2))  # only the sources that exist are used
        self.assertFalse(row["low"])

    def test_low_scores_are_flagged_and_unrated_people_come_last(self):
        other = self.employee("bob")
        self.rate(overall=2, comment="Missed the call time")
        rows = self.get("ratings/people/").data["results"]
        self.assertEqual([r["name"] for r in rows], ["Anna", "Bob"])
        self.assertTrue(rows[0]["low"])
        self.assertIsNone(rows[1]["composite"])
