"""Equipment and studios CRUD: item edit/retire/delete, booking edit/cancel, maintenance, studios, item history."""
from datetime import timedelta

from django.utils import timezone

from apps.accounts.models import Certification
from apps.assignments.models import Assignment
from apps.reports.models import AuditLog
from apps.resources.models import CheckoutLog, Equipment, EquipmentBooking, MaintenanceLog, Studio, StudioBooking

from .base import EditCase


def iso(dt):
    return timezone.localtime(dt).strftime("%Y-%m-%dT%H:%M")


class Base(EditCase):
    def setUp(self):
        super().setUp()
        self.cam = Equipment.objects.create(serial_no="C1", category="camera", status="available")
        self.drone = Equipment.objects.create(serial_no="D1", category="drone", status="available")
        # Everything happens a few days ahead of the real clock, so "future" and "past" rules hold whenever tests run.
        self.t0 = timezone.localtime(timezone.now()).replace(hour=9, minute=0, second=0, microsecond=0) + timedelta(days=3)
        self.day = self.t0.date()

    def book(self, eq, start_h=0, hours=8, project=None):
        start = self.t0 + timedelta(hours=start_h)
        return self.post("equipment-bookings/", {"equipment": eq.id, "project": (project or self.small).id,
                                                 "from_time": iso(start), "to_time": iso(start + timedelta(hours=hours))})

    def pilot(self, project):
        p = self.employee("pilot")
        Certification.objects.create(user=p, name="Drone Licence", expiry_date=self.day + timedelta(days=365))
        Assignment.objects.create(project_role=self.role(project, "Drone Operator"), user=p, from_time=self.t0, to_time=self.t0 + timedelta(hours=8))


class EquipmentItemTests(Base):
    def test_create_with_details_and_edit_them(self):
        r = self.post("equipment/", {"name": "Sony FX6", "serial_no": "S9", "category": "Camera", "purchase_date": "2025-03-01", "notes": "Main body"})
        self.assertEqual(r.status_code, 201)
        e = Equipment.objects.get(pk=r.data["id"])
        r = self.patch(f"equipment/{e.id}/", {"name": "Sony FX6 #2", "serial_no": "S10", "category": "Cinema", "purchase_date": "2025-04-01", "notes": "Spare"})
        self.assertEqual(r.status_code, 200)
        e.refresh_from_db()
        self.assertEqual((e.name, e.serial_no, e.category, str(e.purchase_date), e.notes), ("Sony FX6 #2", "S10", "cinema", "2025-04-01", "Spare"))
        row = next(i for i in self.get("equipment/").data["items"] if i["id"] == e.id)
        self.assertEqual((row["name"], row["notes"]), ("Sony FX6 #2", "Spare"))
        self.assertTrue(AuditLog.objects.filter(action__startswith="edited equipment").exists())

    def test_edit_validation(self):
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"serial_no": "d1"}).status_code, 400)  # duplicate, any case
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"serial_no": ""}).status_code, 400)
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"category": ""}).status_code, 400)
        future = (timezone.localdate() + timedelta(days=5)).isoformat()
        self.assertIn("purchase_date", self.patch(f"equipment/{self.cam.id}/", {"purchase_date": future}).data)
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"purchase_date": "nope"}).status_code, 400)
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"daily_rate": "-5"}).status_code, 400)

    def test_making_an_item_a_drone_with_live_bookings_is_refused(self):
        self.book(self.cam)
        self.assertIn("live bookings", self.patch(f"equipment/{self.cam.id}/", {"category": "drone"}).data["category"])

    def test_delete_without_history(self):
        r = self.delete(f"equipment/{self.cam.id}/")
        self.assertEqual(r.data, {"deleted": True, "status": None})
        self.assertFalse(Equipment.objects.filter(pk=self.cam.id).exists())

    def test_item_with_history_is_retired_not_deleted(self):
        b = EquipmentBooking.objects.create(equipment=self.cam, project=self.small, from_time=self.t0 - timedelta(days=10),
                                            to_time=self.t0 - timedelta(days=9), status="returned")
        r = self.delete(f"equipment/{self.cam.id}/")
        self.assertEqual(r.data, {"deleted": False, "status": "retired"})
        self.cam.refresh_from_db()
        self.assertEqual(self.cam.status, "retired")
        self.assertTrue(EquipmentBooking.objects.filter(pk=b.pk).exists())
        self.assertEqual(self.delete(f"equipment/{self.cam.id}/").status_code, 400)  # already retired

    def test_maintenance_history_also_means_retire(self):
        MaintenanceLog.objects.create(equipment=self.cam, service_date=self.day - timedelta(days=30), status="completed", completed_on=self.day - timedelta(days=30))
        self.assertFalse(self.delete(f"equipment/{self.cam.id}/").data["deleted"])

    def test_cannot_retire_with_live_bookings(self):
        b = EquipmentBooking.objects.get(pk=self.book(self.cam).data["id"])
        self.assertEqual(self.delete(f"equipment/{self.cam.id}/").status_code, 400)
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"status": "retired"}).status_code, 400)
        b.status = "checked_out"; b.save()
        self.assertIn("Check it in", self.delete(f"equipment/{self.cam.id}/").data["detail"])

    def test_retired_items_are_frozen_except_notes(self):
        self.cam.status = "retired"; self.cam.save()
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"name": "X"}).status_code, 400)
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"status": "available"}).status_code, 400)
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"notes": "Sold to staff"}).status_code, 200)

    def test_employee_gets_403(self):
        self.assertEqual(self.patch(f"equipment/{self.cam.id}/", {"name": "X"}, user=self.employee("e")).status_code, 403)
        self.assertEqual(self.delete(f"equipment/{self.cam.id}/").status_code, 403)
        self.assertEqual(self.get(f"equipment/{self.cam.id}/history/").status_code, 403)


