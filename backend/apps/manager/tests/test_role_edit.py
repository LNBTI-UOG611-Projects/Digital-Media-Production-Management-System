from datetime import timedelta

from apps.assignments.models import Assignment
from apps.employees.models import LeaveRequest
from apps.notifications.models import Notification
from apps.projects.models import ProjectRole
from apps.reports.models import AuditLog

from .testbase import DAY, at
from .base import EditCase

NEXT = DAY + timedelta(days=1)


class RoleAddTests(EditCase):
    def setUp(self):
        super().setUp()
        self.small.end_date = NEXT
        self.small.save()

    def test_add_with_count_date_and_times(self):
        r = self.post(f"projects/{self.small.id}/roles/", {"role_type": "Photographer", "count": 2, "date": str(NEXT),
                                                           "start_time": "07:00", "end_time": "12:30"})
        self.assertEqual(r.status_code, 201)
        role = ProjectRole.objects.get(pk=r.data["id"])
        self.assertEqual((role.count, role.date, str(role.start_time)), (2, NEXT, "07:00:00"))
        row = self.get(f"projects/{self.small.id}/").data["roles"][0]
        self.assertEqual((row["from_time"], row["to_time"]), (at(NEXT, 7), at(NEXT, 12) + timedelta(minutes=30)))

    def test_bad_values(self):
        url = f"projects/{self.small.id}/roles/"
        self.assertIn("date", self.post(url, {"role_type": "Photographer", "date": "2027-01-01"}).data)
        self.assertIn("end_time", self.post(url, {"role_type": "Photographer", "start_time": "12:00", "end_time": "08:00"}).data)
        self.assertIn("count", self.post(url, {"role_type": "Photographer", "count": 0}).data)

    def test_count_limits_assignments(self):
        role = self.role(self.small, "Photographer")
        self.assertEqual(self.post("assignments/", {"project_role": role.id, "user": self.employee("a").id}).status_code, 201)
        r = self.post("assignments/", {"project_role": role.id, "user": self.employee("b").id})
        self.assertEqual(r.status_code, 400)
        self.assertIn("Raise the number", r.data["detail"])


class RoleEditTests(EditCase):
    def test_edit_moves_the_crew_and_tells_them(self):
        u = self.employee("emp")
        role = self.role(self.small, "Photographer")
        a = self.book(role, u)
        r = self.patch(f"roles/{role.id}/", {"start_time": "06:00", "end_time": "11:00", "rate": "30000"})
        self.assertEqual(r.status_code, 200)
        a.refresh_from_db()
        self.assertEqual((a.from_time, a.to_time), (at(DAY, 6), at(DAY, 11)))
        self.assertTrue(Notification.objects.filter(user=u, message__contains="role on Small changed").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="edited role Photographer").exists())

    def test_new_type_is_checked_against_the_crew(self):
        role = self.role(self.large, "Videographer")
        self.book(role, self.freelancer("free"))
        r = self.patch(f"roles/{role.id}/", {"role_type": "Voice-over Artist"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("employees", r.data["detail"])
        role.refresh_from_db()
        self.assertEqual(role.role_type, "Videographer")

    def test_new_time_double_booking_needs_a_reason(self):
        u = self.employee("emp")
        self.book(self.role(self.large, "Photographer"), u, start=6, end=8)
        role = self.role(self.small, "Photographer")
        a = self.book(role, u, start=9, end=17)
        r = self.patch(f"roles/{role.id}/", {"start_time": "07:00"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("override_reason", r.data)
        a.refresh_from_db()
        self.assertEqual(a.from_time, at(DAY, 9))
        self.assertEqual(self.patch(f"roles/{role.id}/", {"start_time": "07:00", "override_reason": "Sunrise shot agreed"}).status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action__contains="Sunrise shot agreed").exists())

    def test_leave_on_the_new_date_is_never_overridable(self):
        self.small.end_date = NEXT
        self.small.save()
        u = self.employee("emp")
        LeaveRequest.objects.create(employee=u.employee_profile, from_date=NEXT, to_date=NEXT, status="approved")
        role = self.role(self.small, "Photographer")
        self.book(role, u)
        r = self.patch(f"roles/{role.id}/", {"date": str(NEXT), "override_reason": "urgent"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("leave", r.data["detail"])

    def test_count_cannot_drop_below_the_crew(self):
        role = self.role(self.small, "Photographer")
        role.count = 2
        role.save()
        self.book(role, self.employee("a"))
        self.book(role, self.employee("b"))
        self.assertIn("count", self.patch(f"roles/{role.id}/", {"count": 1}).data)

    def test_locked_after_delivery(self):
        role = self.role(self.small, "Photographer")
        self.set_stage(self.small, "delivered")
        self.assertEqual(self.patch(f"roles/{role.id}/", {"rate": "1"}).status_code, 400)
        self.assertEqual(self.delete(f"roles/{role.id}/").status_code, 400)
        self.assertEqual(self.post(f"projects/{self.small.id}/roles/", {"role_type": "Editor"}).status_code, 400)

    def test_employee_gets_403(self):
        role = self.role(self.small, "Photographer")
        emp = self.employee("emp")
        self.assertEqual(self.patch(f"roles/{role.id}/", {"rate": "1"}, user=emp).status_code, 403)
        self.assertEqual(self.delete(f"roles/{role.id}/", user=emp).status_code, 403)


class RoleRemoveTests(EditCase):
    def test_unused_role_is_deleted(self):
        role = self.role(self.small, "Editor")
        r = self.delete(f"roles/{role.id}/")
        self.assertEqual((r.status_code, r.data["archived"]), (200, False))
        self.assertFalse(ProjectRole.objects.filter(pk=role.id).exists())

    def test_crew_must_be_unassigned_on_purpose(self):
        u = self.employee("emp")
        role = self.role(self.small, "Photographer")
        a = self.book(role, u)
        r = self.delete(f"roles/{role.id}/")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Emp", r.data["detail"])
        r = self.delete(f"roles/{role.id}/?unassign=true")
        self.assertEqual((r.status_code, r.data["archived"], r.data["unassigned"]), (200, True, 1))
        a.refresh_from_db()
        role.refresh_from_db()
        self.assertEqual((a.status, role.status), ("cancelled", "cancelled"))  # kept for history, hidden from the project
        self.assertEqual(self.get(f"projects/{self.small.id}/").data["roles"], [])
        self.assertTrue(Notification.objects.filter(user=u, message__contains="was removed").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="unassigned Emp").exists())
        self.assertEqual(self.post("assignments/", {"project_role": role.id, "user": u.id}).status_code, 400)
        self.assertEqual(Assignment.objects.filter(status="confirmed").count(), 0)
