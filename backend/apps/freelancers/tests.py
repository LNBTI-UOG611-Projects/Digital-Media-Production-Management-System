from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.clients.models import Client
from apps.finance.models import FreelancerInvoice, Payout
from apps.projects.models import Project, ProjectRole
from apps.ratings.models import Rating, RatingScore
from apps.scheduling.models import Availability

from .models import FreelancerProfile, Invitation, JobApplication, OpenRole

URL = "/api/freelancer/dashboard/"


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="x", role=role, **kw)


class FreelancerDashboardTests(TestCase):
    def setUp(self):
        self.user = make("ruwan", "freelancer", first_name="Ruwan", last_name="Bandara")
        self.profile = FreelancerProfile.objects.create(user=self.user, tier="approved", day_rate=45000)
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.today = timezone.localdate()
        self.client_co = Client.objects.create(client_type="company", company_name="Secret Client Ltd")
        self.big = Project.objects.create(client=self.client_co, title="Secret Client Launch", is_large=True,
                                          stage="confirmed", start_date=self.today + timedelta(days=10))

    def open_role(self, role_type, project=None, **kw):
        pr = ProjectRole.objects.create(project=project or self.big, role_type=role_type, rate=30000)
        return OpenRole.objects.create(project_role=pr, rate_min=25000, rate_max=35000, **kw)

    def test_only_freelancers(self):
        for role in ("owner", "manager", "employee", "client"):
            api = APIClient()
            api.force_authenticate(make(f"u_{role}", role))
            self.assertEqual(api.get(URL).status_code, 403, role)
        self.assertEqual(APIClient().get(URL).status_code, 401)

    def test_applicant_sees_only_application_status(self):
        self.profile.tier = "applicant"
        self.profile.save()
        self.open_role("Videographer")
        data = self.api.get(URL).data
        self.assertEqual(data["application_status"], "applicant")
        for key in ("open_roles", "invitations", "assignments", "earnings"):
            self.assertNotIn(key, data)

    def test_open_roles_are_eligible_only_and_hide_the_client(self):
        ok = self.open_role("Videographer")
        self.open_role("Voice-over Artist")                       # employee-only role
        self.open_role("Photographer", status="filled")           # not open
        small = Project.objects.create(client=self.client_co, title="Small", is_large=False, start_date=self.today)
        self.open_role("Photographer", project=small)             # small project
        applied = self.open_role("Drone camera")
        JobApplication.objects.create(open_role=applied, freelancer=self.profile)  # already applied

        data = self.api.get(URL).data
        self.assertEqual([r["open_role_id"] for r in data["open_roles"]], [ok.id])
        self.assertEqual(data["open_roles"][0]["rate"], 35000.0)
        self.assertNotIn("Secret Client", str(data["open_roles"]))

    def test_invitations_pending_unexpired_and_anonymous(self):
        role = self.open_role("Videographer")
        now = timezone.now()
        live = Invitation.objects.create(open_role=role, freelancer=self.profile, expires_at=now + timedelta(days=2))
        Invitation.objects.create(open_role=role, freelancer=self.profile, expires_at=now - timedelta(days=1))
        Invitation.objects.create(open_role=role, freelancer=self.profile, expires_at=now + timedelta(days=2), status="declined")
        data = self.api.get(URL).data
        self.assertEqual([i["id"] for i in data["invitations"]], [live.id])
        self.assertNotIn("Secret Client", str(data["invitations"]))

    def test_assignments_earnings_ratings_and_availability(self):
        role = ProjectRole.objects.create(project=self.big, role_type="Videographer", rate=40000)
        start = timezone.now() + timedelta(days=1)
        a = Assignment.objects.create(project_role=role, user=self.user, from_time=start, to_time=start + timedelta(hours=8))
        paid = FreelancerInvoice.objects.create(assignment=a, amount=40000, status="approved")
        Payout.objects.create(freelancer_invoice=paid, amount=40000, paid_on=self.today)
        FreelancerInvoice.objects.create(assignment=a, amount=15000, status="submitted")
        manager = make("dilani", "manager")
        rating = Rating.objects.create(assignment=a, rater=manager, rater_type="manager", overall=4.5)
        RatingScore.objects.create(rating=rating, criterion="punctuality", stars=4)
        Availability.objects.create(user=self.user, day=self.today, is_free=False)

        other = make("amali", "freelancer")  # someone else's data must not leak in
        Assignment.objects.create(project_role=role, user=other, from_time=start, to_time=start + timedelta(hours=8))

        data = self.api.get(URL).data
        self.assertEqual(len(data["assignments"]), 1)
        self.assertEqual(data["assignments"][0]["project_title"], "Secret Client Launch")  # visible once assigned
        self.assertEqual(data["assignments"][0]["display_status"], "awaiting_call_sheet")
        self.assertEqual(data["earnings"]["this_month"], 40000.0)
        self.assertEqual(data["earnings"]["pending_payout"], 15000.0)
        self.assertEqual(len(data["earnings"]["monthly"]), 6)
        self.assertEqual(data["profile"]["rating"], 4.5)
        self.assertEqual(data["rating_breakdown"][0]["score"], 4.0)
        days = data["availability"]
        self.assertEqual(len(days), 7)
        self.assertEqual(days[0]["status"], "unavailable")
        booked = timezone.localtime(start).date().isoformat()
        self.assertEqual(next(d for d in days if d["date"] == booked)["status"], "booked")
