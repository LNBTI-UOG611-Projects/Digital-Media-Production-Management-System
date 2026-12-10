from datetime import date, timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.assignments.models import Assignment, Task
from apps.clients.models import Client
from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.employees.models import AttendanceLog, EmployeeProfile, ExpenseClaim, LeaveRequest, Timesheet
from apps.notifications.models import Notification
from apps.projects.models import CallSheet, Project, ProjectRole
from apps.ratings.models import PerformanceMetric, Rating, RatingScore


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="Lova@1234", role=role, **kw)


class EmployeeApiTestCase(TestCase):
    """A manager, two employees (me and other), two projects. I work on project A only."""

    def setUp(self):
        now = timezone.now()
        self.manager = make("dilani", "manager", first_name="Dilani")
        self.me = make("kasun", "employee", first_name="Kasun", last_name="Silva")
        self.other = make("ruwan", "employee")
        self.profile = EmployeeProfile.objects.create(user=self.me, manager=self.manager, job_title="Photographer", annual_leave_days=10)
        self.other_profile = EmployeeProfile.objects.create(user=self.other, job_title="Editor")

        client = Client.objects.create()
        self.project_a = Project.objects.create(client=client, title="Wedding A", stage="production")
        self.project_b = Project.objects.create(client=client, title="Corporate B", stage="production")
        role_a = ProjectRole.objects.create(project=self.project_a, role_type="Photographer")
        role_b = ProjectRole.objects.create(project=self.project_b, role_type="Editor")
        self.shoot = Assignment.objects.create(project_role=role_a, user=self.me, from_time=now + timedelta(hours=1), to_time=now + timedelta(hours=5))
        self.other_shoot = Assignment.objects.create(project_role=role_b, user=self.other, from_time=now, to_time=now + timedelta(hours=3))

        self.task = Task.objects.create(project=self.project_a, assignment=self.shoot, title="Cull photos", due_date=date.today())
        self.other_task = Task.objects.create(project=self.project_b, assignment=self.other_shoot, title="Edit reel")
        self.deliverable = Deliverable.objects.create(project=self.project_a, name="Album", type="photo")
        self.other_deliverable = Deliverable.objects.create(project=self.project_b, name="Reel", type="video")
        self.sheet = CallSheet.objects.create(project=self.project_a, call_time=now + timedelta(hours=1), notes="Bring drone")
        self.other_sheet = CallSheet.objects.create(project=self.project_b, call_time=now)

        self.api = APIClient()
        self.api.force_authenticate(self.me)

    def manager_notes(self, kind):
        return Notification.objects.filter(user=self.manager, kind=kind)


class AccessTests(EmployeeApiTestCase):
    URLS = [
        "/api/employee/dashboard/", "/api/tasks/", "/api/schedule/me/", "/api/deliverables/",
        "/api/leave-requests/", "/api/leave-requests/balance/", "/api/timesheets/",
        "/api/expense-claims/", "/api/ratings/me/summary/",
    ]

    def test_needs_login(self):
        for url in self.URLS:
            self.assertEqual(APIClient().get(url).status_code, 401, url)

    def test_other_roles_are_refused(self):
        api = APIClient()
        api.force_authenticate(make("chamari", "client"))
        for url in self.URLS:
            self.assertEqual(api.get(url).status_code, 403, url)

    def test_employee_without_profile_gets_clear_error(self):
        api = APIClient()
        api.force_authenticate(make("newbie", "employee"))
        r = api.get("/api/employee/dashboard/")
        self.assertEqual(r.status_code, 403)
        self.assertIn("profile", r.data["detail"])

    def test_all_pages_load(self):
        for url in self.URLS:
            self.assertEqual(self.api.get(url).status_code, 200, url)


class DashboardTests(EmployeeApiTestCase):
    def test_dashboard_contents(self):
        r = self.api.get("/api/employee/dashboard/")
        self.assertEqual(r.data["profile"]["job_title"], "Photographer")
        self.assertEqual([a["id"] for a in r.data["today"]], [self.shoot.id])
        self.assertEqual(r.data["tasks"]["todo"], 1)
        self.assertEqual(r.data["leave_balance"]["remaining"], 10)


