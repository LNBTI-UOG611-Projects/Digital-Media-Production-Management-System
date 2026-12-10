"""Employees and freelancers: profile edits, skills, licences (with expiry warnings), deactivation, leave the manager records,
portfolio items. Permission failures and the owner-only blacklist rule included."""
from datetime import timedelta

from django.utils import timezone

from apps.accounts.models import Certification, UserSkill
from apps.employees.models import EmployeeProfile, LeaveRequest
from apps.freelancers.models import ApplicationPortfolio, FreelancerProfile, Invitation, JobApplication, OpenRole, PortfolioItem
from apps.notifications.models import Notification

from .base import EditCase
from .testbase import at


class PeopleBase(EditCase):
    def setUp(self):
        super().setUp()
        self.today = timezone.localdate()
        self.soon = self.today + timedelta(days=5)
        self.emp = self.employee("anna")
        self.fl = self.freelancer("felix")
        self.fp = FreelancerProfile.objects.get(user=self.fl)

    def job(self, user, project=None, kind="Photographer", day=None):
        return self.book(self.role(project or self.small, kind), user, day=day or self.soon)

    def d(self, days):
        return (self.today + timedelta(days=days)).isoformat()


class EmployeeEditTests(PeopleBase):
    def test_edit_rate_notes_and_skills(self):
        r = self.patch(f"employees/{self.emp.id}/", {"day_rate": "30000", "notes": "Prefers studio work",
                                                    "skills": [{"name": "Photography", "level": 5, "verified": True}, {"name": "Lighting", "level": 3}]})
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data["day_rate"], r.data["notes"]), (30000, "Prefers studio work"))
        self.assertEqual(sorted(s["name"] for s in r.data["skills"]), ["Lighting", "Photography"])
        self.patch(f"employees/{self.emp.id}/", {"skills": [{"name": "photography", "level": 4}]})  # same skill, any case
        self.assertEqual(list(UserSkill.objects.filter(user=self.emp).values_list("skill__name", "level")), [("Photography", 4)])

    def test_skill_validation(self):
        url = f"employees/{self.emp.id}/"
        self.assertEqual(self.patch(url, {"skills": [{"name": "Photo", "level": 9}]}).status_code, 400)
        self.assertEqual(self.patch(url, {"skills": [{"name": ""}]}).status_code, 400)
        self.assertEqual(self.patch(url, {"skills": [{"name": "A"}, {"name": "a"}]}).status_code, 400)
        self.assertEqual(self.patch(url, {"skills": "Photo"}).status_code, 400)
        self.assertEqual(self.patch(url, {"day_rate": "-1"}).status_code, 400)

    def test_manager_cannot_create_employees(self):
        self.assertEqual(self.post("employees/", {"username": "new", "job_title": "Editor"}).status_code, 405)

    def test_employee_and_client_get_403(self):
        self.assertEqual(self.patch(f"employees/{self.emp.id}/", {"notes": "x"}, user=self.employee("bob")).status_code, 403)
        self.assertEqual(self.post(f"employees/{self.emp.id}/deactivate/", {"reason": "Left"}).status_code, 403)

    def test_owner_can_edit_too(self):
        self.assertEqual(self.patch(f"employees/{self.emp.id}/", {"notes": "x"}, user=self.owner).status_code, 200)


