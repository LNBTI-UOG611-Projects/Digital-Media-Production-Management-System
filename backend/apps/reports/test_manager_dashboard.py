from datetime import date, datetime, timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.clients.models import Client
from apps.employees.models import EmployeeProfile, LeaveRequest
from apps.projects.models import Project, ProjectRole

REF = date(2026, 11, 18)  # a Wednesday; the week is Mon 16 to Sun 22 November


def at(day, hour):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour))


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="Lova@1234", role=role, **kw)


@override_settings(TIME_ZONE="Asia/Colombo")
class ManagerDashboardTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.manager = make("boss", "manager")
        self.client_co = Client.objects.create(company_name="Test Co", client_type="company")
        self.project = Project.objects.create(title="Alpha", client=self.client_co, stage="production", end_date=REF + timedelta(days=3))
        self.e1, self.e2, self.e3 = (make(n, "employee", first_name=n.title()) for n in ("anna", "bob", "cara"))
        for u in (self.e1, self.e2, self.e3):
            EmployeeProfile.objects.create(user=u, job_title="Photographer")

    def role(self, kind="Photographer"):
        return ProjectRole.objects.create(project=self.project, role_type=kind)

    def assign(self, user, day, start=9, end=17, kind="Photographer"):
        return Assignment.objects.create(project_role=self.role(kind), user=user, from_time=at(day, start), to_time=at(day, end))

    def get(self, params="?date=2026-11-18", user=None):
        self.api.force_authenticate(user or self.manager)
        return self.api.get(f"/api/manager/dashboard/{params}")

    def cell(self, data, person, day_index):
        row = next(r for r in data["schedule"] if r["person"] == person)
        return row["cells"][day_index]

    def test_only_owner_and_manager_can_open_it(self):
        self.assertEqual(self.get(user=self.e1).status_code, 403)
        self.assertEqual(self.get(user=make("cli", "client")).status_code, 403)
        self.assertEqual(self.get(user=make("own", "owner")).status_code, 200)
        self.assertEqual(APIClient().get("/api/manager/dashboard/").status_code, 401)

    def test_bad_date_is_rejected(self):
        self.assertEqual(self.get("?date=18-11-2026").status_code, 400)

    def test_week_and_days(self):
        data = self.get().data
        self.assertEqual(data["week"]["label"], "16 to 22 November 2026")
        self.assertEqual(data["days"][0], "Mon 16")
        self.assertEqual(len(data["days"]), 7)

    def test_schedule_cells(self):
        self.assign(self.e1, date(2026, 11, 18))  # Wednesday shoot
        self.assign(self.e2, date(2026, 11, 19), 9, 13)  # Thursday, two overlapping jobs
        self.assign(self.e2, date(2026, 11, 19), 11, 15)
        self.assign(self.e3, date(2026, 11, 17), kind="Video Editor")
        data = self.get().data
        self.assertEqual(self.cell(data, "Anna", 2)["type"], "shoot")
        self.assertEqual(self.cell(data, "Anna", 0)["type"], "free")
        self.assertEqual(self.cell(data, "Bob", 3)["type"], "conflict")
        self.assertEqual(self.cell(data, "Cara", 1)["type"], "edit")
        self.assertEqual(self.cell(data, "Anna", 2)["label"], "Alpha")

    def test_back_to_back_jobs_are_not_a_conflict(self):
        self.assign(self.e2, date(2026, 11, 19), 9, 12)
        self.assign(self.e2, date(2026, 11, 19), 12, 15)
        self.assertEqual(self.cell(self.get().data, "Bob", 3)["type"], "shoot")

    def test_leave_utilisation_and_workload(self):
        self.assign(self.e1, date(2026, 11, 18))
        self.assign(self.e2, date(2026, 11, 19))
        LeaveRequest.objects.create(employee=self.e3.employee_profile, from_date=date(2026, 11, 20), to_date=date(2026, 11, 20), status="approved")
        data = self.get().data
        self.assertEqual(self.cell(data, "Cara", 4)["type"], "leave")
        # busy 2 days of 14 available weekdays (5 + 5 + 4)
        self.assertEqual(data["kpis"][0]["value"], "14%")
        self.assertEqual({w["name"]: w["percent"] for w in data["workload"]}["Anna"], 20)
        self.assertEqual({w["name"]: w["percent"] for w in data["workload"]}["Cara"], 0)

    def test_pending_counts_and_at_risk(self):
        LeaveRequest.objects.create(employee=self.e1.employee_profile, from_date=REF, to_date=REF, status="pending")
        data = self.get().data
        self.assertEqual(data["kpis"][1]["value"], "1")
        self.assertEqual(data["pending_actions"][0]["count"], 1)
        # the project ends in 3 days and is still in production
        self.assertEqual(data["kpis"][3]["value"], "1")
        self.assertEqual(data["kpis"][3]["tone"], "alert")
        self.assertIn("Due in 3 day(s)", data["at_risk"][0]["reason"])
