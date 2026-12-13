"""The service functions called directly (no HTTP): rules raise RuleViolation with a code, and audit/notify still happen."""
from datetime import timedelta

from apps.accounts.models import Certification
from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.employees.models import LeaveRequest
from apps.finance.models import Invoice
from apps.freelancers.models import JobApplication, OpenRole
from apps.notifications.models import Notification
from apps.ratings.models import Rating
from apps.reports.models import AuditLog
from apps.resources.models import Equipment

from ..exceptions import RuleViolation
from ..services import crew, jobboard, ops, people, projects, ratings, rules
from .base import EditCase
from .testbase import DAY, at


class RulesTests(EditCase):
    def test_role_type_predicates(self):
        self.assertTrue(rules.is_employee_only("Voice-over artist"))
        self.assertTrue(rules.is_employee_only("Presenter"))
        self.assertTrue(rules.is_freelancer_role_type("Drone camera"))
        self.assertFalse(rules.is_freelancer_role_type("Editor"))
        self.assertTrue(rules.needs_drone_licence("Drone pilot"))

    def test_freelancers_allowed_needs_large_project_and_photo_video(self):
        self.assertTrue(rules.freelancers_allowed(self.role(self.large, "Videographer")))
        self.assertFalse(rules.freelancers_allowed(self.role(self.small, "Videographer")))
        self.assertFalse(rules.freelancers_allowed(self.role(self.large, "Editor")))

    def test_unvetted_tiers_are_everything_but_the_vetted_ones(self):
        self.assertEqual(set(rules.UNVETTED_OR_BLOCKED), {"applicant", "suspended", "blacklisted"})

    def test_locked_stage_guard(self):
        self.set_stage(self.small, "delivered")
        with self.assertRaises(RuleViolation) as ctx:
            rules.ensure_unlocked(self.small)
        self.assertEqual(ctx.exception.code, "locked_stage")


class ProjectServiceTests(EditCase):
    def test_move_stage_needs_the_deposit(self):
        with self.assertRaises(RuleViolation) as ctx:
            projects.move_stage(self.small, self.manager)
        self.assertEqual(ctx.exception.code, "stage_gate")
        Invoice.objects.create(project=self.small, type="deposit", amount=1000, status="paid")
        self.assertEqual(projects.move_stage(self.small, self.manager).stage, "confirmed")
        self.assertTrue(AuditLog.objects.filter(action="moved project to confirmed").exists())

    def test_only_the_owner_waives_the_deposit(self):
        with self.assertRaises(RuleViolation) as ctx:
            projects.move_stage(self.small, self.manager, waive_deposit=True)
        self.assertEqual(ctx.exception.code, "owner_only")
        self.assertEqual(projects.move_stage(self.small, self.owner, waive_deposit=True).stage, "confirmed")

    def test_cancel_releases_crew_and_tells_them(self):
        role = self.role(self.small, "Photographer")
        ann = self.employee("ann")
        self.book(role, ann)
        out = projects.cancel_project(self.small, "Client moved abroad", self.manager)
        self.assertEqual(out["crew_released"], 1)
        self.assertEqual(self.small.stage, "cancelled")
        self.assertTrue(Notification.objects.filter(user=ann, message__contains="cancelled").exists())


class CrewServiceTests(EditCase):
    def setUp(self):
        super().setUp()
        self.photo = self.role(self.small, "Photographer")
        self.ann = self.employee("ann")

    def test_assign_crew_books_audits_and_notifies(self):
        a = crew.assign_crew(self.photo, self.ann, {}, self.manager)
        self.assertEqual((a.from_time, a.to_time), (at(DAY, 9), at(DAY, 17)))
        self.assertTrue(Notification.objects.filter(user=self.ann).exists())
        self.assertTrue(AuditLog.objects.filter(action__startswith="assigned Ann").exists())

    def test_double_booking_needs_a_reason_and_is_logged(self):
        self.book(self.role(self.large, "Photographer"), self.ann)
        with self.assertRaises(RuleViolation) as ctx:
            crew.assign_crew(self.photo, self.ann, {}, self.manager)
        self.assertEqual(ctx.exception.code, "double_booking")
        self.assertIn("override_reason", ctx.exception.errors)
        crew.assign_crew(self.photo, self.ann, {"override_reason": "Short shoot"}, self.manager)
        self.assertTrue(AuditLog.objects.filter(action__contains="overrode a double booking").exists())

    def test_leave_is_never_overridable(self):
        LeaveRequest.objects.create(employee=self.ann.employee_profile, from_date=DAY, to_date=DAY, status="approved")
        with self.assertRaises(RuleViolation) as ctx:
            crew.assign_crew(self.photo, self.ann, {"override_reason": "Please"}, self.manager)
        self.assertEqual(ctx.exception.code, "crew_rule")

    def test_drone_role_needs_a_licence(self):
        drone = self.role(self.small, "Drone operator")
        with self.assertRaises(RuleViolation):
            crew.assign_crew(drone, self.ann, {}, self.manager)
        Certification.objects.create(user=self.ann, name="Drone licence", expiry_date=DAY + timedelta(days=365))
        crew.assign_crew(drone, self.ann, {}, self.manager)

    def test_candidates_match_check_rules(self):
        LeaveRequest.objects.create(employee=self.ann.employee_profile, from_date=DAY, to_date=DAY, status="approved")
        allowed, rows = crew.candidates(self.photo, at(DAY, 9), at(DAY, 17))
        self.assertFalse(allowed)  # small project: employees only
        row = next(r for r in rows if r["user_id"] == self.ann.id)
        self.assertTrue(row["blocked"])
        self.assertIn("On approved leave", row["issues"])

    def test_replace_moves_the_slot(self):
        a = self.book(self.photo, self.ann)
        ben = self.employee("ben")
        new = crew.replace_crew(a, ben.id, {"reason": "Sick"}, self.manager)
        a.refresh_from_db()
        self.assertEqual((a.status, new.user, new.from_time), ("cancelled", ben, a.from_time))


