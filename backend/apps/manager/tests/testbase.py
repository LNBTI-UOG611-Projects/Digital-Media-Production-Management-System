from datetime import date, datetime, timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Skill, User, UserSkill
from apps.clients.models import Client
from apps.employees.models import EmployeeProfile
from apps.freelancers.models import FreelancerProfile
from apps.projects.models import Project, ProjectRole

DAY = date(2026, 12, 10)


def at(day, hour=9):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour))


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="Lova@1234", role=role, **kw)


@override_settings(TIME_ZONE="Asia/Colombo")
class ManagerCase(TestCase):
    """Base class: a manager, an owner, a client company, a small and a large project."""

    def setUp(self):
        self.api = APIClient()
        self.manager = make("boss", "manager", first_name="Boss")
        self.owner = make("own", "owner")
        self.api.force_authenticate(self.manager)
        self.company = Client.objects.create(client_type="company", company_name="Test Co")
        self.small = Project.objects.create(title="Small", client=self.company, is_large=False, start_date=DAY, end_date=DAY, stage="quoted")
        self.large = Project.objects.create(title="Large", client=self.company, is_large=True, start_date=DAY, end_date=DAY, stage="quoted")

    def employee(self, name, title="Photographer"):
        u = make(name, "employee", first_name=name.title())
        EmployeeProfile.objects.create(user=u, job_title=title, day_rate=25000)
        return u

    def freelancer(self, name, tier="approved"):
        u = make(name, "freelancer", first_name=name.title())
        FreelancerProfile.objects.create(user=u, tier=tier, day_rate=40000)
        return u

    def role(self, project, kind):
        return ProjectRole.objects.create(project=project, role_type=kind)

    def skill(self, user, name, level=4, verified=True):
        return UserSkill.objects.create(user=user, skill=Skill.objects.get_or_create(name=name)[0], level=level, verified=verified)

    def post(self, url, data=None, user=None):
        if user:
            self.api.force_authenticate(user)
        return self.api.post(f"/api/manager/{url}", data or {}, format="json")

    def get(self, url, user=None):
        if user:
            self.api.force_authenticate(user)
        return self.api.get(f"/api/manager/{url}")
