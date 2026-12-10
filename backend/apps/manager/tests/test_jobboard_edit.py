"""Job board: editing a posting, closing and cancelling it (applicants told), withdrawing an offer, cancelling an invitation."""
from datetime import timedelta

from django.utils import timezone

from apps.freelancers.models import FreelancerProfile, Invitation, JobApplication, OpenRole
from apps.notifications.models import Notification

from .base import EditCase


class JobBoardEditTests(EditCase):
    def setUp(self):
        super().setUp()
        self.large.start_date = self.large.end_date = timezone.localdate() + timedelta(days=20)
        self.large.save()
        self.o = OpenRole.objects.create(project_role=self.role(self.large, "Photographer"), rate_min=20000, rate_max=40000, status="open")
        self.ann = FreelancerProfile.objects.get(user=self.freelancer("ann"))
        self.ben = FreelancerProfile.objects.get(user=self.freelancer("ben"))
        self.app = JobApplication.objects.create(open_role=self.o, freelancer=self.ann, status="submitted")

    def told(self, profile, text):
        return Notification.objects.filter(user=profile.user, message__contains=text).exists()

    def deadline(self, days):
        return (timezone.localtime() + timedelta(days=days)).strftime("%Y-%m-%dT%H:%M")

    def test_edit_rate_deadline_requirements(self):
        r = self.patch(f"open-roles/{self.o.id}/", {"rate_min": "25000", "rate_max": "45000", "deadline": self.deadline(5), "requirements": "Own camera"})
        self.assertEqual(r.status_code, 200)
        self.o.refresh_from_db()
        self.assertEqual((self.o.rate_max, self.o.requirements), (45000, "Own camera"))
        self.assertIsNotNone(self.o.deadline)
        self.assertTrue(self.told(self.ann, "updated"))
        d = self.get(f"open-roles/{self.o.id}/").data
        self.assertEqual(d["requirements"], "Own camera")

    def test_post_with_deadline_and_requirements(self):
        role = self.role(self.large, "Videographer")
        r = self.post("open-roles/", {"project_role": role.id, "rate_min": "30000", "rate_max": "50000", "deadline": self.deadline(3), "requirements": "Gimbal"})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(OpenRole.objects.get(pk=r.data["id"]).requirements, "Gimbal")
        other = self.role(self.large, "Photographer")
        self.assertIn("deadline", self.post("open-roles/", {"project_role": other.id, "deadline": self.deadline(-2)}).data)
        self.assertIn("rate_max", self.post("open-roles/", {"project_role": other.id, "rate_min": "5", "rate_max": "1"}).data)

    def test_edit_validation(self):
        url = f"open-roles/{self.o.id}/"
        self.assertIn("rate_max", self.patch(url, {"rate_max": "10000"}).data)  # below the minimum
        self.assertIn("deadline", self.patch(url, {"deadline": self.deadline(-1)}).data)
        self.assertIn("deadline", self.patch(url, {"deadline": self.deadline(30)}).data)  # after the work starts
        self.o.status = "filled"; self.o.save()
        self.assertEqual(self.patch(url, {"requirements": "x"}).status_code, 400)

    def test_close_tells_waiting_applicants_and_invitees(self):
        inv = Invitation.objects.create(open_role=self.o, freelancer=self.ben, expires_at=timezone.now() + timedelta(hours=10))
        self.assertEqual(self.patch(f"open-roles/{self.o.id}/", {"status": "closed"}).data["status"], "closed")
        self.app.refresh_from_db(); inv.refresh_from_db()
        self.assertEqual((self.app.status, inv.status), ("rejected", "expired"))
        self.assertTrue(self.told(self.ann, "closed") and self.told(self.ben, "closed"))
        self.assertEqual(self.patch(f"open-roles/{self.o.id}/", {"status": "open"}).data["status"], "open")  # can reopen

    def test_cancel_needs_a_reason_and_is_final(self):
        url = f"open-roles/{self.o.id}/cancel/"
        self.assertIn("reason", self.post(url, {}).data)
        self.assertEqual(self.post(url, {"reason": "Client cut the budget"}).data["status"], "cancelled")
        self.assertTrue(self.told(self.ann, "Client cut the budget"))
        self.assertEqual(self.patch(f"open-roles/{self.o.id}/", {"status": "open"}).status_code, 400)
        self.assertEqual(self.post(url, {"reason": "again"}).status_code, 400)
        self.assertEqual(self.post(f"applications/{self.app.id}/decision/", {"action": "shortlist"}).status_code, 400)

    def test_withdraw_offer(self):
        url = f"applications/{self.app.id}/withdraw-offer/"
        self.assertEqual(self.post(url, {"reason": "Not offered yet"}).status_code, 400)
        self.post(f"applications/{self.app.id}/decision/", {"action": "offer"})
        self.assertIn("reason", self.post(url, {}).data)
        self.assertEqual(self.post(url, {"reason": "Client changed the date"}).data["status"], "shortlisted")
        self.assertTrue(self.told(self.ann, "withdrawn"))
        self.assertEqual(self.post(f"applications/{self.app.id}/decision/", {"action": "offer"}).data["status"], "offered")  # can offer again

    def test_cancel_invitation(self):
        inv = Invitation.objects.create(open_role=self.o, freelancer=self.ben, expires_at=timezone.now() + timedelta(hours=10))
        self.assertEqual(self.post(f"invitations/{inv.id}/cancel/").data["status"], "cancelled")
        self.assertTrue(self.told(self.ben, "withdrawn"))
        self.assertEqual(self.post(f"invitations/{inv.id}/cancel/").status_code, 400)

    def test_freelancer_gets_403(self):
        self.api.force_authenticate(self.ann.user)
        self.assertEqual(self.patch(f"open-roles/{self.o.id}/", {"rate_max": "90000"}).status_code, 403)
        self.assertEqual(self.post(f"applications/{self.app.id}/withdraw-offer/", {"reason": "abc"}).status_code, 403)
