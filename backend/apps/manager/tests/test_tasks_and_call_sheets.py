from apps.assignments.models import Task
from apps.notifications.models import Notification
from apps.projects.models import CallSheet
from apps.reports.models import AuditLog

from .testbase import DAY, at
from .base import EditCase


class TaskEditTests(EditCase):
    def setUp(self):
        super().setUp()
        self.emp = self.employee("emp")
        self.a = self.book(self.role(self.small, "Editor"), self.emp)
        self.t = Task.objects.create(project=self.small, title="Rough cut")

    def test_edit_everything_and_tell_the_assignee(self):
        r = self.patch(f"tasks/{self.t.id}/", {"title": "First cut", "assignment": self.a.id, "due_date": "2026-12-12", "status": "in_progress"})
        self.assertEqual(r.status_code, 200)
        self.t.refresh_from_db()
        self.assertEqual((self.t.title, self.t.assignment, str(self.t.due_date), self.t.status), ("First cut", self.a, "2026-12-12", "in_progress"))
        self.assertTrue(Notification.objects.filter(user=self.emp, message__contains="New task").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="edited task First cut").exists())

    def test_assignee_must_be_on_this_crew(self):
        other = self.book(self.role(self.large, "Editor"), self.employee("other"), day=DAY.replace(day=20))
        self.assertIn("assignment", self.patch(f"tasks/{self.t.id}/", {"assignment": other.id}).data)
        self.assertIn("due_date", self.patch(f"tasks/{self.t.id}/", {"due_date": "someday"}).data)
        self.assertIn("title", self.patch(f"tasks/{self.t.id}/", {"title": " "}).data)

    def test_delete_tells_the_assignee(self):
        self.t.assignment = self.a
        self.t.save()
        self.assertEqual(self.delete(f"tasks/{self.t.id}/").status_code, 204)
        self.assertFalse(Task.objects.exists())
        self.assertTrue(Notification.objects.filter(user=self.emp, message__contains="was removed").exists())
        self.assertTrue(AuditLog.objects.filter(action__contains="deleted task Rough cut").exists())

    def test_archived_projects_and_permissions(self):
        self.assertEqual(self.patch(f"tasks/{self.t.id}/", {"title": "Mine"}, user=self.emp).status_code, 403)
        self.assertEqual(self.delete(f"tasks/{self.t.id}/", user=self.emp).status_code, 403)
        self.api.force_authenticate(self.manager)
        self.set_stage(self.small, "closed")
        self.assertEqual(self.patch(f"tasks/{self.t.id}/", {"title": "Late"}).status_code, 400)
        self.assertEqual(self.delete(f"tasks/{self.t.id}/").status_code, 400)


class CallSheetTests(EditCase):
    def setUp(self):
        super().setUp()
        self.emp = self.employee("emp")
        self.book(self.role(self.small, "Photographer"), self.emp)
        self.c = CallSheet.objects.create(project=self.small, call_time=at(DAY, 7), notes="Main gate")

    def test_edit_tells_the_crew_unless_asked_not_to(self):
        r = self.patch(f"call-sheets/{self.c.id}/", {"call_time": "2026-12-10T06:30", "notes": "Side gate"})
        self.assertEqual((r.status_code, r.data["notified"]), (200, 1))
        self.assertTrue(Notification.objects.filter(user=self.emp, message__contains="Side gate").exists())
        r = self.patch(f"call-sheets/{self.c.id}/", {"notes": "Side gate, bring ID", "notify": False})
        self.assertEqual(r.data["notified"], 0)
        self.assertTrue(AuditLog.objects.filter(action__contains="edited the call sheet").exists())

    def test_bad_values(self):
        self.assertIn("call_time", self.patch(f"call-sheets/{self.c.id}/", {"call_time": "soon"}).data)
        self.assertEqual(self.patch(f"call-sheets/{self.c.id}/", {"notes": "Main gate"}).status_code, 400)  # nothing changed

    def test_notify_crew_action(self):
        r = self.post(f"call-sheets/{self.c.id}/notify/")
        self.assertEqual((r.status_code, r.data["notified"]), (200, 1))
        self.assertTrue(AuditLog.objects.filter(action__contains="sent the call sheet").exists())
        empty = CallSheet.objects.create(project=self.large, call_time=at(DAY, 7))
        self.assertEqual(self.post(f"call-sheets/{empty.id}/notify/").status_code, 400)  # nobody to tell

    def test_delete_tells_the_crew(self):
        self.assertEqual(self.delete(f"call-sheets/{self.c.id}/").status_code, 204)
        self.assertFalse(CallSheet.objects.exists())
        self.assertTrue(Notification.objects.filter(user=self.emp, message__contains="was cancelled").exists())

    def test_archived_projects_and_permissions(self):
        self.assertEqual(self.patch(f"call-sheets/{self.c.id}/", {"notes": "x"}, user=self.emp).status_code, 403)
        self.assertEqual(self.delete(f"call-sheets/{self.c.id}/", user=self.emp).status_code, 403)
        self.assertEqual(self.post(f"call-sheets/{self.c.id}/notify/", user=self.emp).status_code, 403)
        self.api.force_authenticate(self.manager)
        self.set_stage(self.small, "cancelled")
        self.assertEqual(self.patch(f"call-sheets/{self.c.id}/", {"notes": "x"}).status_code, 400)
        self.assertEqual(self.delete(f"call-sheets/{self.c.id}/").status_code, 400)