class BookingEditTests(Base):
    def test_move_a_booking(self):
        bid = self.book(self.cam).data["id"]
        new_from = self.t0 + timedelta(days=1)
        r = self.patch(f"equipment-bookings/{bid}/", {"from_time": iso(new_from), "to_time": iso(new_from + timedelta(hours=4))})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(EquipmentBooking.objects.get(pk=bid).from_time, new_from)

    def test_editing_rechecks_overlap_but_not_against_itself(self):
        first = self.book(self.cam).data["id"]
        second = self.book(self.cam, start_h=24).data["id"]
        self.assertEqual(self.patch(f"equipment-bookings/{first}/", {"to_time": iso(self.t0 + timedelta(hours=6))}).status_code, 200)  # own slot
        r = self.patch(f"equipment-bookings/{second}/", {"from_time": iso(self.t0 + timedelta(hours=2))})
        self.assertIn("from_time", r.data)

    def test_editing_rechecks_end_after_start_and_item_status(self):
        bid = self.book(self.cam).data["id"]
        self.assertIn("to_time", self.patch(f"equipment-bookings/{bid}/", {"to_time": iso(self.t0 - timedelta(hours=1))}).data)
        Equipment.objects.create(serial_no="B1", category="camera", status="damaged")
        broken = Equipment.objects.get(serial_no="B1")
        self.assertIn("equipment", self.patch(f"equipment-bookings/{bid}/", {"equipment": broken.id}).data)

    def test_editing_rechecks_drone_licence(self):
        self.pilot(self.small)
        bid = self.book(self.drone).data["id"]
        self.assertEqual(self.patch(f"equipment-bookings/{bid}/", {"project": self.large.id}).status_code, 400)  # no pilot on large
        cam_b = self.book(self.cam, project=self.large).data["id"]
        r = self.patch(f"equipment-bookings/{cam_b}/", {"equipment": self.drone.id, "from_time": iso(self.t0 + timedelta(days=2)),
                                                        "to_time": iso(self.t0 + timedelta(days=2, hours=2))})
        self.assertIn("drone", str(r.data["equipment"]))

    def test_editing_rechecks_maintenance(self):
        bid = self.book(self.cam).data["id"]
        MaintenanceLog.objects.create(equipment=self.cam, service_date=self.day + timedelta(days=2), status="scheduled")
        r = self.patch(f"equipment-bookings/{bid}/", {"to_time": iso(self.t0 + timedelta(days=3))})  # runs into the service date
        self.assertIn("maintenance", r.data["equipment"])
        self.assertEqual(self.patch(f"equipment-bookings/{bid}/", {"to_time": iso(self.t0 + timedelta(hours=4))}).status_code, 200)

    def test_checked_out_booking_only_changes_return_time(self):
        bid = self.book(self.cam).data["id"]
        self.post(f"equipment-bookings/{bid}/check-out/")
        self.assertEqual(self.patch(f"equipment-bookings/{bid}/", {"from_time": iso(self.t0)}).status_code, 400)
        self.assertEqual(self.patch(f"equipment-bookings/{bid}/", {"to_time": iso(self.t0 + timedelta(hours=12))}).status_code, 200)

    def test_finished_bookings_cannot_change(self):
        bid = self.book(self.cam).data["id"]
        self.post(f"equipment-bookings/{bid}/cancel/", {"reason": "Shoot moved"})
        self.assertEqual(self.patch(f"equipment-bookings/{bid}/", {"to_time": iso(self.t0 + timedelta(hours=3))}).status_code, 400)

    def test_cancel_needs_a_reason_and_frees_the_slot(self):
        bid = self.book(self.cam).data["id"]
        self.assertIn("reason", self.post(f"equipment-bookings/{bid}/cancel/", {}).data)
        self.assertEqual(self.post(f"equipment-bookings/{bid}/cancel/", {"reason": "Client postponed"}).data["status"], "cancelled")
        self.assertTrue(AuditLog.objects.filter(action__contains="Client postponed").exists())
        self.assertEqual(self.book(self.cam, project=self.large).status_code, 201)  # same slot is free again
        self.assertEqual(self.post(f"equipment-bookings/{bid}/cancel/", {"reason": "again"}).status_code, 400)

    def test_cannot_cancel_a_checked_out_booking(self):
        bid = self.book(self.cam).data["id"]
        self.post(f"equipment-bookings/{bid}/check-out/")
        self.assertIn("Check it in", self.post(f"equipment-bookings/{bid}/cancel/", {"reason": "oops"}).data["detail"])

    def test_cancelled_project_cannot_take_bookings(self):
        self.set_stage(self.large, "cancelled")
        self.assertEqual(self.book(self.cam, project=self.large).status_code, 400)

    def test_employee_gets_403(self):
        bid = self.book(self.cam).data["id"]
        self.assertEqual(self.post(f"equipment-bookings/{bid}/cancel/", {"reason": "nope"}, user=self.employee("e")).status_code, 403)


