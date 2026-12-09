from datetime import date

from apps.reports.models import AuditLog
from apps.manager.common import audit as write_audit
from apps.manager.services import audit

from .testbase import ManagerCase, at, make


class AuditParsingTests(ManagerCase):
    def test_kinds_and_reasons_from_real_wording(self):
        cases = [
            ("overrode a double booking for Ann: client insisted", "override", "client insisted"),
            ("moved project to confirmed (deposit waived)", "override", ""),
            ("created project without a quotation for Test Co", "override", ""),
            ("cancelled project (was quoted): budget cut", "cancel", "budget cut"),
            ("voided a payment of LKR 5,000 on the deposit invoice: duplicate", "cancel", "duplicate"),
            ("withdrew the offer to Kamal: dates moved", "cancel", "dates moved"),
            ("deleted task Rough cut", "delete", ""),
            ("removed licence Drone from Ann", "delete", ""),
            ("approved leave for Anna", "decision", ""),
            ("quality check approved: Teaser v2", "decision", ""),  # text after ':' is a name, not a reason
            ("marked the quotation rejected: too expensive", "decision", "too expensive"),
            ("reject for Kamal", "decision", ""),
            ("changed Kamal from approved to suspended: no-show twice", "decision", "no-show twice"),
            ("edited project details (title)", None, ""),
            ("changed booking of Sony A7 to 10 Dec 09:00", None, ""),
        ]
        for action, kind, reason in cases:
            with self.subTest(action=action):
                self.assertEqual(audit.kind_of(action), kind)
                self.assertEqual(audit.split_reason(action)[1], reason)


class AuditApiTests(ManagerCase):
    def setUp(self):
        super().setUp()
        p, q = self.small.id, self.large.id
        self.rows = {
            "override": AuditLog.objects.create(user=self.manager, action="overrode a double booking for Ann: client insisted",
                                                entity=f"project {p}", at_time=at(date(2026, 12, 1))),
            "cancel": AuditLog.objects.create(user=self.owner, action="cancelled project (was quoted): budget cut",
                                              entity=f"project {q}", at_time=at(date(2026, 12, 5))),
            "delete": AuditLog.objects.create(user=self.manager, action="deleted task Rough cut",
                                              entity=f"project {p}", at_time=at(date(2026, 12, 8))),
            "decision": AuditLog.objects.create(user=None, action="approved leave for Anna",
                                                entity="leave request 3", at_time=at(date(2026, 12, 9))),
        }
        AuditLog.objects.create(user=self.manager, action="edited project details (title)", entity=f"project {p}", at_time=at(date(2026, 12, 9)))

    def test_lists_only_the_four_kinds_newest_first_with_who_and_why(self):
        r = self.get("audit/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["count"], 4)  # the plain edit is left out
        self.assertEqual([x["kind"] for x in r.data["results"]], ["decision", "delete", "cancel", "override"])
        cancel = r.data["results"][2]
        self.assertEqual(cancel["reason"], "budget cut")
        self.assertEqual(cancel["summary"], "cancelled project (was quoted)")
        self.assertEqual(cancel["user"]["name"], "own")
        self.assertEqual(cancel["user"]["role"], "owner")
        self.assertEqual((cancel["project_id"], cancel["project_title"]), (self.large.id, "Large"))
        self.assertIsNone(r.data["results"][0]["user"])  # the person was deleted: shown as unknown, not an error
        self.assertEqual([k["value"] for k in r.data["kinds"]], ["override", "cancel", "delete", "decision"])

    def test_filter_by_action(self):
        for kind, row in self.rows.items():
            with self.subTest(kind=kind):
                r = self.get(f"audit/?action={kind}")
                self.assertEqual([x["id"] for x in r.data["results"]], [row.id])
        self.assertEqual(self.get("audit/?action=nonsense").status_code, 400)

    def test_filter_by_project(self):
        r = self.get(f"audit/?project={self.small.id}")
        self.assertEqual({x["id"] for x in r.data["results"]}, {self.rows["override"].id, self.rows["delete"].id})
        self.assertEqual(self.get("audit/?project=abc").status_code, 400)

    def test_filter_by_date_range_is_inclusive(self):
        r = self.get("audit/?from=2026-12-05&to=2026-12-08")
        self.assertEqual({x["id"] for x in r.data["results"]}, {self.rows["cancel"].id, self.rows["delete"].id})
        self.assertEqual(self.get("audit/?from=2026-12-08&to=2026-12-01").status_code, 400)
        self.assertEqual(self.get("audit/?from=yesterday").status_code, 400)

    def test_filters_combine(self):
        r = self.get(f"audit/?action=delete&project={self.small.id}&from=2026-12-02")
        self.assertEqual([x["id"] for x in r.data["results"]], [self.rows["delete"].id])

    def test_project_options_include_only_projects_in_the_trail(self):
        r = self.get("audit/projects/")
        self.assertEqual([p["title"] for p in r.data["results"]], ["Large", "Small"])

    def test_real_cancellation_shows_up(self):
        self.post(f"projects/{self.small.id}/cancel/", {"reason": "Client postponed indefinitely"})
        r = self.get(f"audit/?action=cancel&project={self.small.id}")
        self.assertEqual(r.data["results"][0]["reason"], "Client postponed indefinitely")
        self.assertEqual(r.data["results"][0]["user"]["name"], "Boss")

    def test_read_only_and_manager_only(self):
        self.assertEqual(self.api.post("/api/manager/audit/", {}, format="json").status_code, 405)
        self.assertEqual(self.api.delete(f"/api/manager/audit/{self.rows['delete'].id}/").status_code, 404)
        self.assertEqual(self.get("audit/", user=self.owner).status_code, 200)
        self.assertEqual(self.get("audit/", user=make("emp", "employee")).status_code, 403)

    def test_audit_helper_rows_are_visible(self):
        write_audit(self.manager, f"deleted deliverable Teaser", f"project {self.large.id}")
        r = self.get(f"audit/?action=delete&project={self.large.id}")
        self.assertEqual(r.data["count"], 1)
