"""Deliverable slots: create, edit, reassign the editor, delete if nothing was submitted, and the final link only after payment."""
from datetime import timedelta

from django.utils import timezone

from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.notifications.models import Notification

from .base import EditCase


class DeliverableSlotTests(EditCase):
    def setUp(self):
        super().setUp()
        self.ed = self.employee("eddie", "Editor")
        self.ed2 = self.employee("erin", "Editor")
        self.due = (timezone.localdate() + timedelta(days=14)).isoformat()

    def make(self, **extra):
        return self.post("deliverable-slots/", {"project": self.small.id, "name": "Brand film", "type": "video", "due_date": self.due,
                                                "editor": self.ed.id, **extra})

    def submit(self, d):
        return DeliverableVersion.objects.create(deliverable=d, submitted_by=self.ed, version_no=1, proof_link="https://x/proof")

    def test_create_lists_and_tells_the_editor(self):
        r = self.make()
        self.assertEqual((r.status_code, r.data["editor"], r.data["can_delete"]), (201, "Eddie", True))
        self.assertTrue(Notification.objects.filter(user=self.ed, message__contains="Brand film").exists())
        rows = self.get(f"deliverable-slots/?project={self.small.id}").data["results"]
        self.assertEqual(rows[0]["name"], "Brand film")

    def test_create_rules(self):
        self.assertIn("name", self.make(name="").data)
        self.assertIn("type", self.make(type="hologram").data)
        self.assertIn("due_date", self.make(due_date=(timezone.localdate() - timedelta(days=1)).isoformat()).data)
        self.assertIn("editor", self.make(editor=self.freelancer("fred").id).data)  # editing is employee work
        self.make()
        self.assertIn("name", self.make().data)  # same name twice on one project
        self.set_stage(self.large, "cancelled")
        self.assertEqual(self.make(project=self.large.id).status_code, 400)

    def test_inactive_editor_is_refused(self):
        self.ed2.status = "inactive"; self.ed2.save()
        self.assertIn("editor", self.make(editor=self.ed2.id).data)

    def test_edit_and_reassign(self):
        did = self.make().data["id"]
        r = self.patch(f"deliverable-slots/{did}/", {"name": "Brand film (60s)", "due_date": (timezone.localdate() + timedelta(days=20)).isoformat()})
        self.assertEqual(r.data["name"], "Brand film (60s)")
        r = self.post(f"deliverable-slots/{did}/reassign/", {"editor": self.ed2.id})
        self.assertEqual(r.data["editor"], "Erin")
        self.assertTrue(Notification.objects.filter(user=self.ed, message__contains="another editor").exists())
        self.assertTrue(Notification.objects.filter(user=self.ed2, message__contains="now the editor").exists())
        self.assertEqual(self.post(f"deliverable-slots/{did}/reassign/", {"editor": self.ed2.id}).status_code, 400)  # already them
        self.assertEqual(self.post(f"deliverable-slots/{did}/reassign/", {}).status_code, 400)

    def test_proof_link_edits_the_latest_version(self):
        did = self.make().data["id"]
        self.assertEqual(self.patch(f"deliverable-slots/{did}/", {"proof_link": "https://x/new"}).status_code, 400)  # nothing submitted
        v = self.submit(Deliverable.objects.get(pk=did))
        v.link_status = "broken"; v.save()
        r = self.patch(f"deliverable-slots/{did}/", {"proof_link": "https://x/new"})
        self.assertEqual((r.data["latest"]["proof_link"], r.data["latest"]["link_status"]), ("https://x/new", "ok"))
        self.assertIn("proof_link", self.patch(f"deliverable-slots/{did}/", {"proof_link": "ftp://x"}).data)

    def test_resending_unchanged_links_keeps_a_broken_link_flagged(self):
        did = self.make().data["id"]
        v = self.submit(Deliverable.objects.get(pk=did))
        v.link_status = "broken"; v.save()
        r = self.patch(f"deliverable-slots/{did}/", {"name": "Renamed", "proof_link": "https://x/proof", "final_link": ""})  # as the edit form sends it
        self.assertEqual((r.status_code, r.data["latest"]["link_status"]), (200, "broken"))

    def test_final_link_only_after_payment(self):
        did = self.make().data["id"]
        self.submit(Deliverable.objects.get(pk=did))
        r = self.patch(f"deliverable-slots/{did}/", {"final_link": "https://x/final"})
        self.assertEqual((r.status_code, "final_link" in r.data), (400, True))
        self.set_stage(self.small, "delivered")
        self.assertEqual(self.patch(f"deliverable-slots/{did}/", {"final_link": "https://x/final"}).status_code, 400)
        self.set_stage(self.small, "paid")
        self.assertEqual(self.patch(f"deliverable-slots/{did}/", {"final_link": "https://x/final"}).data["latest"]["final_link"], "https://x/final")
        self.set_stage(self.small, "closed")  # a closed (paid) project still takes a final link, but nothing else
        self.assertEqual(self.patch(f"deliverable-slots/{did}/", {"final_link": "https://x/final2"}).status_code, 200)
        same = {"name": "Brand film", "type": "video", "due_date": self.due, "editor": self.ed.id, "proof_link": "https://x/proof"}
        self.assertEqual(self.patch(f"deliverable-slots/{did}/", {**same, "final_link": "https://x/final3"}).status_code, 200)  # whole form, only final changed
        self.assertEqual(self.patch(f"deliverable-slots/{did}/", {"name": "New"}).status_code, 400)

    def test_delete_only_when_nothing_was_submitted(self):
        did = self.make().data["id"]
        other = self.make(name="Photos", type="photo").data["id"]
        self.submit(Deliverable.objects.get(pk=did))
        self.assertEqual(self.delete(f"deliverable-slots/{did}/").status_code, 400)
        self.assertEqual(self.delete(f"deliverable-slots/{other}/").status_code, 204)
        self.assertTrue(Notification.objects.filter(user=self.ed, message__contains="removed").exists())

    def test_employee_and_client_get_403(self):
        self.api.force_authenticate(self.ed)
        self.assertEqual(self.make().status_code, 403)
        self.assertEqual(self.get("deliverable-slots/").status_code, 403)