class MaintenanceTests(Base):
    def schedule(self, eq=None, days=0, status="scheduled", **extra):
        return self.post("maintenance/", {"equipment": (eq or self.cam).id, "service_date": (self.day + timedelta(days=days)).isoformat(), "status": status, **extra})

    def test_schedule_edit_complete(self):
        r = self.schedule(days=5, notes="Sensor clean")
        self.assertEqual((r.status_code, r.data["status"]), (201, "scheduled"))
        mid = r.data["id"]
        self.assertEqual(self.patch(f"maintenance/{mid}/", {"service_date": (self.day + timedelta(days=6)).isoformat(), "notes": "Sensor + firmware"}).status_code, 200)
        self.assertEqual(self.get("maintenance/?status=open").data["results"][0]["notes"], "Sensor + firmware")
        today = timezone.localdate()
        self.assertEqual(self.post(f"maintenance/{mid}/complete/", {}).status_code, 400)  # cannot finish before its start date
        self.patch(f"maintenance/{mid}/", {"service_date": today.isoformat(), "status": "in_progress"})
        self.cam.refresh_from_db()
        self.assertEqual(self.cam.status, "maintenance")  # work in progress takes it out of use
        r = self.post(f"maintenance/{mid}/complete/", {"notes": "All good"})
        self.assertEqual((r.data["status"], r.data["completed_on"]), ("completed", today))
        self.cam.refresh_from_db()
        self.assertEqual(self.cam.status, "available")
        self.assertEqual(self.post(f"maintenance/{mid}/complete/", {}).status_code, 400)  # already done
        self.assertEqual(self.patch(f"maintenance/{mid}/", {"service_date": today.isoformat()}).status_code, 400)  # completed: notes only
        self.assertEqual(self.patch(f"maintenance/{mid}/", {"notes": "Invoice #44"}).status_code, 200)

    def test_open_maintenance_blocks_bookings_from_its_service_date(self):
        self.schedule(days=1)
        self.assertEqual(self.book(self.cam, start_h=-24 * 3 + 24, hours=4).status_code, 201)  # ends before the service date
        r = self.book(self.cam, start_h=24, hours=4)  # on the service date
        self.assertEqual(r.status_code, 400)
        self.assertIn("maintenance", r.data["equipment"])
        self.assertEqual(self.book(self.cam, start_h=24 * 5).status_code, 400)  # long after: still blocked until completed

    def test_open_maintenance_blocks_check_out(self):
        bid = self.book(self.cam).data["id"]
        MaintenanceLog.objects.create(equipment=self.cam, service_date=timezone.localdate(), status="scheduled")  # due today
        r = self.post(f"equipment-bookings/{bid}/check-out/")
        self.assertEqual(r.status_code, 400)
        self.assertIn("maintenance", r.data["detail"])
        MaintenanceLog.objects.update(status="completed", completed_on=timezone.localdate())
        self.assertEqual(self.post(f"equipment-bookings/{bid}/check-out/").status_code, 200)

    def test_cannot_schedule_over_existing_bookings(self):
        self.book(self.cam)
        r = self.schedule(days=0)
        self.assertEqual((r.status_code, "service_date" in r.data), (400, True))
        self.assertEqual(self.schedule(days=1).status_code, 201)  # after the booking ends

    def test_in_progress_rules(self):
        self.assertEqual(self.schedule(days=2, status="in_progress").status_code, 400)  # cannot have started in the future
        self.assertEqual(self.schedule(status="completed").status_code, 400)  # use complete instead
        self.assertEqual(self.schedule(days=-3).status_code, 201)
        self.assertEqual(self.schedule(days=10).status_code, 400)  # one open record per item

    def test_retired_items_cannot_be_scheduled(self):
        self.cam.status = "retired"; self.cam.save()
        self.assertEqual(self.schedule(days=1).status_code, 400)

    def test_list_shows_open_maintenance_on_the_item(self):
        self.schedule(days=4)
        row = next(i for i in self.get("equipment/").data["items"] if i["id"] == self.cam.id)
        self.assertEqual(row["maintenance"]["status"], "scheduled")

    def test_employee_gets_403(self):
        self.assertEqual(self.post("maintenance/", {"equipment": self.cam.id, "service_date": self.day.isoformat()}, user=self.employee("e")).status_code, 403)


