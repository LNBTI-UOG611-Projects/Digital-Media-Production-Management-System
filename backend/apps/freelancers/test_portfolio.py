from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Certification, User
from apps.clients.models import Client
from apps.projects.models import Project, ProjectRole
from apps.reports.models import AuditLog

from .models import ApplicationPortfolio, FreelancerProfile, JobApplication, OpenRole, PortfolioItem, PortfolioReview

URL = "/api/freelancer/portfolio/"


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="x", role=role, **kw)


class PortfolioTests(TestCase):
    def setUp(self):
        self.user = make("ruwan", "freelancer", first_name="Ruwan", last_name="Bandara", phone="0771234567")
        self.profile = FreelancerProfile.objects.create(user=self.user, tier="approved", day_rate=45000, location="Kandy")
        self.api = APIClient()
        self.api.force_authenticate(self.user)

    def add(self, **body):
        return self.api.post(URL, {"link": "https://vimeo.com/123", "role_on_item": "Videographer",
                                   "tags": ["Wedding", " cinematic ", "wedding"], **body}, format="json")

    def test_add_list_and_validation(self):
        r = self.add()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data["tags"], r.data["verification"], r.data["score"], r.data["cited_count"]),
                         (["wedding", "cinematic"], "unverified", None, 0))
        self.assertIn("already in your portfolio", self.add(link="https://VIMEO.com/123").data["link"][0])
        self.assertIn("https://", self.add(link="vimeo.com/9").data["link"][0])
        self.assertIn("tags", self.add(link="https://x.com/1", tags=[f"t{i}" for i in range(11)]).data)
        data = self.api.get(URL).data
        self.assertEqual((len(data["items"]), data["can_edit"]), (1, True))
        self.assertTrue(AuditLog.objects.filter(action__startswith="added portfolio item").exists())

    def test_new_link_resets_verification_and_score_shows(self):
        item = PortfolioItem.objects.create(freelancer=self.profile, link="https://vimeo.com/1", verification="verified")
        PortfolioReview.objects.create(item=item, reviewer=make("dilani", "manager"), score=4.5)
        r = self.api.patch(f"{URL}{item.id}/", {"role_on_item": "Director", "tags": ["corporate"]}, format="json")
        self.assertEqual((r.data["verification"], r.data["score"], r.data["tags"]), ("verified", 4.5, ["corporate"]))
        r = self.api.patch(f"{URL}{item.id}/", {"verification": "verified", "link": "https://vimeo.com/2"}, format="json")
        self.assertEqual(r.data["verification"], "unverified")  # a freelancer cannot verify their own work

    def test_cited_items_cannot_be_deleted(self):
        item = PortfolioItem.objects.create(freelancer=self.profile, link="https://vimeo.com/1")
        spare = PortfolioItem.objects.create(freelancer=self.profile, link="https://vimeo.com/2")
        project = Project.objects.create(client=Client.objects.create(), title="P", is_large=True)
        o = OpenRole.objects.create(project_role=ProjectRole.objects.create(project=project, role_type="Videographer"))
        ApplicationPortfolio.objects.create(application=JobApplication.objects.create(open_role=o, freelancer=self.profile), item=item)
        r = self.api.delete(f"{URL}{item.id}/")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(self.api.get(URL).data["items"][-1]["cited_count"], 1)
        self.assertEqual(self.api.delete(f"{URL}{spare.id}/").status_code, 204)

    def test_only_own_items_and_blacklisted_read_only(self):
        other = FreelancerProfile.objects.create(user=make("amali", "freelancer"), tier="approved")
        theirs = PortfolioItem.objects.create(freelancer=other, link="https://vimeo.com/9")
        self.assertEqual(self.api.patch(f"{URL}{theirs.id}/", {"tags": ["x"]}, format="json").status_code, 404)
        self.assertEqual(self.api.delete(f"{URL}{theirs.id}/").status_code, 404)
        self.profile.tier = "blacklisted"
        self.profile.save()
        self.assertEqual(self.add().status_code, 403)
        self.assertFalse(self.api.get(URL).data["can_edit"])

    def test_applicants_can_build_a_portfolio(self):
        self.profile.tier = "applicant"
        self.profile.save()
        self.assertEqual(self.add().status_code, 201)

    def test_profile(self):
        today = timezone.localdate()
        Certification.objects.create(user=self.user, name="Drone licence", expiry_date=today + timedelta(days=10))
        Certification.objects.create(user=self.user, name="First aid", expiry_date=today - timedelta(days=1))
        PortfolioItem.objects.create(freelancer=self.profile, link="https://a.com", verification="verified")
        PortfolioItem.objects.create(freelancer=self.profile, link="https://b.com")
        d = self.api.get("/api/freelancer/profile/").data
        self.assertEqual((d["name"], d["email"], d["phone"], d["location"], d["day_rate"]),
                         ("Ruwan Bandara", "ruwan@lova.lk", "0771234567", "Kandy", 45000.0))
        self.assertEqual({c["name"]: c["status"] for c in d["licences"]}, {"Drone licence": "expiring", "First aid": "expired"})
        self.assertEqual(d["portfolio"], {"total": 2, "verified": 1, "unverified": 1, "doubtful": 0})
        self.assertEqual(d["jobs_completed"], 0)

    def test_only_freelancers(self):
        api = APIClient()
        api.force_authenticate(make("nimal", "owner"))
        self.assertEqual(api.get(URL).status_code, 403)
        self.assertEqual(api.get("/api/freelancer/profile/").status_code, 403)


class ProfileEditTests(TestCase):
    URL = "/api/freelancer/profile/"

    def setUp(self):
        from apps.accounts.models import User
        self.user = User.objects.create_user(username="ruwan", email="ruwan@lova.lk", password="x", role="freelancer",
                                             first_name="Ruwan", last_name="Bandara")
        self.profile = FreelancerProfile.objects.create(user=self.user, tier="approved", day_rate=40000, location="Colombo")
        User.objects.create_user(username="amali", email="amali@lova.lk", password="x", role="freelancer")
        self.api = APIClient()
        self.api.force_authenticate(self.user)

    def test_edit_details(self):
        r = self.api.patch(self.URL, {"first_name": " Ruwan ", "last_name": "Perera", "email": "Ruwan.P@Lova.lk",
                                      "phone": "+94 77 123 4567", "location": "Kandy"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data["name"], r.data["email"], r.data["phone"], r.data["location"]),
                         ("Ruwan Perera", "ruwan.p@lova.lk", "+94 77 123 4567", "Kandy"))
        self.assertTrue(r.data["can_edit"])

    def test_studio_fields_are_ignored_and_rules(self):
        r = self.api.patch(self.URL, {"day_rate": 99999, "tier": "preferred", "location": "Galle"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.profile.refresh_from_db()
        self.assertEqual((float(self.profile.day_rate), self.profile.tier, self.profile.location), (40000, "approved", "Galle"))
        self.assertIn("email", self.api.patch(self.URL, {"email": "AMALI@lova.lk"}, format="json").data)
        self.assertIn("phone", self.api.patch(self.URL, {"phone": "call me"}, format="json").data)
        self.assertIn("first_name", self.api.patch(self.URL, {"first_name": "  "}, format="json").data)
        self.profile.tier = "blacklisted"
        self.profile.save()
        self.assertEqual(self.api.patch(self.URL, {"location": "Jaffna"}, format="json").status_code, 403)
