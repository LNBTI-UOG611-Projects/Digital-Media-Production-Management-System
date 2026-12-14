from datetime import timedelta

from django.utils import timezone

from apps.accounts.models import Certification
from apps.assignments.models import Assignment
from apps.employees.models import LeaveRequest
from apps.freelancers.models import PortfolioItem
from apps.notifications.models import Notification
from apps.ratings.models import Rating
from apps.reports.models import AuditLog

from .testbase import ManagerCase, at, DAY


class EmployeeTests(ManagerCase):
    def test_list_and_detail(self):
        e = self.employee("anna")
        self.skill(e, "Photography", 5)
        Certification.objects.create(user=e, name="Drone Pilot Licence", expiry_date=timezone.localdate() + timedelta(days=30))
        Certification.objects.create(user=e, name="First Aid", expiry_date=timezone.localdate() - timedelta(days=5))
        row = self.get("employees/").data["results"][0]
        self.assertEqual(row["name"], "Anna")
        self.assertEqual(row["skills"][0]["level"], 5)
        flags = {c["name"]: (c["expiring"], c["expired"]) for c in row["certifications"]}
        self.assertEqual(flags["Drone Pilot Licence"], (True, False))
        self.assertEqual(flags["First Aid"], (False, True))
        detail = self.get(f"employees/{e.id}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["job_title"], "Photographer")
        self.assertEqual(self.get("employees/99999/").status_code, 404)

    def test_employees_cannot_read_it(self):
        self.assertEqual(self.get("employees/", user=self.employee("x")).status_code, 403)


class LeaveTests(ManagerCase):
    def setUp(self):
        super().setUp()
        self.e = self.employee("anna")
        self.leave = LeaveRequest.objects.create(employee=self.e.employee_profile, from_date=DAY, to_date=DAY + timedelta(days=1), status="pending")

    def test_list_shows_clashing_work(self):
        Assignment.objects.create(project_role=self.role(self.small, "Photographer"), user=self.e, from_time=at(DAY), to_time=at(DAY, 17))
        data = self.get("leave/").data
        self.assertEqual(data["counts"]["pending"], 1)
        row = data["results"][0]
        self.assertEqual((row["employee"], row["days"]), ("Anna", 2))
        self.assertEqual(row["conflicts"][0]["project"], "Small")

    def test_approve_and_reject(self):
        r = self.post(f"leave/{self.leave.id}/decision/", {"decision": "approve"})
        self.assertEqual(r.data["status"], "approved")
        self.assertTrue(Notification.objects.filter(user=self.e, message__contains="approved").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="approved leave for Anna").exists())
        self.assertEqual(self.post(f"leave/{self.leave.id}/decision/", {"decision": "reject"}).status_code, 400)  # already decided
        self.assertEqual(len(self.get("leave/").data["results"]), 0)
        self.assertEqual(len(self.get("leave/?status=approved").data["results"]), 1)
        self.assertEqual(self.post(f"leave/{self.leave.id}/decision/", {"decision": "maybe"}).status_code, 400)


