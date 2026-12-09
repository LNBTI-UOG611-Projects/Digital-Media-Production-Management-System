"""The Manager's notify()/notify_many() go through the shared core.notify helper, so they appear in /api/notifications/."""
from apps.manager.common import notify, notify_many
from apps.notifications.models import Notification

from .testbase import ManagerCase, make


class ManagerNotifyTests(ManagerCase):
    def test_notify_shows_in_the_shared_api(self):
        emp = self.employee("ann")
        notify(emp, "You are booked on Small.", link="/employee/schedule")
        self.api.force_authenticate(emp)
        r = self.api.get("/api/notifications/")
        self.assertEqual(r.data["count"], 1)
        self.assertEqual((r.data["results"][0]["message"], r.data["results"][0]["link"]), ("You are booked on Small.", "/employee/schedule"))
        self.assertEqual(self.api.get("/api/notifications/unread-count/").data, {"unread": 1})

    def test_notify_many_counts_each_person_once(self):
        a, b = make("a1", "employee"), make("b1", "employee")
        self.assertEqual(notify_many([a, b, a], "Call sheet sent."), 2)
        self.assertEqual(Notification.objects.filter(message="Call sheet sent.").count(), 2)

    def test_bell_works_for_the_manager_too(self):
        notify(self.manager, "Leave request from Anna.")
        r = self.api.post("/api/notifications/read-all/")
        self.assertEqual(r.data, {"updated": 1})