class StudioTests(Base):
    def setUp(self):
        super().setUp()
        self.booth = Studio.objects.create(name="Booth A", type="voice", hourly_rate=3500)

    def book_studio(self, start_h=0, hours=4, studio=None, **extra):
        start = self.t0 + timedelta(hours=start_h)
        return self.post("studio-bookings/", {"studio": (studio or self.booth).id, "project": self.small.id, "from_time": iso(start),
                                              "to_time": iso(start + timedelta(hours=hours)), **extra})

    def test_add_and_edit_studio(self):
        r = self.post("studios/", {"name": "Stage 2", "type": "Photo", "hourly_rate": "8000"})
        self.assertEqual((r.status_code, r.data["type"]), (201, "photo"))
        self.assertEqual(self.post("studios/", {"name": "booth a", "type": "voice"}).status_code, 400)  # duplicate name
        self.assertEqual(self.post("studios/", {"name": "X", "type": "garage"}).status_code, 400)
        r = self.patch(f"studios/{self.booth.id}/", {"name": "Voice Booth A", "hourly_rate": "4000"})
        self.assertEqual((r.data["name"], r.data["hourly_rate"]), ("Voice Booth A", 4000))
        self.assertEqual(len(self.get("studios/").data["results"]), 2)

    def test_deactivate_blocks_new_bookings(self):
        self.assertFalse(self.patch(f"studios/{self.booth.id}/", {"is_active": False}).data["is_active"])
        self.assertIn("studio", self.book_studio().data)
        self.assertTrue(self.patch(f"studios/{self.booth.id}/", {"is_active": True}).data["is_active"])
        self.assertEqual(self.book_studio().status_code, 201)

    def test_cannot_deactivate_with_upcoming_bookings(self):
        self.book_studio()
        self.assertEqual(self.patch(f"studios/{self.booth.id}/", {"is_active": False}).status_code, 400)

    def test_editing_a_booking_keeps_the_buffer(self):
        self.book_studio()  # 09:00-13:00 with 30 minutes either side
        other = self.book_studio(start_h=6).data["id"]  # 15:00-19:00
        r = self.patch(f"studio-bookings/{other}/", {"from_time": iso(self.t0 + timedelta(hours=4, minutes=10))})  # 13:10: inside the buffer
        self.assertIn("from_time", r.data)
        self.assertEqual(self.patch(f"studio-bookings/{other}/", {"from_time": iso(self.t0 + timedelta(hours=4, minutes=30))}).status_code, 200)
        self.assertEqual(self.patch(f"studio-bookings/{other}/", {"buffer_mins": 60}).status_code, 400)  # a longer setup now clashes
        self.assertEqual(self.patch(f"studio-bookings/{other}/", {"buffer_mins": 999}).status_code, 400)

    def test_editing_a_booking_does_not_clash_with_itself(self):
        bid = self.book_studio().data["id"]
        self.assertEqual(self.patch(f"studio-bookings/{bid}/", {"to_time": iso(self.t0 + timedelta(hours=5))}).status_code, 200)

    def test_moving_to_an_inactive_studio_is_refused(self):
        bid = self.book_studio().data["id"]
        closed = Studio.objects.create(name="Old room", type="photo", is_active=False)
        self.assertIn("studio", self.patch(f"studio-bookings/{bid}/", {"studio": closed.id}).data)

    def test_cancel_frees_the_slot_and_keeps_history(self):
        bid = self.book_studio().data["id"]
        self.assertIn("reason", self.post(f"studio-bookings/{bid}/cancel/", {}).data)
        self.assertEqual(self.post(f"studio-bookings/{bid}/cancel/", {"reason": "Talent sick"}).data["status"], "cancelled")
        self.assertEqual(self.book_studio().status_code, 201)
        self.assertEqual(self.post(f"studio-bookings/{bid}/cancel/", {"reason": "again"}).status_code, 400)
        self.assertEqual(self.patch(f"studio-bookings/{bid}/", {"buffer_mins": 10}).status_code, 400)
        self.assertEqual(len(self.get("studio-bookings/?status=booked").data["results"]), 1)

    def test_past_bookings_cannot_change(self):
        past = StudioBooking.objects.create(studio=self.booth, project=self.small, from_time=self.t0 - timedelta(days=10), to_time=self.t0 - timedelta(days=10, hours=-2))
        self.assertEqual(self.post(f"studio-bookings/{past.id}/cancel/", {"reason": "late"}).status_code, 400)
        self.assertEqual(self.patch(f"studio-bookings/{past.id}/", {"buffer_mins": 10}).status_code, 400)

    def test_cancelling_a_project_cancels_future_studio_time(self):
        bid = self.book_studio().data["id"]
        self.post(f"projects/{self.small.id}/cancel/", {"reason": "Client pulled out"})
        self.assertEqual(StudioBooking.objects.get(pk=bid).status, "cancelled")

    def test_employee_gets_403(self):
        e = self.employee("e")
        self.assertEqual(self.post("studios/", {"name": "Z", "type": "voice"}, user=e).status_code, 403)
        self.assertEqual(self.patch(f"studios/{self.booth.id}/", {"is_active": False}).status_code, 403)