class LicenceTests(PeopleBase):
    def add(self, expiry_days=200, name="Drone Licence", user=None):
        return self.post("licences/", {"user": (user or self.emp).id, "name": name, "expiry_date": self.d(expiry_days)})

    def test_add_renew_remove(self):
        r = self.add(30)
        self.assertEqual((r.status_code, r.data["state"]), (201, "expiring"))
        self.assertEqual(self.add().status_code, 400)  # same licence twice
        r = self.patch(f"licences/{r.data['id']}/", {"expiry_date": self.d(400)})
        self.assertEqual(r.data["state"], "valid")
        self.assertEqual(self.delete(f"licences/{r.data['id']}/").status_code, 204)
        self.assertFalse(Certification.objects.exists())

    def test_cannot_add_or_renew_to_a_past_date(self):
        self.assertIn("expiry_date", self.add(-1).data)
        cid = self.add(100).data["id"]
        self.assertIn("expiry_date", self.patch(f"licences/{cid}/", {"expiry_date": self.d(-3)}).data)

    def test_expiry_warnings(self):
        self.add(20, "Drone Licence")
        Certification.objects.create(user=self.emp, name="First Aid", expiry_date=self.today - timedelta(days=2))
        d = self.get(f"employees/{self.emp.id}/").data
        self.assertEqual({c["name"]: c["state"] for c in d["certifications"]}, {"Drone Licence": "expiring", "First Aid": "expired"})
        self.assertEqual(len(d["warnings"]), 2)
        row = self.get("employees/").data["results"][0]
        self.assertTrue(any(c["expiring"] for c in row["certifications"]))

    def test_booked_drone_work_needs_the_licence(self):
        cid = self.add(200).data["id"]
        self.job(self.emp, kind="Drone Operator", day=self.today + timedelta(days=30))
        self.assertEqual(self.delete(f"licences/{cid}/").data["detail"][:4], "Anna")
        self.assertIn("expiry_date", self.patch(f"licences/{cid}/", {"expiry_date": self.d(10)}).data)  # would lapse before the job
        self.assertEqual(self.patch(f"licences/{cid}/", {"expiry_date": self.d(40)}).status_code, 200)

    def test_warning_for_drone_job_without_a_licence(self):
        self.job(self.emp, kind="Drone Operator")
        self.assertIn("No valid drone licence", self.get(f"employees/{self.emp.id}/").data["warnings"][0])

    def test_freelancers_can_hold_licences_but_clients_cannot(self):
        self.assertEqual(self.add(user=self.fl).status_code, 201)
        self.assertEqual(len(self.get(f"freelancers/{self.fp.id}/").data["certifications"]), 1)
        self.assertEqual(self.add(user=self.owner).status_code, 400)

    def test_employee_gets_403(self):
        self.assertEqual(self.add(user=self.emp, name="X").status_code, 201)
        self.api.force_authenticate(self.emp)
        self.assertEqual(self.add(name="Y").status_code, 403)