class TaskTests(EmployeeApiTestCase):
    def test_lists_only_my_tasks(self):
        r = self.api.get("/api/tasks/?mine=true")
        self.assertEqual([t["id"] for t in r.data], [self.task.id])
        self.assertEqual(r.data[0]["project_title"], "Wedding A")

    def test_change_status_and_manager_is_told_when_done(self):
        r = self.api.patch(f"/api/tasks/{self.task.id}/", {"status": "done"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "done")
        self.assertEqual(self.manager_notes("task_done").count(), 1)

    def test_only_status_can_change(self):
        r = self.api.patch(f"/api/tasks/{self.task.id}/", {"status": "done", "title": "Hacked"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.task.refresh_from_db()
        self.assertEqual(self.task.title, "Cull photos")

    def test_bad_status_rejected(self):
        self.assertEqual(self.api.patch(f"/api/tasks/{self.task.id}/", {"status": "nope"}, format="json").status_code, 400)

    def test_cannot_touch_someone_elses_task(self):
        self.assertEqual(self.api.patch(f"/api/tasks/{self.other_task.id}/", {"status": "done"}, format="json").status_code, 404)

    def test_put_not_allowed(self):
        self.assertEqual(self.api.put(f"/api/tasks/{self.task.id}/", {"status": "done"}, format="json").status_code, 405)


class ScheduleTests(EmployeeApiTestCase):
    def test_my_schedule(self):
        r = self.api.get("/api/schedule/me/")
        self.assertEqual([a["id"] for a in r.data["results"]], [self.shoot.id])
        self.assertEqual(r.data["results"][0]["call_sheets"][0]["id"], self.sheet.id)

    def test_cancelled_assignments_hidden(self):
        self.shoot.status = "cancelled"
        self.shoot.save()
        self.assertEqual(self.api.get("/api/schedule/me/").data["results"], [])

    def test_bad_date(self):
        self.assertEqual(self.api.get("/api/schedule/me/?from=12-01-2026").status_code, 400)

    def test_call_sheet_with_crew(self):
        r = self.api.get(f"/api/call-sheets/{self.sheet.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["notes"], "Bring drone")
        self.assertEqual(r.data["crew"][0]["name"], "Kasun Silva")

    def test_cannot_see_other_projects_call_sheet(self):
        self.assertEqual(self.api.get(f"/api/call-sheets/{self.other_sheet.id}/").status_code, 404)


class DeliverableTests(EmployeeApiTestCase):
    def test_lists_deliverables_of_my_projects(self):
        r = self.api.get("/api/deliverables/?mine=true")
        self.assertEqual([d["id"] for d in r.data], [self.deliverable.id])

    def test_submit_versions_numbered_in_order(self):
        url = f"/api/deliverables/{self.deliverable.id}/versions/"
        r1 = self.api.post(url, {"proof_link": "https://drive.google.com/proof1"}, format="json")
        r2 = self.api.post(url, {"proof_link": "https://drive.google.com/proof2", "final_link": "https://drive.google.com/final"}, format="json")
        self.assertEqual((r1.status_code, r2.status_code), (201, 201))
        self.assertEqual((r1.data["version_no"], r2.data["version_no"]), (1, 2))
        self.assertEqual(r1.data["visibility"], "internal")
        self.deliverable.refresh_from_db()
        self.assertEqual(self.deliverable.status, "in_review")
        self.assertEqual(self.manager_notes("deliverable_submitted").count(), 2)

    def test_link_must_be_a_url(self):
        url = f"/api/deliverables/{self.deliverable.id}/versions/"
        self.assertEqual(self.api.post(url, {"proof_link": "my drive folder"}, format="json").status_code, 400)
        self.assertEqual(self.api.post(url, {}, format="json").status_code, 400)

    def test_cannot_submit_to_other_project(self):
        r = self.api.post(f"/api/deliverables/{self.other_deliverable.id}/versions/", {"proof_link": "https://x.com/a"}, format="json")
        self.assertEqual(r.status_code, 404)
        self.assertFalse(DeliverableVersion.objects.exists())


class LeaveTests(EmployeeApiTestCase):
    def ask(self, start, end, **extra):
        return self.api.post("/api/leave-requests/", {"from_date": start, "to_date": end, **extra}, format="json")

    def test_request_leave_and_balance(self):
        year = timezone.localdate().year
        r = self.ask(f"{year}-03-02", f"{year}-03-04", reason="Family trip")
        self.assertEqual(r.status_code, 201)
        self.assertEqual((r.data["days"], r.data["status"], r.data["leave_type"]), (3, "pending", "annual"))
        self.assertEqual(self.manager_notes("leave_requested").count(), 1)
        LeaveRequest.objects.create(employee=self.profile, from_date=date(year, 1, 5), to_date=date(year, 1, 6), status="approved")
        b = self.api.get("/api/leave-requests/balance/").data
        self.assertEqual((b["allowance"], b["used"], b["pending"], b["remaining"]), (10, 2, 3, 8))

    def test_end_before_start(self):
        self.assertEqual(self.ask("2026-05-05", "2026-05-01").status_code, 400)

    def test_overlap_rejected(self):
        self.assertEqual(self.ask("2026-05-01", "2026-05-03").status_code, 201)
        self.assertEqual(self.ask("2026-05-03", "2026-05-04").status_code, 400)

    def test_cannot_exceed_annual_allowance_but_sick_leave_is_fine(self):
        self.assertEqual(self.ask("2026-06-01", "2026-06-11").status_code, 400)  # 11 days > 10
        self.assertEqual(self.ask("2026-06-01", "2026-06-11", leave_type="sick").status_code, 201)

    def test_status_cannot_be_set_by_employee(self):
        r = self.ask("2026-07-01", "2026-07-01", status="approved")
        self.assertEqual(r.data["status"], "pending")

    def test_list_is_own_only(self):
        LeaveRequest.objects.create(employee=self.other_profile, from_date=date(2026, 1, 1), to_date=date(2026, 1, 1))
        self.assertEqual(self.api.get("/api/leave-requests/").data, [])


class TimesheetTests(EmployeeApiTestCase):
    def test_log_hours(self):
        today = timezone.localdate()
        r = self.api.post("/api/timesheets/", {"day": today, "hours": "7.5"}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self.api.get("/api/timesheets/").data[0]["hours"], "7.50")
        self.assertEqual(self.api.post("/api/timesheets/", {"day": today, "hours": "1"}, format="json").status_code, 400)

    def test_invalid_hours_and_future_day(self):
        today = timezone.localdate()
        self.assertEqual(self.api.post("/api/timesheets/", {"day": today, "hours": "25"}, format="json").status_code, 400)
        self.assertEqual(self.api.post("/api/timesheets/", {"day": today, "hours": "0"}, format="json").status_code, 400)
        self.assertEqual(self.api.post("/api/timesheets/", {"day": today + timedelta(days=1), "hours": "8"}, format="json").status_code, 400)

    def test_list_is_own_only(self):
        Timesheet.objects.create(employee=self.other_profile, day=timezone.localdate(), hours=8)
        self.assertEqual(self.api.get("/api/timesheets/").data, [])


class CheckInTests(EmployeeApiTestCase):
    def test_check_in_once(self):
        r = self.api.post(f"/api/assignments/{self.shoot.id}/check-in/")
        self.assertEqual(r.status_code, 201)
        self.assertFalse(r.data["late"])
        self.shoot.refresh_from_db()
        self.assertEqual(self.shoot.status, "in_progress")
        self.assertEqual(self.api.post(f"/api/assignments/{self.shoot.id}/check-in/").status_code, 400)
        self.assertEqual(AttendanceLog.objects.count(), 1)

    def test_too_early_and_too_late(self):
        now = timezone.now()
        self.shoot.from_time, self.shoot.to_time = now + timedelta(hours=3), now + timedelta(hours=6)
        self.shoot.save()
        self.assertEqual(self.api.post(f"/api/assignments/{self.shoot.id}/check-in/").status_code, 400)
        self.shoot.from_time, self.shoot.to_time = now - timedelta(hours=6), now - timedelta(hours=1)
        self.shoot.save()
        self.assertEqual(self.api.post(f"/api/assignments/{self.shoot.id}/check-in/").status_code, 400)

    def test_cannot_check_in_for_someone_else(self):
        self.assertEqual(self.api.post(f"/api/assignments/{self.other_shoot.id}/check-in/").status_code, 404)


class ExpenseClaimTests(EmployeeApiTestCase):
    def claim(self, **overrides):
        data = {
            "project": self.project_a.id, "category": "travel", "amount": "3500.00",
            "spent_on": str(timezone.localdate()), "receipt_link": "https://drive.google.com/receipt", **overrides,
        }
        return self.api.post("/api/expense-claims/", data, format="json")

    def test_submit_claim(self):
        r = self.claim(status="approved")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data["status"], "pending")  # cannot approve own claim
        self.assertEqual(r.data["project_title"], "Wedding A")
        self.assertEqual(self.manager_notes("expense_claimed").count(), 1)
        self.assertEqual(len(self.api.get("/api/expense-claims/").data), 1)

    def test_validation(self):
        self.assertEqual(self.claim(project=self.project_b.id).status_code, 400)  # not my project
        self.assertEqual(self.claim(amount="0").status_code, 400)
        self.assertEqual(self.claim(receipt_link="receipt.jpg").status_code, 400)
        self.assertEqual(self.claim(spent_on=str(timezone.localdate() + timedelta(days=2))).status_code, 400)
        self.assertFalse(ExpenseClaim.objects.exists())


class RatingSummaryTests(EmployeeApiTestCase):
    def test_summary_and_composite(self):
        r1 = Rating.objects.create(assignment=self.shoot, rater=self.manager, rater_type="manager", overall=Decimal("4.00"), comment="Great")
        client_user = make("chamari", "client")
        Rating.objects.create(assignment=self.shoot, rater=client_user, rater_type="client", overall=Decimal("5.00"))
        RatingScore.objects.create(rating=r1, criterion="quality", stars=4)
        PerformanceMetric.objects.create(assignment=self.shoot, objective_score=Decimal("4.00"))
        Rating.objects.create(assignment=self.other_shoot, rater=self.manager, rater_type="manager", overall=Decimal("1.00"))

        s = self.api.get("/api/ratings/me/summary/").data
        self.assertEqual(s["rating_count"], 2)
        self.assertEqual(s["average_rating"], Decimal("4.50"))
        self.assertEqual(s["composite_score"], Decimal("4.35"))  # 0.7 * 4.5 + 0.3 * 4.0
        self.assertEqual(s["criteria"], {"quality": Decimal("4.00")})
        self.assertEqual(s["by_rater_type"]["client"]["count"], 1)
        self.assertEqual(len(s["recent_feedback"]), 1)
        self.assertNotIn("rater", s["recent_feedback"][0])

    def test_no_ratings_yet(self):
        s = self.api.get("/api/ratings/me/summary/").data
        self.assertIsNone(s["composite_score"])
        self.assertEqual(s["rating_count"], 0)
