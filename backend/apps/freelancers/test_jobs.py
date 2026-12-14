from datetime import datetime, time, timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Skill, User, UserSkill
from apps.assignments.models import Assignment
from apps.clients.models import Client
from apps.notifications.models import Notification
from apps.projects.models import Project, ProjectRole

from .models import ApplicationPortfolio, FreelancerProfile, JobApplication, OpenRole, PortfolioItem

BOARD = "/api/freelancer/jobs/"


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="x", role=role, **kw)


class JobBoardTests(TestCase):
    def setUp(self):
        self.user = make("ruwan", "freelancer", first_name="Ruwan")
        self.profile = FreelancerProfile.objects.create(user=self.user, tier="approved", day_rate=45000)
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.today = timezone.localdate()
        self.client_co = Client.objects.create(client_type="company", company_name="Secret Client Ltd")
        self.project = Project.objects.create(client=self.client_co, title="Secret Client Launch", is_large=True,
                                              start_date=self.today + timedelta(days=10),
                                              end_date=self.today + timedelta(days=11))
        self.manager = make("dilani", "manager")

    def role(self, role_type="Videographer", project=None, **kw):
        pr = ProjectRole.objects.create(project=project or self.project, role_type=role_type, rate=40000)
        return OpenRole.objects.create(project_role=pr, rate_min=30000, rate_max=45000, **kw)

    def test_board_lists_eligible_roles_without_client_details(self):
        ok = self.role()
        self.role("Voice-over Artist")
        self.role("Photographer", status="filled")
        old = Project.objects.create(client=self.client_co, title="Old", is_large=True, start_date=self.today - timedelta(days=1))
        self.role("Photographer", project=old)
        r = self.api.get(BOARD)
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["can_apply"])
        self.assertEqual([j["open_role_id"] for j in r.data["jobs"]], [ok.id])
        job = r.data["jobs"][0]
        self.assertEqual((job["days"], job["rate_min"], job["rate_max"], job["application"], job["clash"]), (2, 30000.0, 45000.0, None, False))
        self.assertNotIn("Secret", str(r.data))

    def test_applicants_cannot_use_the_board(self):
        self.profile.tier = "applicant"
        self.profile.save()
        self.role()
        r = self.api.get(BOARD)
        self.assertEqual((r.data["can_apply"], r.data["jobs"]), (False, []))
        self.assertIn("being reviewed", r.data["message"])
        self.assertEqual(self.api.post(f"/api/freelancer/jobs/{OpenRole.objects.get().id}/apply/",
                                       {"proposed_rate": "40000"}, format="json").status_code, 403)

    def test_apply_with_portfolio_and_match_score(self):
        o = self.role()
        UserSkill.objects.create(user=self.user, skill=Skill.objects.create(name="Videography"), verified=True)
        item = PortfolioItem.objects.create(freelancer=self.profile, link="https://vimeo.com/x", verification="verified")
        other = PortfolioItem.objects.create(freelancer=FreelancerProfile.objects.create(user=make("amali", "freelancer")), link="x")

        r = self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "42000", "portfolio_items": [other.id]}, format="json")
        self.assertIn("portfolio_items", r.data)
        r = self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "0"}, format="json")
        self.assertIn("proposed_rate", r.data)

        r = self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "42000", "portfolio_items": [item.id]}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["application"]["status"], "submitted")
        a = JobApplication.objects.get()
        # skill 40 (verified match) + rating 15 (none yet) + rate 20 (within range) + tier 7 + cited 2
        self.assertEqual(float(a.match_score), 84.0)
        self.assertTrue(ApplicationPortfolio.objects.filter(application=a, item=item).exists())
        self.assertTrue(Notification.objects.filter(user=self.manager, message__contains="applied for Videographer").exists())

        self.assertEqual(self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "1"}, format="json").status_code, 409)
        self.assertEqual(self.api.get(BOARD).data["jobs"][0]["application"]["status"], "submitted")

    def test_clash_blocks_applying(self):
        o = self.role()
        booked = ProjectRole.objects.create(project=Project.objects.create(client=self.client_co, title="Other"), role_type="Camera")
        start = timezone.make_aware(datetime.combine(self.project.start_date, time(9)))
        Assignment.objects.create(project_role=booked, user=self.user, from_time=start, to_time=start + timedelta(hours=8))
        self.assertTrue(self.api.get(BOARD).data["jobs"][0]["clash"])
        r = self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "40000"}, format="json")
        self.assertEqual(r.status_code, 409)
        self.assertIn("already booked", r.data["detail"])

    def test_withdraw_and_apply_again(self):
        o = self.role()
        app_id = self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "40000"}, format="json").data["application"]["id"]
        r = self.api.post(f"/api/freelancer/applications/{app_id}/withdraw/")
        self.assertEqual(r.data["status"], "withdrawn")
        self.assertIsNone(self.api.get(BOARD).data["jobs"][0]["application"])
        self.assertEqual(self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "40000"}, format="json").status_code, 201)

        offered = JobApplication.objects.get(status="submitted")
        offered.status = "offered"
        offered.save()
        r = self.api.post(f"/api/freelancer/applications/{offered.id}/withdraw/")
        self.assertIn("Reply to the offer", r.data["detail"])
        # someone else's application is not found
        other = APIClient()
        other_user = make("chamara", "freelancer")
        FreelancerProfile.objects.create(user=other_user, tier="approved")
        other.force_authenticate(other_user)
        self.assertEqual(other.post(f"/api/freelancer/applications/{offered.id}/withdraw/").status_code, 404)

    def test_closed_role_keeps_my_waiting_application_visible(self):
        o = self.role()
        self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "40000"}, format="json")
        o.status = "closed"
        o.save()
        jobs = self.api.get(BOARD).data["jobs"]
        self.assertEqual(len(jobs), 1)
        self.assertTrue(jobs[0]["closed"])
        self.assertEqual(self.api.post(f"/api/freelancer/jobs/{o.id}/apply/", {"proposed_rate": "1"}, format="json").status_code, 409)

    def test_only_freelancers(self):
        api = APIClient()
        api.force_authenticate(self.manager)
        self.assertEqual(api.get(BOARD).status_code, 403)