class DeactivateTests(PeopleBase):
    def test_deactivate_needs_a_reason_and_blocks_login_and_booking(self):
        url = f"employees/{self.emp.id}/deactivate/"
        self.assertIn("reason", self.post(url, {}).data)
        self.assertEqual(self.post(url, {"reason": "Resigned"}).data["status"], "inactive")
        self.emp.refresh_from_db()
        self.assertEqual(self.emp.status, "inactive")
        self.assertEqual(self.post(url, {"reason": "Again"}).status_code, 400)
        self.assertEqual(self.api.post("/api/auth/login/", {"username": "anna", "password": "Lova@1234"}).status_code // 100, 4)
        self.assertEqual(self.post(f"employees/{self.emp.id}/reactivate/").data["status"], "active")

    def test_refused_with_upcoming_jobs(self):
        self.job(self.emp)
        r = self.post(f"employees/{self.emp.id}/deactivate/", {"reason": "Resigned"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("Small", r.data["detail"])

    def test_past_jobs_do_not_block(self):
        self.book(self.role(self.small, "Photographer"), self.emp, day=self.today - timedelta(days=10))
        self.assertEqual(self.post(f"employees/{self.emp.id}/deactivate/", {"reason": "Resigned"}).status_code, 200)

    def test_freelancer_deactivation_expires_invitations(self):
        o = OpenRole.objects.create(project_role=self.role(self.large, "Photographer"), status="open")
        inv = Invitation.objects.create(open_role=o, freelancer=self.fp, expires_at=timezone.now() + timedelta(hours=5))
        self.assertEqual(self.post(f"freelancers/{self.fp.id}/deactivate/", {"reason": "Moved abroad"}).status_code, 200)
        inv.refresh_from_db()
        self.assertEqual(inv.status, "expired")

    def test_blacklisted_freelancer_is_reinstated_by_the_owner_only(self):
        self.post(f"freelancers/{self.fp.id}/tier/", {"tier": "blacklisted", "reason": "No-show twice"})
        r = self.post(f"freelancers/{self.fp.id}/reactivate/")
        self.assertEqual(r.status_code, 400)
        self.assertIn("only the owner", r.data["detail"])
        self.assertEqual(self.post(f"freelancers/{self.fp.id}/tier/", {"tier": "approved"}).status_code, 403)
        self.assertEqual(self.post(f"freelancers/{self.fp.id}/tier/", {"tier": "approved"}, user=self.owner).status_code, 200)


class LeaveTests(PeopleBase):
    def record(self, start=3, end=4, **extra):
        return self.post("leave/", {"employee": self.emp.id, "from_date": self.d(start), "to_date": self.d(end), "reason": "Family", **extra})

    def test_record_leave_is_approved_and_the_employee_is_told(self):
        r = self.record()
        self.assertEqual((r.status_code, r.data["status"], r.data["conflicts"]), (201, "approved", []))
        self.assertEqual(LeaveRequest.objects.get().reason, "Family")
        self.assertTrue(Notification.objects.filter(user=self.emp, message__contains="recorded").exists())

    def test_clashing_jobs_are_a_warning_not_a_block(self):
        self.job(self.emp)
        r = self.get(f"leave/clashes/?employee={self.emp.id}&from_date={self.d(5)}&to_date={self.d(5)}")
        self.assertEqual(r.data["conflicts"][0]["project"], "Small")
        r = self.record(5, 6)
        self.assertEqual((r.status_code, len(r.data["conflicts"])), (201, 1))
        self.assertEqual(self.get("leave/?status=approved").data["results"][0]["conflicts"][0]["role"], "Photographer")

    def test_validation(self):
        self.assertIn("to_date", self.record(5, 3).data)
        self.assertEqual(self.post("leave/", {"employee": self.fl.id, "from_date": self.d(1), "to_date": self.d(2)}).status_code, 400)  # not an employee
        self.record(3, 6)
        self.assertIn("from_date", self.record(5, 8).data)  # overlaps leave already recorded

    def test_edit_and_cancel_approved_leave(self):
        lid = self.record().data["id"]
        self.job(self.emp)
        r = self.patch(f"leave/{lid}/", {"to_date": self.d(5)})
        self.assertEqual((r.status_code, len(r.data["conflicts"])), (200, 1))
        self.assertIn("reason", self.post(f"leave/{lid}/cancel/", {}).data)
        self.assertEqual(self.post(f"leave/{lid}/cancel/", {"reason": "Plans changed"}).data["status"], "cancelled")
        self.assertEqual(self.patch(f"leave/{lid}/", {"to_date": self.d(6)}).status_code, 400)  # cancelled
        self.assertEqual(self.record().status_code, 201)  # cancelled leave does not block new leave

    def test_pending_and_past_leave_cannot_be_edited_here(self):
        p = EmployeeProfile.objects.get(user=self.emp)
        pending = LeaveRequest.objects.create(employee=p, from_date=self.soon, to_date=self.soon, status="pending")
        past = LeaveRequest.objects.create(employee=p, from_date=self.today - timedelta(days=9), to_date=self.today - timedelta(days=8), status="approved")
        self.assertEqual(self.patch(f"leave/{pending.id}/", {"to_date": self.d(6)}).status_code, 400)
        self.assertEqual(self.post(f"leave/{past.id}/cancel/", {"reason": "oops"}).status_code, 400)

    def test_employee_cannot_record_leave_here(self):
        self.api.force_authenticate(self.emp)
        self.assertEqual(self.record().status_code, 403)


class FreelancerEditTests(PeopleBase):
    def test_edit_rate_notes_skills(self):
        r = self.patch(f"freelancers/{self.fp.id}/", {"day_rate": "45000", "notes": "Great with weddings", "skills": [{"name": "Videography", "level": 4}]})
        self.assertEqual((r.data["day_rate"], r.data["notes"], r.data["skills"][0]["name"]), (45000, "Great with weddings", "Videography"))
        self.assertEqual(self.patch(f"freelancers/{self.fp.id}/", {"skills": [{"name": "x", "level": 0}]}).status_code, 400)

    def test_portfolio_add_edit_remove(self):
        r = self.post("portfolio-items/", {"freelancer": self.fp.id, "link": "https://vimeo.com/1", "role_on_item": "DOP", "tags": "wedding"})
        self.assertEqual(r.status_code, 201)
        item = PortfolioItem.objects.get(pk=r.data["id"])
        item.verification = "verified"; item.save()
        self.assertEqual(self.patch(f"portfolio-items/{item.id}/", {"tags": "wedding, drone"}).data["verification"], "verified")
        self.assertEqual(self.patch(f"portfolio-items/{item.id}/", {"link": "https://vimeo.com/2"}).data["verification"], "unverified")  # new link: recheck
        self.assertEqual(self.delete(f"portfolio-items/{item.id}/").status_code, 204)

    def test_portfolio_validation_and_cited_items_are_kept(self):
        self.assertIn("link", self.post("portfolio-items/", {"freelancer": self.fp.id, "link": "vimeo.com/1"}).data)
        item = PortfolioItem.objects.create(freelancer=self.fp, link="https://x.com/a")
        o = OpenRole.objects.create(project_role=self.role(self.large, "Photographer"), status="open")
        ApplicationPortfolio.objects.create(application=JobApplication.objects.create(open_role=o, freelancer=self.fp), item=item)
        self.assertEqual(self.delete(f"portfolio-items/{item.id}/").status_code, 400)
        self.assertTrue(self.get(f"freelancers/{self.fp.id}/").data["portfolio"][0]["cited"])

    def test_freelancer_gets_403(self):
        self.api.force_authenticate(self.fl)
        self.assertEqual(self.patch(f"freelancers/{self.fp.id}/", {"day_rate": "99999"}).status_code, 403)
        self.assertEqual(self.post("portfolio-items/", {"freelancer": self.fp.id, "link": "https://a.b"}).status_code, 403)
