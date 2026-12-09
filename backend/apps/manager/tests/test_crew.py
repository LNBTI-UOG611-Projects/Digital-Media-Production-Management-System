from apps.accounts.models import Certification
from apps.assignments.models import Assignment
from apps.employees.models import LeaveRequest
from apps.notifications.models import Notification
from apps.reports.models import AuditLog

from .testbase import ManagerCase, at, DAY


class CandidateTests(ManagerCase):
    def names(self, role, qs=""):
        r = self.get(f"roles/{role.id}/candidates/{qs}")
        self.assertEqual(r.status_code, 200)
        return {c["name"]: c for c in r.data["results"]}, r.data

    def test_voice_over_is_for_employees_only(self):
        self.employee("emp")
        self.freelancer("free")
        found, data = self.names(self.role(self.large, "Voice-over Artist"))
        self.assertEqual(set(found), {"Emp"})
        self.assertFalse(data["freelancers_allowed"])

    def test_freelancers_only_on_large_projects_and_only_vetted(self):
        self.freelancer("vetted")
        self.freelancer("newbie", tier="applicant")
        self.freelancer("banned", tier="blacklisted")
        self.assertEqual(set(self.names(self.role(self.large, "Videographer"))[0]), {"Vetted"})
        self.assertEqual(self.names(self.role(self.small, "Videographer"))[0], {})
        self.assertEqual(set(self.names(self.role(self.large, "Editor"))[0]), set())

    def test_availability_flags_and_order(self):
        free, busy, away = self.employee("free"), self.employee("busy"), self.employee("away")
        role = self.role(self.small, "Photographer")
        Assignment.objects.create(project_role=self.role(self.large, "Photographer"), user=busy, from_time=at(DAY), to_time=at(DAY, 17))
        LeaveRequest.objects.create(employee=away.employee_profile, from_date=DAY, to_date=DAY, status="approved")
        found, data = self.names(role)
        self.assertTrue(found["Free"]["available"])
        self.assertTrue(found["Busy"]["conflict"] and not found["Busy"]["blocked"])
        self.assertTrue(found["Away"]["blocked"])
        self.assertEqual([c["name"] for c in data["results"]], ["Free", "Busy", "Away"])

    def test_skill_and_rating_raise_the_score(self):
        a, b = self.employee("skilled"), self.employee("plain")
        self.skill(a, "Photography", 5)
        found, _ = self.names(self.role(self.small, "Photographer"))
        self.assertGreater(found["Skilled"]["score"], found["Plain"]["score"])
        self.assertEqual(found["Skilled"]["skill_level"], 5)

    def test_drone_role_needs_a_licence(self):
        licensed, plain = self.employee("pilot"), self.employee("plain")
        Certification.objects.create(user=licensed, name="Drone Pilot Licence", expiry_date=DAY.replace(year=2027))
        found, _ = self.names(self.role(self.small, "Drone Operator"))
        self.assertTrue(found["Pilot"]["available"])
        self.assertTrue(found["Plain"]["blocked"])

    def test_bad_window(self):
        r = self.get(f"roles/{self.role(self.small, 'Photographer').id}/candidates/?from=2026-12-10T17:00&to=2026-12-10T09:00")
        self.assertEqual(r.status_code, 400)


class AssignTests(ManagerCase):
    def assign(self, role, user, **extra):
        return self.post("assignments/", {"project_role": role.id, "user": user.id, **extra})

    def test_assign_notifies_and_logs(self):
        u = self.employee("emp")
        r = self.assign(self.role(self.small, "Photographer"), u)
        self.assertEqual(r.status_code, 201)
        self.assertTrue(Notification.objects.filter(user=u, message__contains="assigned").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="assigned Emp").exists())

    def test_rules_cannot_be_overridden(self):
        free, emp = self.freelancer("free"), self.employee("emp")
        voice = self.role(self.large, "Voice-over Artist")
        r = self.assign(voice, free, override_reason="please")
        self.assertEqual(r.status_code, 400)
        self.assertIn("employees", str(r.data))
        self.assertEqual(self.assign(self.role(self.small, "Videographer"), free).status_code, 400)  # small project
        self.assertEqual(self.assign(self.role(self.large, "Videographer"), free).status_code, 201)
        self.assertEqual(self.assign(voice, emp).status_code, 201)

    def test_double_booking_needs_a_reason(self):
        u = self.employee("emp")
        self.assign(self.role(self.small, "Photographer"), u)
        second = self.role(self.large, "Videographer")
        r = self.assign(second, u)
        self.assertEqual(r.status_code, 400)
        self.assertIn("override_reason", r.data)
        r = self.assign(second, u, override_reason="Client moved the first shoot")
        self.assertEqual(r.status_code, 201)
        self.assertTrue(AuditLog.objects.filter(action__contains="Client moved the first shoot").exists())
        self.assertEqual(Assignment.objects.filter(user=u).count(), 2)

    def test_leave_blocks_even_with_a_reason(self):
        u = self.employee("emp")
        LeaveRequest.objects.create(employee=u.employee_profile, from_date=DAY, to_date=DAY, status="approved")
        r = self.assign(self.role(self.small, "Photographer"), u, override_reason="urgent")
        self.assertEqual(r.status_code, 400)
        self.assertIn("leave", str(r.data))

    def test_suspended_people_cannot_be_assigned(self):
        u = self.employee("emp")
        u.status = "suspended"
        u.save()
        self.assertEqual(self.assign(self.role(self.small, "Photographer"), u).status_code, 400)

    def test_cancel_frees_the_person(self):
        u = self.employee("emp")
        a = Assignment.objects.get(pk=self.assign(self.role(self.small, "Photographer"), u).data["id"])
        r = self.api.patch(f"/api/manager/assignments/{a.id}/", {"status": "cancelled"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.assign(self.role(self.large, "Videographer"), u).status_code, 201)
        self.assertEqual(self.api.patch(f"/api/manager/assignments/{a.id}/", {"status": "done"}, format="json").status_code, 400)

    def test_custom_times(self):
        u = self.employee("emp")
        r = self.assign(self.role(self.small, "Photographer"), u, from_time="2026-12-10T13:00", to_time="2026-12-10T10:00")
        self.assertEqual(r.status_code, 400)
