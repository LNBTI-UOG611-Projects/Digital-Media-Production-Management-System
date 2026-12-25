from datetime import timedelta

from apps.assignments.models import Assignment
from apps.freelancers.models import ApplicationPortfolio, FreelancerProfile, Invitation, JobApplication, OpenRole, PortfolioItem
from apps.notifications.models import Notification

from .testbase import ManagerCase, at, DAY


class JobBoardTests(ManagerCase):
    def setUp(self):
        super().setUp()
        self.vid = self.role(self.large, "Videographer")
        self.ruwan, self.amali = self.freelancer("ruwan"), self.freelancer("amali")

    def post_role(self, role, **extra):
        return self.post("open-roles/", {"project_role": role.id, **extra})

    def board(self):
        o = OpenRole.objects.create(project_role=self.vid, rate_min=80000, rate_max=100000)
        apps = []
        for u, score, rate in ((self.ruwan, 88, 90000), (self.amali, 70, 85000)):
            apps.append(JobApplication.objects.create(open_role=o, freelancer=u.freelancer_profile, match_score=score, proposed_rate=rate))
        return o, apps

    def test_posting_rules(self):
        self.assertEqual(self.post_role(self.vid, rate_min=80000, rate_max=100000).status_code, 201)
        self.assertEqual(self.post_role(self.vid).status_code, 400)  # already posted
        self.assertEqual(self.post_role(self.role(self.small, "Videographer")).status_code, 400)  # small project
        self.assertEqual(self.post_role(self.role(self.large, "Editor")).status_code, 400)  # not photo or video
        self.assertEqual(self.post_role(self.role(self.large, "Photographer"), rate_min=9, rate_max=1).status_code, 400)

    def test_post_new_role_on_a_project(self):
        from apps.projects.models import ProjectRole
        self.assertIn(self.large.id, [p["id"] for p in self.get("open-roles/").data["postable_projects"]])
        self.assertNotIn(self.small.id, [p["id"] for p in self.get("open-roles/").data["postable_projects"]])
        before = ProjectRole.objects.count()
        r = self.post("open-roles/", {"project": self.large.id, "role_type": "Drone operator", "count": 2, "rate_min": 30000, "rate_max": 50000})
        self.assertEqual(r.status_code, 201)
        o = OpenRole.objects.get(id=r.data["id"])
        self.assertEqual((o.project_role.project_id, o.project_role.role_type, o.project_role.count), (self.large.id, "Drone operator", 2))
        # a role that cannot be posted is not left behind on the project
        self.assertEqual(self.post("open-roles/", {"project": self.large.id, "role_type": "Editor"}).status_code, 400)
        self.assertEqual(self.post("open-roles/", {"project": self.small.id, "role_type": "Photographer"}).status_code, 400)
        self.assertEqual(self.post("open-roles/", {"project": self.large.id}).status_code, 400)
        self.assertEqual(ProjectRole.objects.count(), before + 1)

    def test_list_offers_only_valid_roles(self):
        self.role(self.small, "Videographer")
        self.role(self.large, "Editor")
        d = self.get("open-roles/").data
        self.assertEqual([r["label"] for r in d["postable_roles"]], ["Large: Videographer"])

    def test_detail_ranks_applicants_and_flags_clashes(self):
        o, apps = self.board()
        Assignment.objects.create(project_role=self.role(self.small, "Photographer"), user=self.amali, from_time=at(DAY), to_time=at(DAY, 17))
        item = PortfolioItem.objects.create(freelancer=self.ruwan.freelancer_profile, link="https://x/1", role_on_item="DOP", verification="verified")
        ApplicationPortfolio.objects.create(application=apps[0], item=item)
        d = self.get(f"open-roles/{o.id}/").data
        self.assertEqual([a["name"] for a in d["applicants"]], ["Ruwan", "Amali"])
        self.assertTrue(d["applicants"][0]["available"])
        self.assertFalse(d["applicants"][1]["available"])
        self.assertEqual(d["applicants"][0]["cited"][0]["verification"], "verified")
        self.assertEqual(d["applications"], 2)

    def decide(self, app, action, **extra):
        return self.post(f"applications/{app.id}/decision/", {"action": action, **extra})

    def test_shortlist_reject_offer(self):
        o, (a1, a2) = self.board()
        self.assertEqual(self.decide(a1, "shortlist").data["status"], "shortlisted")
        self.assertEqual(self.decide(a2, "reject").status_code, 400)  # a reason is required
        self.assertEqual(self.decide(a2, "reject", reason="Not enough corporate work").data["status"], "rejected")
        self.assertTrue(Notification.objects.filter(user=self.amali, message__contains="Not enough corporate work").exists())
        self.assertEqual(self.decide(a1, "offer").data["status"], "offered")
        self.assertEqual(self.decide(a2, "offer").status_code, 400)  # already rejected
        self.assertEqual(self.decide(a1, "teleport").status_code, 400)

    def test_confirm_creates_the_assignment_and_closes_the_role(self):
        o, (a1, a2) = self.board()
        r = self.decide(a1, "confirm")
        self.assertEqual(r.data["status"], "accepted")
        asg = Assignment.objects.get(user=self.ruwan)
        self.assertEqual((asg.application_id, asg.status, asg.project_role_id), (a1.id, "confirmed", self.vid.id))
        o.refresh_from_db(); a2.refresh_from_db()
        self.assertEqual((o.status, a2.status), ("filled", "rejected"))
        self.assertTrue(Notification.objects.filter(user=self.amali, message__contains="filled").exists())
        self.assertEqual(self.decide(a2, "shortlist").status_code, 400)  # role is filled
        applicants = {x["name"]: x for x in self.get(f"open-roles/{o.id}/").data["applicants"]}
        self.assertTrue(applicants["Ruwan"]["available"])  # their own new assignment is not a clash

    def test_confirm_respects_the_rules(self):
        o, (a1, a2) = self.board()
        Assignment.objects.create(project_role=self.role(self.small, "Photographer"), user=self.ruwan, from_time=at(DAY), to_time=at(DAY, 17))
        self.assertEqual(self.decide(a1, "confirm").status_code, 400)  # double booked
        self.assertEqual(OpenRole.objects.get(pk=o.pk).status, "open")

    def test_invitations(self):
        o, _ = self.board()
        newbie, vetted = self.freelancer("newbie", tier="applicant"), self.freelancer("vetted", tier="preferred")
        listed = [c["name"] for c in self.get(f"open-roles/{o.id}/").data["can_invite"]]
        self.assertEqual(listed, ["Vetted"])  # applicants and people who already applied are not offered
        r = self.post(f"open-roles/{o.id}/invite/", {"freelancers": [vetted.freelancer_profile.id, newbie.freelancer_profile.id]})
        self.assertEqual(r.data["invited"], 1)
        inv = Invitation.objects.get()
        self.assertTrue(timedelta(hours=23) < inv.expires_at - inv.created_at < timedelta(hours=25))
        self.assertEqual(self.post(f"open-roles/{o.id}/invite/", {"freelancers": [vetted.freelancer_profile.id]}).data["invited"], 0)
        self.assertEqual(self.post(f"open-roles/{o.id}/invite/", {}).status_code, 400)

    def test_close_and_reopen(self):
        o, _ = self.board()
        self.assertEqual(self.api.patch(f"/api/manager/open-roles/{o.id}/", {"status": "closed"}, format="json").data["status"], "closed")
        self.assertEqual(self.api.patch(f"/api/manager/open-roles/{o.id}/", {"status": "open"}, format="json").data["status"], "open")
        self.assertEqual(self.api.patch(f"/api/manager/open-roles/{o.id}/", {"status": "filled"}, format="json").status_code, 400)