class PeopleAndRatingServiceTests(EditCase):
    def test_decide_leave(self):
        ann = self.employee("ann")
        lv = LeaveRequest.objects.create(employee=ann.employee_profile, from_date=DAY, to_date=DAY, status="pending")
        self.assertEqual(people.decide_leave(lv, "approve", self.manager).status, "approved")
        with self.assertRaises(RuleViolation) as ctx:
            people.decide_leave(lv, "reject", self.manager)
        self.assertEqual(ctx.exception.code, "already_decided")

    def test_only_owner_lifts_a_blacklisting(self):
        f = self.freelancer("fay", tier="blacklisted").freelancer_profile
        with self.assertRaises(RuleViolation) as ctx:
            people.set_freelancer_tier(f, "approved", "", self.manager)
        self.assertEqual(ctx.exception.status, 403)
        self.assertEqual(people.set_freelancer_tier(f, "approved", "", self.owner).user.status, "active")

    def test_rate_assignment(self):
        a = self.book(self.role(self.small, "Photographer"), self.employee("ann"), status="completed")
        with self.assertRaises(RuleViolation) as ctx:
            ratings.rate_assignment(a, {"assignment": a.id, "overall": 2}, self.manager)
        self.assertEqual(ctx.exception.field, "comment")
        ratings.rate_assignment(a, {"assignment": a.id, "overall": 5}, self.manager)
        self.assertEqual(Rating.objects.get(assignment=a).overall, 5)

    def test_weighted_scales_missing_sources(self):
        self.assertIsNone(ratings.weighted({}))
        self.assertEqual(ratings.weighted({"manager": 4.0}), 4.0)
        self.assertEqual(ratings.weighted({"manager": 5.0, "objective": 3.0}), round((0.4 * 5 + 0.3 * 3) / 0.7, 2))


class JobBoardAndOpsServiceTests(EditCase):
    def test_confirm_applicant_books_and_fills(self):
        vid = self.role(self.large, "Videographer")
        o = OpenRole.objects.create(project_role=vid, status="open")
        fay, gus = self.freelancer("fay"), self.freelancer("gus")
        win = JobApplication.objects.create(open_role=o, freelancer=fay.freelancer_profile, match_score=90)
        lose = JobApplication.objects.create(open_role=o, freelancer=gus.freelancer_profile, match_score=50)
        jobboard.decide_application(win, "confirm", "", self.manager)
        o.refresh_from_db()
        lose.refresh_from_db()
        self.assertEqual((win.status, o.status, lose.status), ("accepted", "filled", "rejected"))
        self.assertTrue(vid.assignments.filter(user=fay, status="confirmed").exists())

    def test_book_equipment_refuses_overlap(self):
        cam = Equipment.objects.create(serial_no="C1", category="camera", status="available")
        ops.book_equipment(cam, self.small, at(DAY, 9), at(DAY, 17), self.manager)
        with self.assertRaises(RuleViolation) as ctx:
            ops.book_equipment(cam, self.large, at(DAY, 12), at(DAY, 18), self.manager)
        self.assertEqual(ctx.exception.code, "model_rule")

    def test_approve_deliverable(self):
        crew_user = self.employee("ed", "Editor")
        d = Deliverable.objects.create(project=self.small, name="Film", type="video", status="draft")
        v = DeliverableVersion.objects.create(deliverable=d, submitted_by=crew_user, version_no=1, proof_link="https://x/p", visibility="internal")
        with self.assertRaises(RuleViolation):
            ops.approve_deliverable(v, "return", "", self.manager)  # returning needs comments
        ops.approve_deliverable(v, "approve", "", self.manager)
        d.refresh_from_db()
        self.assertEqual((v.visibility, d.status), ("client_visible", "in_review"))


class ApplicationMatchScoreTests(EditCase):
    """A new job application gets the same match score the crew candidates list would give that person."""

    def setUp(self):
        super().setUp()
        self.o = OpenRole.objects.create(project_role=self.role(self.large, "Photographer"), status="open")
        self.fay = self.freelancer("fay")

    def apply(self, **extra):
        return JobApplication.objects.create(open_role=self.o, freelancer=self.fay.freelancer_profile, **extra)

    def test_no_skill_no_rating_uses_the_defaults(self):
        self.assertEqual(self.apply().match_score, 44)  # 100 * (0.55*0.3 + 0.45*0.6)

    def test_skill_and_manager_rating_count(self):
        self.skill(self.fay, "Photography", 4)
        done = self.book(self.role(self.small, "Photographer"), self.fay, status="completed")
        Rating.objects.create(assignment=done, rater=self.manager, rater_type="manager", overall=5)
        self.assertEqual(self.apply().match_score, 89)  # 100 * (0.55*0.8 + 0.45*1.0)

    def test_unverified_skill_counts_less(self):
        self.skill(self.fay, "Photography", 4, verified=False)
        self.assertEqual(self.apply().match_score, 62)  # 100 * (0.55*0.64 + 0.45*0.6) = 62.2

    def test_given_score_is_kept_and_not_recomputed_on_save(self):
        a = self.apply(match_score=12)
        self.skill(self.fay, "Photography", 5)
        a.status = "shortlisted"
        a.save()
        a.refresh_from_db()
        self.assertEqual(a.match_score, 12)
