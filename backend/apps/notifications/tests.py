from django.core import mail
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.notifications.models import Notification
from core.notify import notify


def make(username, role="employee", **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="Lova@1234", role=role, **kw)


class NotifyHelperTests(TestCase):
    def setUp(self):
        self.a = make("amal")
        self.b = make("bimal")

    def test_accepts_user_id_and_iterables(self):
        notify(self.a, "one")
        notify(self.b.pk, "two")
        notify(User.objects.all(), "three", title="T", kind="task_assigned", link="/employee/tasks")
        self.assertEqual(self.a.notifications.count(), 2)
        self.assertEqual(self.b.notifications.count(), 2)
        n = self.a.notifications.get(message="three")
        self.assertEqual((n.title, n.kind, n.link, n.channel), ("T", "task_assigned", "/employee/tasks", "in_app"))

    def test_skips_inactive_users(self):
        self.b.is_active = False
        self.b.save()
        self.assertEqual(len(notify([self.a, self.b], "hi")), 1)

    def test_email_sent_after_commit(self):
        with self.captureOnCommitCallbacks(execute=True):
            notify(self.a, "Your invoice is due", title="Invoice due", link="/client/invoices/1", email=True)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["amal@lova.lk"])
        self.assertIn("/client/invoices/1", mail.outbox[0].body)
        n = self.a.notifications.get()
        self.assertEqual(n.channel, "email")
        self.assertIsNotNone(n.emailed_at)

    def test_no_email_unless_asked(self):
        with self.captureOnCommitCallbacks(execute=True):
            notify(self.a, "quiet")
        self.assertEqual(len(mail.outbox), 0)


class NotificationApiTests(TestCase):
    def setUp(self):
        self.me = make("amal")
        self.other = make("bimal")
        self.api = APIClient()
        self.api.force_authenticate(self.me)
        notify(self.me, "first")
        notify(self.me, "second")
        self.theirs = notify(self.other, "not yours")[0]

    def test_requires_login(self):
        self.assertEqual(APIClient().get("/api/notifications/").status_code, 401)

    def test_lists_only_own_newest_first(self):
        r = self.api.get("/api/notifications/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["count"], 2)
        self.assertEqual([n["message"] for n in r.data["results"]], ["second", "first"])

    def test_read_one_and_unread_filter(self):
        n = self.me.notifications.get(message="first")
        r = self.api.post(f"/api/notifications/{n.pk}/read/")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["is_read"])
        r = self.api.get("/api/notifications/?unread=true")
        self.assertEqual([x["message"] for x in r.data["results"]], ["second"])
        self.assertEqual(self.api.get("/api/notifications/unread-count/").data, {"unread": 1})
        r = self.api.get("/api/notifications/?read=true")
        self.assertEqual([x["message"] for x in r.data["results"]], ["first"])

    def test_cannot_read_someone_elses(self):
        self.assertEqual(self.api.post(f"/api/notifications/{self.theirs.pk}/read/").status_code, 404)
        self.theirs.refresh_from_db()
        self.assertFalse(self.theirs.is_read)

    def test_read_all_only_touches_own(self):
        r = self.api.post("/api/notifications/read-all/")
        self.assertEqual(r.data, {"updated": 2})
        self.assertFalse(Notification.objects.get(pk=self.theirs.pk).is_read)
