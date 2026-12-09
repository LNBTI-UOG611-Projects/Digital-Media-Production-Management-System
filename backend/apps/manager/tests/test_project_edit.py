from datetime import timedelta
from decimal import Decimal

from apps.assignments.models import Assignment
from apps.clients.models import ClientContact
from apps.notifications.models import Notification
from apps.projects.models import Project
from apps.reports.models import AuditLog
from apps.resources.models import Equipment, EquipmentBooking

from .testbase import DAY, at, make
from .base import EditCase


class CreateWithoutQuotationTests(EditCase):
    def test_create_for_a_walk_in_client(self):
        r = self.post("projects/", {"client": self.company.id, "title": "Walk-in shoot", "start_date": "2026-12-12",
                                    "end_date": "2026-12-13", "location": "Galle", "budget": "150000", "notes": "Repeat client"})
        self.assertEqual(r.status_code, 201)
        p = Project.objects.get(pk=r.data["id"])
        self.assertEqual((p.stage, p.quotation, p.location, p.budget), ("quoted", None, "Galle", Decimal("150000.00")))
        self.assertTrue(AuditLog.objects.filter(action__contains="without a quotation", entity=f"project {p.id}").exists())

    def test_validation(self):
        self.assertEqual(self.post("projects/", {"title": "No client"}).status_code, 400)
        self.assertEqual(self.post("projects/", {"client": 9999, "title": "Ghost"}).status_code, 404)
        r = self.post("projects/", {"client": self.company.id, "title": "Backwards", "start_date": "2026-12-12", "end_date": "2026-12-11"})
        self.assertIn("end_date", r.data)
        self.assertIn("budget", self.post("projects/", {"client": self.company.id, "title": "X", "budget": "-5"}).data)

    def test_client_picker(self):
        r = self.get("projects/clients/?q=test")
        self.assertEqual([c["name"] for c in r.data["results"]], ["Test Co"])

    def test_employees_cannot_create_or_pick_clients(self):
        emp = self.employee("emp")
        self.assertEqual(self.post("projects/", {"client": self.company.id, "title": "X"}, user=emp).status_code, 403)
        self.assertEqual(self.get("projects/clients/", user=emp).status_code, 403)


class EditProjectTests(EditCase):
    def test_edit_details_logs_and_tells_the_crew(self):
        u = self.employee("emp")
        self.book(self.role(self.small, "Photographer"), u)
        r = self.patch(f"projects/{self.small.id}/", {"title": "Small (renamed)", "location": "Kandy", "budget": "90000",
                                                       "end_date": str(DAY + timedelta(days=1)), "notes": "Bring rain covers"})
        self.assertEqual(r.status_code, 200)
        self.small.refresh_from_db()
        self.assertEqual((self.small.title, self.small.location, self.small.budget), ("Small (renamed)", "Kandy", Decimal("90000.00")))
        self.assertTrue(AuditLog.objects.filter(action__contains="edited project details").exists())
        self.assertTrue(Notification.objects.filter(user=u, message__contains="Kandy").exists())

    def test_nothing_changed(self):
        self.assertEqual(self.patch(f"projects/{self.small.id}/", {"title": "Small"}).status_code, 400)

    def test_read_only_after_delivery_or_payment(self):
        for stage in ("delivered", "paid"):
            self.set_stage(self.small, stage)
            r = self.patch(f"projects/{self.small.id}/", {"title": "Changed"})
            self.assertEqual(r.status_code, 400)
            self.assertIn("can no longer be changed", r.data["detail"])
        self.small.refresh_from_db()
        self.assertEqual(self.small.title, "Small")

    def test_cannot_make_small_while_freelancers_are_booked(self):
        self.book(self.role(self.large, "Videographer"), self.freelancer("free"))
        r = self.patch(f"projects/{self.large.id}/", {"is_large": False})
        self.assertEqual(r.status_code, 400)
        self.assertIn("Free", str(r.data["is_large"]))

    def test_dates_cannot_move_away_from_bookings(self):
        self.book(self.role(self.small, "Photographer"), self.employee("emp"))
        later = str(DAY + timedelta(days=5))
        r = self.patch(f"projects/{self.small.id}/", {"start_date": later, "end_date": later})
        self.assertEqual(r.status_code, 400)
        self.assertIn("Emp", str(r.data["start_date"]))
        self.assertEqual(self.patch(f"projects/{self.small.id}/", {"start_date": str(DAY), "end_date": "2026-12-09"}).status_code, 400)

    def test_employee_gets_403(self):
        self.assertEqual(self.patch(f"projects/{self.small.id}/", {"title": "Mine"}, user=self.employee("emp")).status_code, 403)


class CancelProjectTests(EditCase):
    def test_reason_is_required(self):
        self.assertIn("reason", self.post(f"projects/{self.small.id}/cancel/", {"reason": " "}).data)

    def test_cancel_releases_crew_and_equipment_and_tells_everyone(self):
        u = self.employee("emp")
        a = self.book(self.role(self.small, "Photographer"), u)
        client_user = make("cl", "client")
        ClientContact.objects.create(client=self.company, user=client_user)
        cam = Equipment.objects.create(serial_no="CAM-1", category="camera")
        b = EquipmentBooking.objects.create(equipment=cam, project=self.small, from_time=at(DAY), to_time=at(DAY, 17))
        r = self.post(f"projects/{self.small.id}/cancel/", {"reason": "Client postponed indefinitely"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data["stage"], r.data["crew_released"], r.data["equipment_released"]), ("cancelled", 1, 1))
        a.refresh_from_db()
        b.refresh_from_db()
        self.small.refresh_from_db()
        self.assertEqual((a.status, b.status, self.small.cancel_reason), ("cancelled", "cancelled", "Client postponed indefinitely"))
        self.assertTrue(Notification.objects.filter(user=u, message__contains="cancelled").exists())
        self.assertTrue(Notification.objects.filter(user=client_user, message__contains="postponed").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="cancelled project (was quoted)").exists())

    def test_cancelled_projects_are_archived(self):
        self.post(f"projects/{self.small.id}/cancel/", {"reason": "No longer needed"})
        self.assertEqual([p["title"] for p in self.get("projects/").data["results"]], ["Large"])
        self.assertEqual([p["title"] for p in self.get("projects/?stage=cancelled").data["results"]], ["Small"])
        d = self.get(f"projects/{self.small.id}/").data
        self.assertTrue(d["archived"] and d["locked"])
        self.assertIsNone(d["next_stage"])
        self.assertEqual(self.post(f"projects/{self.small.id}/advance/").status_code, 400)
        self.assertEqual(self.post(f"projects/{self.small.id}/roles/", {"role_type": "Editor"}).status_code, 400)
        self.assertEqual(self.post(f"projects/{self.small.id}/tasks/", {"title": "Edit"}).status_code, 400)
        self.assertEqual(self.post(f"projects/{self.small.id}/cancel/", {"reason": "Again"}).status_code, 400)

    def test_delivered_projects_cannot_be_cancelled(self):
        self.set_stage(self.small, "delivered")
        self.assertEqual(self.post(f"projects/{self.small.id}/cancel/", {"reason": "Too late"}).status_code, 400)

    def test_employee_gets_403(self):
        self.assertEqual(self.post(f"projects/{self.small.id}/cancel/", {"reason": "Mine"}, user=self.employee("emp")).status_code, 403)
        self.assertEqual(Assignment.objects.count(), 0)
