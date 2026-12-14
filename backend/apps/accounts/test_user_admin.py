from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.employees.models import EmployeeProfile
from apps.freelancers.models import FreelancerProfile
from apps.reports.models import AuditLog

PASSWORD = "Strong-pass-2026"


def make(username, role, **extra):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password=PASSWORD, role=role, **extra)


def as_user(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


class UserAdminTests(TestCase):
    def setUp(self):
        self.owner = make("nimal", "owner", first_name="Nimal")
        self.api = as_user(self.owner)

    def new(self, **extra):
        body = {"username": "kamal", "email": "Kamal@Lova.lk", "first_name": "Kamal", "last_name": "Perera",
                "role": "employee", "job_title": "Video editor", "password": PASSWORD, **extra}
        return self.api.post("/api/users/", body, format="json")

    def test_only_the_owner_can_manage_users(self):
        for role in ("manager", "employee", "freelancer", "client"):
            api = as_user(make(f"x_{role}", role))
            self.assertEqual(api.get("/api/users/").status_code, 403, role)
            self.assertEqual(api.get("/api/roles/").status_code, 403, role)
        self.assertEqual(APIClient().get("/api/users/").status_code, 401)

    def test_roles_are_listed_with_counts(self):
        make("dilani", "manager")
        make("old", "manager", status="inactive")
        roles = {r["value"]: r for r in self.api.get("/api/roles/").data}
        self.assertEqual(list(roles), ["owner", "manager", "employee", "freelancer", "client"])
        self.assertEqual((roles["manager"]["active_users"], roles["manager"]["total_users"]), (1, 2))
        self.assertFalse(roles["client"]["assignable"])

    def test_create_employee_and_freelancer(self):
        r = self.new()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data["email"], r.data["job_title"], r.data["status"]), ("kamal@lova.lk", "Video editor", "active"))
        self.assertTrue(User.objects.get(username="kamal").check_password(PASSWORD))
        r = self.new(username="ruwan", email="ruwan@lova.lk", role="freelancer", job_title="")
        self.assertEqual(r.data["tier"], "probation")
        self.assertTrue(AuditLog.objects.filter(action__startswith="created employee 'Kamal Perera'").exists())

    def test_create_validation(self):
        make("taken", "manager")
        r = self.new(username="taken", email="taken@lova.lk", job_title="", password="123", role="client")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(set(r.data), {"username", "email", "role"})
        r = self.new(job_title="  ", password="password")
        self.assertEqual(set(r.data), {"job_title"})
        r = self.new(password="password")
        self.assertIn("password", r.data)

    def test_change_role(self):
        emp = User.objects.get(pk=self.new().data["id"])
        r = self.api.patch(f"/api/users/{emp.id}/", {"role": "freelancer"}, format="json")
        self.assertEqual((r.status_code, r.data["role"], r.data["tier"]), (200, "freelancer", "probation"))
        self.assertTrue(EmployeeProfile.objects.filter(user=emp).exists())  # old profile kept
        self.assertTrue(AuditLog.objects.filter(action__contains="from employee to freelancer").exists())

        r = self.api.patch(f"/api/users/{emp.id}/", {"role": "employee"}, format="json")
        self.assertEqual(r.data["job_title"], "Video editor")  # profile reused

        client = make("kasun", "client")
        self.assertIn("role", self.api.patch(f"/api/users/{client.id}/", {"role": "manager"}, format="json").data)
        self.assertIn("role", self.api.patch(f"/api/users/{self.owner.id}/", {"role": "manager"}, format="json").data)

    def test_upcoming_work_blocks_role_change_and_deactivation(self):
        from apps.assignments.models import Assignment
        from apps.clients.models import Client
        from apps.projects.models import Project, ProjectRole
        fl = make("amali", "freelancer")
        FreelancerProfile.objects.create(user=fl, tier="approved")
        project = Project.objects.create(client=Client.objects.create(), title="Hotel film")
        start = timezone.now() + timedelta(days=3)
        Assignment.objects.create(project_role=ProjectRole.objects.create(project=project, role_type="Camera"), user=fl,
                                  from_time=start, to_time=start + timedelta(hours=8))
        self.assertIn("upcoming jobs", self.api.patch(f"/api/users/{fl.id}/", {"role": "employee", "job_title": "x"},
                                                      format="json").data["role"][0])
        r = self.api.post(f"/api/users/{fl.id}/deactivate/", {"reason": "Moving abroad"}, format="json")
        self.assertEqual(r.status_code, 409)
        self.assertIn("Hotel film", r.data["detail"])

    def test_deactivate_and_reactivate(self):
        mgr = make("dilani", "manager")
        self.assertEqual(self.api.post(f"/api/users/{mgr.id}/deactivate/", {"reason": ""}, format="json").status_code, 400)
        r = self.api.post(f"/api/users/{mgr.id}/deactivate/", {"reason": "Left the company"}, format="json")
        self.assertEqual(r.data["status"], "inactive")
        # An old token stops working at once, and login is refused
        self.assertEqual(as_user(User.objects.get(pk=mgr.pk)).get("/api/packages/").status_code, 403)
        login = APIClient().post("/api/auth/token/", {"username": "dilani", "password": PASSWORD}, format="json")
        self.assertEqual(login.status_code, 401)
        self.assertEqual(self.api.post(f"/api/users/{mgr.id}/deactivate/", {"reason": "again"}, format="json").status_code, 409)

        self.assertEqual(self.api.post(f"/api/users/{mgr.id}/reactivate/").data["status"], "active")
        self.assertEqual(as_user(User.objects.get(pk=mgr.pk)).get("/api/packages/").status_code, 200)
        self.assertEqual(self.api.post(f"/api/users/{mgr.id}/reactivate/").status_code, 409)

    def test_owner_cannot_lock_everyone_out(self):
        self.assertEqual(self.api.post(f"/api/users/{self.owner.id}/deactivate/", {"reason": "test"}, format="json").status_code, 409)
        other = make("co", "owner")
        self.assertEqual(self.api.post(f"/api/users/{other.id}/deactivate/", {"reason": "Sold share"}, format="json").status_code, 200)
        # with two active owners again, one may make the other a manager
        other.status = "active"
        other.save()
        r = as_user(other).patch(f"/api/users/{self.owner.id}/", {"role": "manager"}, format="json")
        self.assertEqual(r.status_code, 200)  # two active owners, so allowed
        r = as_user(User.objects.get(pk=self.owner.pk)).patch(f"/api/users/{other.id}/", {"role": "manager"}, format="json")
        self.assertEqual(r.status_code, 403)  # nimal is no longer an owner

    def test_reset_password_and_list_filters(self):
        mgr = make("dilani", "manager", first_name="Dilani")
        self.assertIn("password", self.api.post(f"/api/users/{mgr.id}/reset-password/", {"password": "123"}, format="json").data)
        self.assertEqual(self.api.post(f"/api/users/{mgr.id}/reset-password/", {"password": "New-pass-9921"},
                                       format="json").status_code, 200)
        self.assertTrue(User.objects.get(pk=mgr.pk).check_password("New-pass-9921"))
        self.assertFalse(AuditLog.objects.filter(action__contains="New-pass").exists())
        names = lambda q: [u["username"] for u in self.api.get(f"/api/users/{q}").data]
        self.assertEqual(names("?role=manager"), ["dilani"])
        self.assertEqual(names("?search=dila"), ["dilani"])
        rows = self.api.get("/api/users/").data
        self.assertTrue(next(u for u in rows if u["username"] == "nimal")["is_self"])
