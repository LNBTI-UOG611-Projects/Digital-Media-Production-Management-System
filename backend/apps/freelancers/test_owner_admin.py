from datetime import timedelta

from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.clients.models import Client
from apps.notifications.models import Notification
from apps.projects.models import Project, ProjectRole
from apps.reports.models import AuditLog

from .models import FreelancerProfile, Invitation, JobApplication, OpenRole, TierChange

URL = "/api/owner/freelancers/"


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="x", role=role, **kw)


def as_user(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


class FreelancerAdminTests(TestCase):
    def setUp(self):
        self.owner = make("nimal", "owner", first_name="Nimal")
        self.manager = make("dilani", "manager")
        self.api = as_user(self.owner)
        self.user = make("ruwan", "freelancer", first_name="Ruwan", last_name="Silva")
        self.profile = FreelancerProfile.objects.create(user=self.user, tier="approved", location="Kandy")
        client = Client.objects.create(client_type="company", company_name="Acme")
        self.project = Project.objects.create(client=client, title="Acme Launch", is_large=True,
                                              start_date=timezone.localdate() + timedelta(days=5))
        self.role = ProjectRole.objects.create(project=self.project, role_type="Videographer", rate=40000)

    def post(self, action, body=None, pk=None):
        return self.api.post(f"{URL}{pk or self.profile.pk}/{action}/", body or {}, format="json")

    def book(self, days=3):
        start = timezone.now() + timedelta(days=days)
        return Assignment.objects.create(project_role=self.role, user=self.user, from_time=start,
                                         to_time=start + timedelta(hours=8))

    def test_only_the_owner(self):
        for role in ("manager", "employee", "freelancer", "client"):
            self.assertEqual(as_user(make(f"x_{role}", role)).get(URL).status_code, 403, role)
        self.assertEqual(APIClient().get(URL).status_code, 401)

    def test_list_filters_and_search(self):
        other = FreelancerProfile.objects.create(user=make("amali", "freelancer"), tier="blacklisted")
        r = self.api.get(URL)
        self.assertEqual(r.status_code, 200)
        self.assertEqual({f["id"] for f in r.data}, {self.profile.pk, other.pk})
        self.assertEqual([f["id"] for f in self.api.get(URL, {"tier": "blacklisted"}).data], [other.pk])
        self.assertEqual([f["id"] for f in self.api.get(URL, {"search": "kandy"}).data], [self.profile.pk])
        self.assertEqual(self.api.get(f"{URL}9999/").status_code, 404)

    def test_blacklist_closes_open_work_and_reinstate_restores_tier(self):
        open_role = OpenRole.objects.create(project_role=self.role)
        app = JobApplication.objects.create(open_role=open_role, freelancer=self.profile, status="shortlisted")
        done = JobApplication.objects.create(open_role=OpenRole.objects.create(
            project_role=ProjectRole.objects.create(project=self.project, role_type="Photographer")),
            freelancer=self.profile, status="withdrawn")
        inv = Invitation.objects.create(open_role=open_role, freelancer=self.profile,
                                        expires_at=timezone.now() + timedelta(days=2))

        self.assertEqual(self.post("blacklist", {"reason": "x"}).status_code, 400)  # reason too short
        r = self.post("blacklist", {"reason": "No-show at the Acme shoot twice."})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["tier"], "blacklisted")
        self.assertEqual(r.data["block"]["reason"], "No-show at the Acme shoot twice.")
        self.assertEqual(r.data["block"]["return_tier"], "approved")
        app.refresh_from_db(); done.refresh_from_db(); inv.refresh_from_db()
        self.assertEqual((app.status, done.status, inv.status), ("rejected", "withdrawn", "cancelled"))
        self.assertTrue(Notification.objects.filter(user=self.user, message__contains="no longer take jobs").exists())
        self.assertTrue(Notification.objects.filter(user=self.manager, message__contains="blacklisted").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="blacklisted freelancer 'Ruwan Silva'").exists())
        self.user.refresh_from_db()
        self.assertEqual(self.user.status, "active")  # can still sign in and see read-only pages
        self.assertEqual(self.post("blacklist", {"reason": "Again please"}).status_code, 409)
        self.assertEqual(self.post("tier", {"tier": "preferred"}).status_code, 409)
        self.assertEqual(self.post("suspend", {"reason": "Something"}).status_code, 409)

        self.assertEqual(self.post("reinstate", {"reason": "no"}).status_code, 400)
        r = self.post("reinstate", {"reason": "Explained the no-shows; family emergency."})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data["tier"], r.data["block"]), ("approved", None))
        self.assertEqual([h["to_tier"] for h in r.data["history"]], ["approved", "blacklisted"])
        self.assertEqual(self.post("reinstate", {"reason": "Once more"}).status_code, 409)

    def test_reinstate_to_a_chosen_tier(self):
        self.post("suspend", {"reason": "Late with deliverables."})
        r = self.post("reinstate", {"reason": "Back on probation", "tier": "probation"})
        self.assertEqual(r.data["tier"], "probation")
        self.assertEqual(self.post("reinstate", {"reason": "Nope", "tier": "blacklisted"}).status_code, 400)

    def test_cannot_block_someone_booked_for_upcoming_work(self):
        self.book()
        r = self.post("blacklist", {"reason": "Rude to the client."})
        self.assertEqual(r.status_code, 409)
        self.assertIn("Acme Launch", r.data["detail"])
        self.assertEqual(self.post("suspend", {"reason": "Rude to the client."}).status_code, 409)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.tier, "approved")
        self.assertFalse(TierChange.objects.exists())

    def test_tier_changes_and_approval(self):
        self.profile.tier = "applicant"
        self.profile.save()
        r = self.post("tier", {"tier": "probation"})
        self.assertEqual((r.status_code, r.data["tier"]), (200, "probation"))
        self.assertTrue(Notification.objects.filter(user=self.user, message__contains="approved").exists())
        self.assertEqual(self.post("tier", {"tier": "probation"}).status_code, 409)
        self.assertEqual(self.post("tier", {"tier": "blacklisted"}).status_code, 400)  # only via /blacklist/
        self.assertEqual(self.post("tier", {"tier": "preferred", "reason": "Great work"}).data["history"][0]["reason"], "Great work")

    def test_blacklisted_freelancer_cannot_be_booked(self):
        self.post("blacklist", {"reason": "Breached the NDA."})
        self.user.refresh_from_db()
        start = timezone.now() + timedelta(days=3)
        a = Assignment(project_role=self.role, user=self.user, from_time=start, to_time=start + timedelta(hours=8))
        with self.assertRaisesMessage(ValidationError, "blacklisted and cannot be booked"):
            a.full_clean()
