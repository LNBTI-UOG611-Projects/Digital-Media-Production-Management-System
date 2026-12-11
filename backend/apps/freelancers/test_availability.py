from datetime import datetime, time, timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.clients.models import Client
from apps.projects.models import Project, ProjectRole
from apps.scheduling.models import Availability

from .models import FreelancerProfile

URL = "/api/freelancer/availability/"


def make(username, role):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="x", role=role)


class AvailabilityTests(TestCase):
    def setUp(self):
        self.user = make("ruwan", "freelancer")
        self.profile = FreelancerProfile.objects.create(user=self.user, tier="approved")
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.today = timezone.localdate()

    def day(self, n):
        return self.today + timedelta(days=n)

    def book(self, n, hours=8):
        project = Project.objects.create(client=Client.objects.create(), title="Hotel film")
        start = timezone.make_aware(datetime.combine(self.day(n), time(9)))
        return Assignment.objects.create(project_role=ProjectRole.objects.create(project=project, role_type="Camera"),
                                         user=self.user, from_time=start, to_time=start + timedelta(hours=hours))

    def get(self, n):
        rows = self.api.get(f"{URL}?from={self.day(0)}&to={self.day(30)}").data["days"]
        return next(r for r in rows if r["date"] == self.day(n).isoformat())

    def test_default_range_and_states(self):
        self.book(3)
        Availability.objects.create(user=self.user, day=self.day(5), is_free=False)
        data = self.api.get(URL).data
        self.assertEqual(data["from"], self.today.replace(day=1).isoformat())
        self.assertGreaterEqual(len(data["days"]), 334)
        self.assertTrue(data["can_edit"])
        self.assertEqual(self.get(3)["status"], "booked")
        self.assertEqual(self.get(3)["bookings"][0]["project_title"], "Hotel film")
        self.assertEqual(self.get(5)["status"], "unavailable")
        self.assertEqual(self.get(6)["status"], "available")

    def test_mark_unavailable_then_available(self):
        days = [self.day(10).isoformat(), self.day(11).isoformat(), self.day(10).isoformat()]
        r = self.api.post(URL, {"days": days, "available": False}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(Availability.objects.filter(user=self.user, is_free=False).count(), 2)
        self.api.post(URL, {"days": days, "available": False}, format="json")  # repeat: no duplicates
        self.assertEqual(Availability.objects.filter(user=self.user).count(), 2)
        self.assertEqual(self.get(10)["status"], "unavailable")

        self.api.post(URL, {"days": [self.day(10).isoformat()], "available": True}, format="json")
        self.assertEqual(self.get(10)["status"], "available")
        self.assertEqual(Availability.objects.filter(user=self.user).count(), 1)

    def test_old_free_rows_become_unavailable(self):
        Availability.objects.create(user=self.user, day=self.day(2), is_free=True)  # as in the demo data
        self.api.post(URL, {"days": [self.day(2).isoformat()], "available": False}, format="json")
        self.assertFalse(Availability.objects.get(user=self.user, day=self.day(2)).is_free)

    def test_rules(self):
        self.book(4, hours=40)  # covers days 4 and 5
        r = self.api.post(URL, {"days": [self.day(3).isoformat(), self.day(5).isoformat()], "available": False}, format="json")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["booked_days"], [self.day(5).isoformat()])
        self.assertEqual(Availability.objects.count(), 0)  # nothing changed
        self.assertIn("Past", self.api.post(URL, {"days": [self.day(-1).isoformat()], "available": False}, format="json").data["days"][0])
        self.assertIn("year", self.api.post(URL, {"days": [self.day(400).isoformat()], "available": False}, format="json").data["days"][0])
        self.assertEqual(self.api.get(f"{URL}?from={self.day(0)}&to={self.day(500)}").status_code, 400)
        self.assertEqual(self.api.get(f"{URL}?from=nope").status_code, 400)

    def test_blacklisted_read_only_and_only_freelancers(self):
        self.profile.tier = "blacklisted"
        self.profile.save()
        self.assertFalse(self.api.get(URL).data["can_edit"])
        self.assertEqual(self.api.post(URL, {"days": [self.day(1).isoformat()], "available": False}, format="json").status_code, 403)
        other = APIClient()
        other.force_authenticate(make("dilani", "manager"))
        self.assertEqual(other.get(URL).status_code, 403)

    def test_dashboard_week_agrees(self):
        self.api.post(URL, {"days": [self.day(1).isoformat()], "available": False}, format="json")
        week = self.api.get("/api/freelancer/dashboard/").data["availability"]
        self.assertEqual(week[1]["status"], "unavailable")