class FreelancerTests(ManagerCase):
    def setUp(self):
        super().setUp()
        self.f = self.freelancer("ruwan", tier="applicant")
        self.profile = self.f.freelancer_profile
        self.item = PortfolioItem.objects.create(freelancer=self.profile, link="https://x/1", role_on_item="DOP", tags="wedding")

    def test_list_and_detail(self):
        data = self.get("freelancers/?tier=applicant").data
        self.assertEqual(data["results"][0]["portfolio_total"], 1)
        self.assertEqual(data["counts"]["applicant"], 1)
        self.assertEqual(self.get("freelancers/?tier=approved").data["results"], [])
        d = self.get(f"freelancers/{self.profile.id}/").data
        self.assertEqual(d["portfolio"][0]["verification"], "unverified")

    def test_review_marks_the_item(self):
        r = self.post(f"portfolio-items/{self.item.id}/review/", {"score": 4.5, "verification": "verified"})
        self.assertEqual(r.status_code, 201)
        d = self.get(f"freelancers/{self.profile.id}/").data["portfolio"][0]
        self.assertEqual((d["verification"], d["average"], d["reviews"][0]["reviewer"]), ("verified", 4.5, "Boss"))
        self.assertEqual(self.post(f"portfolio-items/{self.item.id}/review/", {"score": 9, "verification": "verified"}).status_code, 400)
        self.assertEqual(self.post(f"portfolio-items/{self.item.id}/review/", {"score": 3, "verification": "great"}).status_code, 400)
        self.assertEqual(self.post(f"portfolio-items/{self.item.id}/review/", {"score": 3}).status_code, 400)

    def test_tier_changes_and_blocking(self):
        url = f"freelancers/{self.profile.id}/tier/"
        self.assertEqual(self.post(url, {"tier": "approved"}).data["tier"], "approved")
        self.f.refresh_from_db()
        self.assertEqual(self.f.status, "active")
        self.assertEqual(self.post(url, {"tier": "blacklisted"}).status_code, 400)  # needs a reason
        self.assertEqual(self.post(url, {"tier": "blacklisted", "reason": "No-show twice"}).status_code, 200)
        self.f.refresh_from_db()
        self.assertEqual(self.f.status, "blacklisted")
        self.assertTrue(AuditLog.objects.filter(action__contains="No-show twice").exists())
        self.assertEqual(self.post(url, {"tier": "approved"}).status_code, 403)  # only the owner reinstates
        self.assertEqual(self.post(url, {"tier": "approved"}, user=self.owner).status_code, 200)
        self.f.refresh_from_db()
        self.assertEqual(self.f.status, "active")
        self.assertEqual(self.post(url, {"tier": "legend"}).status_code, 400)


class ScheduleTests(ManagerCase):
    def test_week_view(self):
        e = self.employee("anna")
        Assignment.objects.create(project_role=self.role(self.small, "Photographer"), user=e, from_time=at(DAY), to_time=at(DAY, 17))
        d = self.get("schedule/?date=2026-12-10").data
        self.assertEqual(d["week"]["label"], "7 to 13 December 2026")
        self.assertEqual(d["assignments"][0]["person"], "Anna")
        self.assertEqual(d["schedule"][0]["cells"][3]["type"], "shoot")  # Thursday 10 December
        self.assertEqual(self.get("schedule/?date=nope").status_code, 400)

    def test_month_view(self):
        anna, ben = self.employee("anna"), self.employee("ben", "Editor")
        Assignment.objects.create(project_role=self.role(self.small, "Photographer"), user=anna, from_time=at(DAY), to_time=at(DAY, 17))
        Assignment.objects.create(project_role=self.role(self.large, "Photographer"), user=anna, from_time=at(DAY, 15), to_time=at(DAY, 19))
        Assignment.objects.create(project_role=self.role(self.large, "Video editor"), user=ben,
                                  from_time=at(DAY + timedelta(days=1)), to_time=at(DAY + timedelta(days=2), 17))
        LeaveRequest.objects.create(employee=ben.employee_profile, from_date=DAY - timedelta(days=2), to_date=DAY - timedelta(days=1), status="approved")
        d = self.get("schedule/?month=2026-12").data
        self.assertEqual((d["from"], d["to"], len(d["days"])), ("2026-11-30", "2027-01-10", 42))  # Monday-first 6-week grid
        day = {x["date"]: x for x in d["days"]}
        self.assertEqual(len(day["2026-12-10"]["jobs"]), 2)
        self.assertEqual(day["2026-12-10"]["conflicts"], ["Anna"])  # two overlapping jobs
        self.assertEqual([j["type"] for j in day["2026-12-11"]["jobs"]], ["edit"])
        self.assertEqual(len(day["2026-12-12"]["jobs"]), 1)  # a two-day job shows on both days
        self.assertEqual((day["2026-12-08"]["leave"], day["2026-12-09"]["leave"]), (["Ben"], ["Ben"]))
        self.assertEqual(self.get("schedule/?month=2026-13").status_code, 400)
