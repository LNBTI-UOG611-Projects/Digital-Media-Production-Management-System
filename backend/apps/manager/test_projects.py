from apps.assignments.models import Assignment, Task
from apps.deliverables.models import Deliverable
from apps.finance.models import Invoice
from apps.sales.models import Enquiry, Quotation

from .testbase import ManagerCase, at, DAY


class ProjectTests(ManagerCase):
    def test_only_managers_and_owners(self):
        emp = self.employee("emp")
        self.assertEqual(self.get("projects/", user=emp).status_code, 403)
        self.assertEqual(self.get("projects/", user=self.owner).status_code, 200)

    def test_list_filters_and_counts_roles(self):
        r = self.role(self.large, "Videographer")
        self.role(self.large, "Editor")
        u = self.employee("e1")
        Assignment.objects.create(project_role=r, user=u, from_time=at(DAY), to_time=at(DAY, 17))
        data = self.get("projects/").data["results"]
        large = next(p for p in data if p["title"] == "Large")
        self.assertEqual((large["roles_total"], large["roles_filled"]), (2, 1))
        self.assertEqual(len(self.get("projects/?stage=quoted").data["results"]), 2)
        self.assertEqual(len(self.get("projects/?stage=review").data["results"]), 0)
        self.assertEqual(len(self.get("projects/?q=Small").data["results"]), 1)

    def test_detail_shows_roles_and_the_next_blocker(self):
        self.role(self.small, "Photographer")
        d = self.get(f"projects/{self.small.id}/").data
        self.assertEqual(d["next_stage"], "confirmed")
        self.assertIn("deposit", d["blockers"][0])
        self.assertEqual(d["roles"][0]["role_type"], "Photographer")

    def test_cannot_confirm_without_a_paid_deposit(self):
        r = self.post(f"projects/{self.small.id}/advance/")
        self.assertEqual(r.status_code, 400)
        Invoice.objects.create(project=self.small, type="deposit", amount=1, status="paid")
        self.assertEqual(self.post(f"projects/{self.small.id}/advance/").data["stage"], "confirmed")

    def test_only_the_owner_can_waive_the_deposit(self):
        r = self.post(f"projects/{self.small.id}/advance/", {"waive_deposit": True})
        self.assertEqual(r.status_code, 400)
        self.assertIn("owner", r.data["detail"])
        r = self.post(f"projects/{self.small.id}/advance/", {"waive_deposit": True}, user=self.owner)
        self.assertEqual(r.data["stage"], "confirmed")

    def test_cannot_deliver_before_the_client_approves(self):
        self.small.stage = "review"
        self.small.save()
        Deliverable.objects.create(project=self.small, name="Film", type="video", status="in_review")
        self.assertEqual(self.post(f"projects/{self.small.id}/advance/").status_code, 400)
        Deliverable.objects.update(status="approved")
        self.assertEqual(self.post(f"projects/{self.small.id}/advance/").data["stage"], "delivered")

    def test_cannot_mark_paid_with_unpaid_invoices(self):
        self.small.stage = "delivered"
        self.small.save()
        Invoice.objects.create(project=self.small, type="final", amount=1, status="unpaid")
        self.assertEqual(self.post(f"projects/{self.small.id}/advance/").status_code, 400)
        Invoice.objects.update(status="paid")
        self.assertEqual(self.post(f"projects/{self.small.id}/advance/").data["stage"], "paid")

    def test_create_from_an_accepted_quotation(self):
        enquiry = Enquiry.objects.create(client=self.company, service_type="Videography", event_date=DAY)
        q = Quotation.objects.create(enquiry=enquiry, total=100, status="sent")
        self.assertEqual(self.post("projects/from-quotation/", {"quotation": q.id}).status_code, 400)
        q.status = "accepted"
        q.save()
        self.assertEqual([x["id"] for x in self.get("projects/quotations/").data["results"]], [q.id])
        r = self.post("projects/from-quotation/", {"quotation": q.id, "is_large": True})
        self.assertEqual(r.status_code, 201)
        p = self.large.__class__.objects.get(pk=r.data["id"])
        self.assertEqual((p.stage, p.is_large, p.client_id, p.start_date), ("quoted", True, self.company.id, DAY))
        self.assertEqual(self.post("projects/from-quotation/", {"quotation": q.id}).status_code, 400)
        self.assertEqual(self.get("projects/quotations/").data["results"], [])

    def test_tasks(self):
        r = self.post(f"projects/{self.small.id}/tasks/", {"title": "Book location", "due_date": "2026-12-01"})
        self.assertEqual(r.status_code, 201)
        t = Task.objects.get()
        ok = self.api.patch(f"/api/manager/tasks/{t.id}/", {"status": "done"}, format="json")
        self.assertEqual(ok.status_code, 200)
        bad = self.api.patch(f"/api/manager/tasks/{t.id}/", {"status": "finished"}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.api.delete(f"/api/manager/tasks/{t.id}/").status_code, 204)

    def test_roles_and_call_sheets(self):
        self.assertEqual(self.post(f"projects/{self.small.id}/roles/", {"role_type": "Editor", "rate": "50000"}).status_code, 201)
        self.assertEqual(self.post(f"projects/{self.small.id}/roles/", {}).status_code, 400)
        r = self.small.roles.get()
        u = self.employee("e2")
        Assignment.objects.create(project_role=r, user=u, from_time=at(DAY), to_time=at(DAY, 17))
        self.assertEqual(self.api.delete(f"/api/manager/roles/{r.id}/").status_code, 400)
        self.assertEqual(self.post(f"projects/{self.small.id}/call-sheets/", {"call_time": "2026-12-10T07:30", "notes": "Meet at the gate"}).status_code, 201)
        self.assertEqual(self.post(f"projects/{self.small.id}/call-sheets/", {"call_time": "soon"}).status_code, 400)
