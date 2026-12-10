from decimal import Decimal

from apps.accounts.models import Certification
from apps.assignments.models import Assignment, Task
from apps.employees.models import LeaveRequest
from apps.notifications.models import Notification
from apps.reports.models import AuditLog

from .testbase import DAY, at
from .base import EditCase


class EditAssignmentTests(EditCase):
    def setUp(self):
        super().setUp()
        self.emp = self.employee("emp")
        self.a = self.book(self.role(self.small, "Photographer"), self.emp)

    def test_edit_times_rate_and_notes(self):
        r = self.patch(f"assignments/{self.a.id}/", {"from_time": "2026-12-10T08:00", "to_time": "2026-12-10T12:00",
                                                     "rate": "28000", "notes": "Bring the 85mm"})
        self.assertEqual(r.status_code, 200)
        self.a.refresh_from_db()
        self.assertEqual((self.a.from_time, self.a.rate, self.a.notes), (at(DAY, 8), Decimal("28000.00"), "Bring the 85mm"))
        self.assertTrue(Notification.objects.filter(user=self.emp, message__contains="was updated").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="edited the booking of Emp").exists())

    def test_double_booking_on_edit_needs_a_reason(self):
        self.book(self.role(self.large, "Photographer"), self.emp, start=18, end=20)
        r = self.patch(f"assignments/{self.a.id}/", {"to_time": "2026-12-10T19:00"})
        self.assertIn("override_reason", r.data)
        r = self.patch(f"assignments/{self.a.id}/", {"to_time": "2026-12-10T19:00", "override_reason": "Overtime agreed"})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action__contains="Overtime agreed").exists())

    def test_leave_and_bad_values(self):
        LeaveRequest.objects.create(employee=self.emp.employee_profile, from_date=DAY, to_date=DAY, status="approved")
        r = self.patch(f"assignments/{self.a.id}/", {"notes": "x", "override_reason": "please"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("leave", str(r.data))
        self.assertIn("rate", self.patch(f"assignments/{self.a.id}/", {"rate": "-1"}).data)
        self.assertIn("to_time", self.patch(f"assignments/{self.a.id}/", {"to_time": "2026-12-10T08:00"}).data)

    def test_locked_after_payment(self):
        self.set_stage(self.small, "paid")
        self.assertEqual(self.patch(f"assignments/{self.a.id}/", {"notes": "late"}).status_code, 400)
        self.assertEqual(self.patch(f"assignments/{self.a.id}/", {"status": "cancelled"}).status_code, 400)

    def test_employee_gets_403(self):
        self.assertEqual(self.patch(f"assignments/{self.a.id}/", {"notes": "me"}, user=self.emp).status_code, 403)


class AssignRuleTests(EditCase):
    def test_unvetted_freelancers_and_unlicensed_drone_pilots_are_refused(self):
        newbie = self.freelancer("newbie", tier="applicant")
        r = self.post("assignments/", {"project_role": self.role(self.large, "Videographer").id, "user": newbie.id})
        self.assertIn("vetted", str(r.data))
        pilot = self.employee("pilot")
        drone = self.role(self.small, "Drone Operator")
        self.assertEqual(self.post("assignments/", {"project_role": drone.id, "user": pilot.id}).status_code, 400)
        Certification.objects.create(user=pilot, name="Drone licence", expiry_date=DAY.replace(year=2027))
        self.assertEqual(self.post("assignments/", {"project_role": drone.id, "user": pilot.id}).status_code, 201)


class ReplaceTests(EditCase):
    def setUp(self):
        super().setUp()
        self.old, self.new = self.employee("old"), self.employee("new")
        self.role_ = self.role(self.small, "Photographer")
        self.a = self.book(self.role_, self.old)
        self.task = Task.objects.create(project=self.small, title="Shot list", assignment=self.a)

    def test_replace_in_one_step(self):
        r = self.post(f"assignments/{self.a.id}/replace/", {"user": self.new.id, "reason": "Old is unwell"})
        self.assertEqual(r.status_code, 201)
        self.a.refresh_from_db()
        self.task.refresh_from_db()
        fresh = Assignment.objects.get(pk=r.data["id"])
        self.assertEqual((self.a.status, fresh.user, fresh.from_time), ("cancelled", self.new, self.a.from_time))
        self.assertEqual(self.task.assignment, fresh)
        self.assertTrue(Notification.objects.filter(user=self.old, message__contains="taken off").exists())
        self.assertTrue(Notification.objects.filter(user=self.new, message__contains="assigned").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="replaced Old with New").exists())

    def test_rule_failure_keeps_the_original(self):
        free = self.freelancer("free")
        r = self.post(f"assignments/{self.a.id}/replace/", {"user": free.id})  # small project: no freelancers
        self.assertEqual(r.status_code, 400)
        self.a.refresh_from_db()
        self.assertEqual(self.a.status, "confirmed")
        self.assertEqual(Assignment.objects.count(), 1)

    def test_double_booked_replacement_needs_a_reason(self):
        self.book(self.role(self.large, "Photographer"), self.new)
        self.assertIn("override_reason", self.post(f"assignments/{self.a.id}/replace/", {"user": self.new.id}).data)
        self.assertEqual(self.post(f"assignments/{self.a.id}/replace/", {"user": self.new.id, "override_reason": "Short overlap"}).status_code, 201)

    def test_same_person_locked_and_permissions(self):
        self.assertIn("user", self.post(f"assignments/{self.a.id}/replace/", {"user": self.old.id}).data)
        self.assertEqual(self.post(f"assignments/{self.a.id}/replace/", {"user": self.new.id}, user=self.old).status_code, 403)
        self.api.force_authenticate(self.manager)
        self.set_stage(self.small, "delivered")
        self.assertEqual(self.post(f"assignments/{self.a.id}/replace/", {"user": self.new.id}).status_code, 400)