class HistoryTests(Base):
    def test_history_lists_bookings_checkouts_damage_and_maintenance(self):
        other = self.book(self.cam, start_h=48).data["id"]
        self.post(f"equipment-bookings/{other}/cancel/", {"reason": "Not needed"})
        bid = self.book(self.cam).data["id"]
        self.post(f"equipment-bookings/{bid}/check-out/")
        self.post(f"equipment-bookings/{bid}/check-in/", {"condition": "Cracked LCD", "damaged": True})
        MaintenanceLog.objects.create(equipment=self.cam, service_date=self.day - timedelta(days=40), status="completed", completed_on=self.day - timedelta(days=39), notes="Annual")
        h = self.get(f"equipment/{self.cam.id}/history/").data
        self.assertEqual(h["item"]["status"], "damaged")
        self.assertEqual([b["status"] for b in h["bookings"]], ["cancelled", "returned"])  # newest first
        self.assertEqual(len(h["checkouts"]), 1)
        self.assertEqual((h["damage"][0]["condition"], h["damage"][0]["damaged"]), ("Cracked LCD", True))
        self.assertEqual(h["maintenance"][0]["notes"], "Annual")
        self.assertTrue(CheckoutLog.objects.get(booking_id=bid).damaged)

    def test_undamaged_return_is_not_in_damage(self):
        bid = self.book(self.cam).data["id"]
        self.post(f"equipment-bookings/{bid}/check-out/")
        self.post(f"equipment-bookings/{bid}/check-in/", {"condition": "Fine"})
        h = self.get(f"equipment/{self.cam.id}/history/").data
        self.assertEqual((len(h["checkouts"]), h["damage"]), (1, []))
