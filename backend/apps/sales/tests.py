from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.clients.models import Client
from apps.reports.models import AuditLog

from .models import AddOn, Enquiry, Package, Quotation, QuotationItem


def make(username, role):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="x", role=role)


def as_user(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


class CatalogueAccessTests(TestCase):
    def setUp(self):
        self.package = Package.objects.create(name="Basic Photo Shoot", service_type="Photography", base_price=50000)
        self.addon = AddOn.objects.create(name="Drone footage", price=40000)

    def test_manager_reads_but_cannot_write(self):
        api = as_user(make("dilani", "manager"))
        self.assertEqual(api.get("/api/packages/").status_code, 200)
        self.assertEqual(api.get("/api/addons/").status_code, 200)
        self.assertEqual(api.get("/api/service-types/").status_code, 200)
        self.assertEqual(api.post("/api/packages/", {"name": "X", "base_price": 1}, format="json").status_code, 403)
        self.assertEqual(api.patch(f"/api/addons/{self.addon.id}/", {"price": 1}, format="json").status_code, 403)
        self.assertEqual(api.delete(f"/api/packages/{self.package.id}/").status_code, 403)

    def test_other_roles_are_refused(self):
        for role in ("employee", "freelancer", "client"):
            self.assertEqual(as_user(make(f"u_{role}", role)).get("/api/packages/").status_code, 403, role)
        self.assertEqual(APIClient().get("/api/packages/").status_code, 401)


class PackageTests(TestCase):
    def setUp(self):
        self.owner = make("nimal", "owner")
        self.api = as_user(self.owner)

    def test_create_update_and_audit(self):
        r = self.api.post("/api/packages/", {
            "name": "  Wedding Gold ", "service_type": "Videography", "description": "Full day, two cameras",
            "base_price": "350000.00", "revision_limit": 3,
        }, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["name"], "Wedding Gold")
        self.assertEqual(r.data["usage_count"], 0)
        self.assertTrue(r.data["is_active"])

        r = self.api.patch(f"/api/packages/{r.data['id']}/", {"base_price": "375000.00"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["base_price"], "375000.00")
        actions = list(AuditLog.objects.order_by("id").values_list("action", flat=True))
        self.assertTrue(actions[0].startswith("created package 'Wedding Gold'"))
        self.assertTrue(actions[1].startswith("updated package 'Wedding Gold'"))
        self.assertEqual(AuditLog.objects.first().user, self.owner)

    def test_validation(self):
        Package.objects.create(name="Event Coverage", base_price=120000)
        r = self.api.post("/api/packages/", {"name": "event coverage", "base_price": "-5", "service_type": "Juggling",
                                             "revision_limit": 50}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(set(r.data), {"name", "base_price", "service_type", "revision_limit"})

    def test_archive_and_delete_keep_the_package(self):
        used = Package.objects.create(name="Corporate Video", base_price=250000)
        unused = Package.objects.create(name="Spare", base_price=1000)
        enquiry = Enquiry.objects.create(client=Client.objects.create(), service_type="Videography")
        QuotationItem.objects.create(quotation=Quotation.objects.create(enquiry=enquiry), package=used, amount=250000)

        r = self.api.patch(f"/api/packages/{used.id}/", {"is_active": False}, format="json")
        self.assertFalse(r.data["is_active"])
        self.assertEqual(r.data["usage_count"], 1)
        self.assertTrue(AuditLog.objects.filter(action__startswith="archived package").exists())

        for pkg in (used, unused):  # deleting keeps the row (and the quotation line), marked deleted
            self.assertEqual(self.api.delete(f"/api/packages/{pkg.id}/").status_code, 204)
            pkg.refresh_from_db()
            self.assertIsNotNone(pkg.deleted_at)
            self.assertFalse(pkg.is_active)
        self.assertEqual(QuotationItem.objects.get().package, used)

    def test_deleted_packages_are_listed_and_can_be_restored(self):
        gone = Package.objects.create(name="Old Album", base_price=1000)
        Package.objects.create(name="Live", base_price=2000)
        Package.objects.create(name="Shelved", base_price=3000, is_active=False)
        self.assertEqual(self.api.delete(f"/api/packages/{gone.id}/").status_code, 204)
        self.assertTrue(AuditLog.objects.filter(action__startswith="deleted package 'Old Album'").exists())

        names = lambda q: [p["name"] for p in self.api.get(f"/api/packages/{q}").data]
        self.assertEqual(names(""), ["Live", "Shelved", "Old Album"])  # deleted ones last
        self.assertEqual(names("?status=active"), ["Live"])
        self.assertEqual(names("?status=archived"), ["Shelved"])
        self.assertEqual(names("?status=deleted"), ["Old Album"])
        self.assertIsNotNone(self.api.get("/api/packages/?status=deleted").data[0]["deleted_at"])

        # A deleted package cannot be edited, but its name is free again.
        r = self.api.patch(f"/api/packages/{gone.id}/", {"is_active": True}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.api.post("/api/packages/", {"name": "old album", "base_price": "5"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)

        # Restoring is refused while the name is taken, then works once it is free.
        self.assertEqual(self.api.post(f"/api/packages/{gone.id}/restore/").status_code, 409)
        self.api.patch(f"/api/packages/{r.data['id']}/", {"name": "New Album"}, format="json")
        r = self.api.post(f"/api/packages/{gone.id}/restore/")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["is_active"])
        self.assertIsNone(r.data["deleted_at"])
        self.assertEqual(self.api.post(f"/api/packages/{gone.id}/restore/").status_code, 409)

        manager = as_user(make("dilani", "manager"))
        self.assertEqual(manager.post(f"/api/packages/{gone.id}/restore/").status_code, 403)

    def test_filters(self):
        Package.objects.create(name="Photo A", service_type="Photography", base_price=1)
        Package.objects.create(name="Video B", service_type="Videography", base_price=1)
        Package.objects.create(name="Old video", service_type="Videography", base_price=1, is_active=False)
        names = lambda q: [p["name"] for p in self.api.get(f"/api/packages/{q}").data]
        self.assertEqual(names("?service_type=Videography&active=true"), ["Video B"])
        self.assertEqual(names("?active=false"), ["Old video"])
        self.assertEqual(names("?search=photo"), ["Photo A"])
        self.assertEqual(names("")[-1], "Old video")  # archived ones sort last


class AddOnTests(TestCase):
    def test_crud(self):
        api = as_user(make("nimal", "owner"))
        r = api.post("/api/addons/", {"name": "Rush delivery", "price": "25000"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(api.post("/api/addons/", {"name": "RUSH DELIVERY", "price": "1"}, format="json").status_code, 400)
        self.assertEqual(api.patch(f"/api/addons/{r.data['id']}/", {"price": "30000"}, format="json").data["price"], "30000.00")
        self.assertEqual(api.delete(f"/api/addons/{r.data['id']}/").status_code, 204)


class EnquiryReviewTests(TestCase):
    def setUp(self):
        from apps.clients.models import ClientContact
        from datetime import date
        self.owner = make("nimal", "owner")
        self.api = as_user(self.owner)
        self.client_user = make("kasun", "client")
        self.client_user.first_name, self.client_user.last_name = "Kasun", "Silva"
        self.client_user.save()
        client = Client.objects.create()
        ClientContact.objects.create(client=client, user=self.client_user)
        self.enquiry = Enquiry.objects.create(client=client, service_type="Photography", budget=60000,
                                              event_date=date(2027, 2, 14), details="Birthday party, 4 hours")
        self.other = Enquiry.objects.create(client=Client.objects.create(company_name="Hayleys"),
                                            service_type="Videography", status="quoted")
        Package.objects.create(name="Basic Photo Shoot", service_type="Photography", base_price=50000)
        Package.objects.create(name="Full Day Photo", service_type="Photography", base_price=90000)
        self.url = f"/api/enquiries/{self.enquiry.id}/"

    def test_team_and_client_are_notified_with_links(self):
        from apps.notifications.models import Notification
        manager = make("dilani", "manager")
        self.api.patch(f"{self.url}status/", {"status": "in_review"}, format="json")
        r = self.api.post(f"{self.url}request-info/", {"message": "Indoors or outdoors?"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        asked = Notification.objects.filter(user=self.client_user).latest("id")
        self.assertEqual((asked.title, asked.kind, asked.link), ("More information needed", "enquiry", "/client"))
        to_manager = Notification.objects.filter(user=manager, kind="enquiry_info_requested").get()
        self.assertEqual(to_manager.link, f"/manager/bookings?id={self.enquiry.id}")
        self.assertIn("Indoors or outdoors?", to_manager.message)
        self.assertTrue(Notification.objects.filter(user=manager, kind="enquiry_accepted").exists())
        self.assertFalse(Notification.objects.filter(user=self.owner).exists())  # nobody is told about their own action
        # a manager declining tells the owner, with the owner's link
        as_user(manager).patch(f"{self.url}status/", {"status": "declined", "reason": "Fully booked."}, format="json")
        declined = Notification.objects.get(user=self.owner, kind="enquiry_declined")
        self.assertEqual(declined.link, f"/owner/enquiries?id={self.enquiry.id}")
        self.assertIn("Fully booked.", declined.message)
        self.assertFalse(Notification.objects.filter(user=manager, kind="enquiry_declined").exists())

    def test_list_filters_and_counts(self):
        r = self.api.get("/api/enquiries/")
        self.assertEqual(len(r.data), 2)
        row = next(e for e in r.data if e["id"] == self.enquiry.id)
        self.assertEqual(row["client"]["name"], "Kasun Silva")
        self.assertEqual(row["contact"]["email"], "kasun@lova.lk")
        self.assertEqual(row["status_label"], "New")
        ids = lambda q: [e["id"] for e in self.api.get(f"/api/enquiries/{q}").data]
        self.assertEqual(ids("?status=new,in_review"), [self.enquiry.id])
        self.assertEqual(ids("?search=hayleys"), [self.other.id])
        self.assertEqual(ids("?search=kasun"), [self.enquiry.id])
        self.assertEqual(ids(f"?search=%23{self.other.id}"), [self.other.id])
        counts = self.api.get("/api/enquiries/counts/").data
        self.assertEqual((counts["new"], counts["quoted"], counts["open"], counts["all"]), (1, 1, 1, 2))

    def test_detail_suggests_packages_for_the_service(self):
        r = self.api.get(self.url)
        self.assertEqual([(p["name"], p["within_budget"]) for p in r.data["packages"]],
                         [("Basic Photo Shoot", True), ("Full Day Photo", False)])
        self.assertEqual(r.data["quotations"], [])
        self.assertEqual(r.data["history"], [])

    def test_review_flow(self):
        from apps.notifications.models import Notification
        r = self.api.patch(f"{self.url}status/", {"status": "in_review"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data["status"], r.data["reviewed_by"]), ("in_review", "nimal"))
        accepted = Notification.objects.get(user=self.client_user)
        self.assertEqual((accepted.title, accepted.kind), ("Request accepted", "enquiry"))

        r = self.api.post(f"{self.url}request-info/", {"message": "  Is it indoors or outdoors?  "}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data["status"], r.data["info_request"]), ("info_requested", "Is it indoors or outdoors?"))
        self.assertIn("indoors or outdoors", Notification.objects.filter(user=self.client_user).latest("id").message)

        r = self.api.patch(f"{self.url}status/", {"status": "declined"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("reason", r.data)
        r = self.api.patch(f"{self.url}status/", {"status": "declined", "reason": "We are fully booked that day."},
                           format="json")
        self.assertEqual((r.data["status"], r.data["decline_reason"]), ("declined", "We are fully booked that day."))
        self.assertEqual(Notification.objects.filter(user=self.client_user).count(), 3)

        r = self.api.patch(f"{self.url}status/", {"status": "in_review"}, format="json")
        self.assertEqual((r.data["status"], r.data["decline_reason"]), ("in_review", ""))

        r = self.api.patch(self.url, {"internal_note": " Call on Monday ", "status": "accepted"}, format="json")
        self.assertEqual((r.data["internal_note"], r.data["status"]), ("Call on Monday", "in_review"))

        history = [h["action"].split(" enquiry #")[0] for h in self.api.get(self.url).data["history"]]
        self.assertEqual(history, ["updated the note on", "reopened", "declined",
                                   "asked the client for more information on", "accepted"])

    def test_refused_moves(self):
        quoted = f"/api/enquiries/{self.other.id}/"
        r = self.api.patch(f"{quoted}status/", {"status": "declined", "reason": "x"}, format="json")
        self.assertIn("follows its quotation", r.data["status"][0])
        self.assertEqual(self.api.post(f"{quoted}request-info/", {"message": "Anything else to add?"},
                                       format="json").status_code, 400)
        self.assertEqual(self.api.patch(f"{self.url}status/", {"status": "new"}, format="json").status_code, 400)
        self.assertEqual(self.api.patch(f"{self.url}status/", {"status": "quoted"}, format="json").status_code, 400)
        self.assertEqual(self.api.post(f"{self.url}request-info/", {"message": "?"}, format="json").status_code, 400)

    def test_permissions(self):
        manager = as_user(make("dilani", "manager"))
        self.assertEqual(manager.get("/api/enquiries/").status_code, 200)
        self.assertEqual(manager.get(self.url).status_code, 200)
        # The manager may accept, decline and ask the client (they run bookings); the internal note stays with the owner.
        self.assertEqual(manager.patch(self.url, {"internal_note": "x"}, format="json").status_code, 403)
        self.assertEqual(manager.patch(f"{self.url}status/", {"status": "in_review"}, format="json").status_code, 200)
        self.assertEqual(manager.post(f"{self.url}request-info/", {"message": "Is the venue indoors or outdoors?"}, format="json").status_code, 200)
        self.assertEqual(as_user(self.client_user).get("/api/enquiries/").status_code, 403)
        self.assertEqual(as_user(make("ruwan", "freelancer")).get(self.url).status_code, 403)


class ManagerDecisionTests(TestCase):
    """The manager answers client requests too, and only one answer wins."""

    setUp = EnquiryReviewTests.setUp

    def test_manager_declines_with_a_reason_and_the_client_is_told(self):
        from apps.notifications.models import Notification
        manager = as_user(make("dilani", "manager"))
        self.assertIn("reason", manager.patch(f"{self.url}status/", {"status": "declined"}, format="json").data)
        r = manager.patch(f"{self.url}status/", {"status": "declined", "reason": "Fully booked."}, format="json")
        self.assertEqual((r.status_code, r.data["status"], r.data["reviewed_by"]), (200, "declined", "dilani"))
        self.assertEqual(Notification.objects.get(user=self.client_user).title, "Request declined")
        # The owner opening it afterwards sees it handled; accepting a declined request is a reopen, not a second accept.
        self.assertEqual(self.api.patch(f"{self.url}status/", {"status": "declined", "reason": "x"}, format="json").status_code, 400)

    def test_second_accept_is_refused(self):
        manager = as_user(make("dilani", "manager"))
        self.assertEqual(manager.patch(f"{self.url}status/", {"status": "in_review"}, format="json").status_code, 200)
        r = self.api.patch(f"{self.url}status/", {"status": "in_review"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("already", r.data["status"][0])


class QuotationTests(TestCase):
    def setUp(self):
        from apps.clients.models import ClientContact
        self.owner = make("nimal", "owner")
        self.api = as_user(self.owner)
        self.client_user = make("kasun", "client")
        client = Client.objects.create()
        ClientContact.objects.create(client=client, user=self.client_user)
        self.enquiry = Enquiry.objects.create(client=client, service_type="Videography", status="in_review", budget=300000)
        self.pkg = Package.objects.create(name="Corporate Video", service_type="Videography", base_price=250000)
        self.addon = AddOn.objects.create(name="Drone footage", price=40000)

    def draft(self, api=None, **extra):
        body = {"enquiry": self.enquiry.id, "items": [
            {"package": self.pkg.id}, {"addon": self.addon.id, "quantity": 2},
            {"description": "Travel to Kandy", "unit_price": "15000"},
        ], **extra}
        return (api or self.api).post("/api/quotations/", body, format="json")

    def test_build_and_totals(self):
        r = self.draft(discount="20000", discount_reason="Returning client")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data["version"], r.data["status"]), (1, "draft"))
        self.assertEqual([(i["kind"], i["name"], i["unit_price"], i["amount"]) for i in r.data["items"]], [
            ("package", "Corporate Video", "250000.00", "250000.00"),
            ("addon", "Drone footage", "40000.00", "80000.00"),
            ("custom", "Travel to Kandy", "15000.00", "15000.00"),
        ])
        self.assertEqual((r.data["subtotal"], r.data["total"], r.data["discount_percent"]), ("345000.00", "325000.00", 5.8))
        self.assertIsNotNone(r.data["expiry"])

        # PATCH replaces the lines and recalculates
        r = self.api.patch(f"/api/quotations/{r.data['id']}/", {"items": [{"package": self.pkg.id}], "discount": "0"},
                           format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((len(r.data["items"]), r.data["total"], r.data["discount_reason"]), (1, "250000.00", ""))

    def test_validation(self):
        self.pkg.is_active = False
        self.pkg.save()
        r = self.draft()
        self.assertEqual(r.status_code, 400)
        self.assertIn("archived", r.data["items"][0])
        self.pkg.is_active = True
        self.pkg.save()
        self.assertIn("discount_reason", self.draft(discount="1000").data)
        self.assertIn("discount", self.draft(discount="999999", discount_reason="x").data)
        self.assertIn("expiry", self.draft(expiry="2000-01-01").data)
        r = self.api.post("/api/quotations/", {"enquiry": self.enquiry.id, "items": [{"description": "Thing"}]}, format="json")
        self.assertIn("price", r.data["items"][0])
        self.assertEqual(self.draft().status_code, 201)
        self.assertIn("still a draft", self.draft().data["enquiry"][0])  # one draft at a time

    def test_send_revise_and_respond(self):
        from apps.notifications.models import Notification
        v1 = self.draft().data
        r = self.api.post(f"/api/quotations/{v1['id']}/send/")
        self.assertEqual(r.data["status"], "sent")
        self.enquiry.refresh_from_db()
        self.assertEqual(self.enquiry.status, "quoted")
        ready = Notification.objects.get(user=self.client_user)
        self.assertIn("is ready", ready.message)
        self.assertEqual((ready.title, ready.kind, ready.link), ("Quotation ready", "quotation_ready", "/client/quotations"))
        self.assertEqual(self.api.patch(f"/api/quotations/{v1['id']}/", {"notes": "x"}, format="json").status_code, 409)
        self.assertEqual(self.api.delete(f"/api/quotations/{v1['id']}/").status_code, 409)

        v2 = self.api.post(f"/api/quotations/{v1['id']}/revise/").data
        self.assertEqual((v2["version"], v2["status"], v2["total"]), (2, "draft", v1["total"]))
        self.assertEqual(self.api.post(f"/api/quotations/{v1['id']}/revise/").data["draft_id"], v2["id"])
        self.api.post(f"/api/quotations/{v2['id']}/send/")
        versions = self.api.get(f"/api/quotations/{v2['id']}/").data["versions"]
        self.assertEqual([(v["version"], v["status"]) for v in versions], [(2, "sent"), (1, "superseded")])

        self.assertEqual(self.api.post(f"/api/quotations/{v2['id']}/respond/", {"response": "maybe"}, format="json").status_code, 400)
        r = self.api.post(f"/api/quotations/{v2['id']}/respond/", {"response": "accepted"}, format="json")
        self.assertEqual(r.data["status"], "accepted")
        self.enquiry.refresh_from_db()
        self.assertEqual(self.enquiry.status, "accepted")
        self.assertEqual(self.api.post(f"/api/quotations/{v2['id']}/revise/").status_code, 409)
        self.assertTrue(self.api.get(f"/api/enquiries/{self.enquiry.id}/").data["history"])  # quotation steps show there

    def test_rejected_goes_back_to_review(self):
        q = self.draft().data
        self.api.post(f"/api/quotations/{q['id']}/send/")
        self.api.post(f"/api/quotations/{q['id']}/respond/", {"response": "rejected"}, format="json")
        self.enquiry.refresh_from_db()
        self.assertEqual(self.enquiry.status, "in_review")
        self.assertEqual(self.api.post(f"/api/quotations/{q['id']}/revise/").status_code, 201)

    def test_manager_big_discount_needs_owner_approval(self):
        manager = as_user(make("dilani", "manager"))
        q = self.draft(manager, discount="100000", discount_reason="Big client").data
        r = manager.post(f"/api/quotations/{q['id']}/send/")
        self.assertEqual(r.data["status"], "pending_approval")
        self.assertEqual(manager.post(f"/api/quotations/{q['id']}/approve/").status_code, 403)
        self.assertEqual(self.api.post(f"/api/quotations/{q['id']}/approve/").data["status"], "sent")
        self.assertEqual(as_user(self.client_user).get("/api/quotations/").status_code, 403)

    def test_owner_discount_sends_straight_away(self):
        q = self.draft(discount="100000", discount_reason="Launch offer").data
        self.assertEqual(self.api.post(f"/api/quotations/{q['id']}/send/").data["status"], "sent")

    def test_list_filters(self):
        q = self.draft().data
        self.assertEqual([x["id"] for x in self.api.get("/api/quotations/?status=draft").data], [q["id"]])
        self.assertEqual(self.api.get("/api/quotations/?status=sent").data, [])
        self.assertEqual(len(self.api.get(f"/api/quotations/?search=%23{self.enquiry.id}").data), 1)


class StaffEnquiryTests(TestCase):
    """Quoting a client directly: the owner records the request, then builds the quotation on it."""

    def setUp(self):
        from datetime import timedelta
        from django.utils import timezone
        self.owner = make("nimal", "owner")
        self.api = as_user(self.owner)
        self.package = Package.objects.create(name="Basic Photo Shoot", service_type="Photography", base_price=50000)
        self.soon = (timezone.localdate() + timedelta(days=30)).isoformat()
        self.past = (timezone.localdate() - timedelta(days=1)).isoformat()

    def test_new_client_then_quotation(self):
        body = {"new_client": {"client_type": "individual", "first_name": "Kasun", "last_name": "Perera",
                               "email": "Kasun@Example.com", "phone": "077 123 4567"},
                "service_type": "Photography", "event_date": self.soon, "budget": "60000", "details": "Engagement shoot"}
        r = self.api.post("/api/enquiries/", body, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data["source"], r.data["status"], r.data["client"]["name"]), ("staff", "in_review", "Kasun Perera"))
        user = User.objects.get(email="kasun@example.com")
        self.assertEqual((user.role, user.has_usable_password(), user.username), ("client", False, "kasun"))
        self.assertTrue(AuditLog.objects.filter(action__contains="taken by staff").exists())

        q = self.api.post("/api/quotations/", {"enquiry": r.data["id"], "items": [{"package": self.package.id, "quantity": 1}]},
                          format="json")
        self.assertEqual(q.status_code, 201, q.data)
        self.assertEqual(q.data["status"], "draft")

        # the same email again is refused; pick the existing client instead
        again = self.api.post("/api/enquiries/", body, format="json")
        self.assertEqual(again.status_code, 400)
        self.assertIn("email", str(again.data))

    def test_existing_client_and_client_list(self):
        Client.objects.create(client_type="company", company_name="Acme Ltd")
        acme = self.api.get("/api/enquiries/clients/").data[0]
        self.assertEqual(acme["name"], "Acme Ltd")
        r = self.api.post("/api/enquiries/", {"client": acme["id"], "service_type": "Videography"}, format="json")
        self.assertEqual((r.status_code, r.data["client"]["name"]), (201, "Acme Ltd"))

    def test_validation_and_permissions(self):
        c = Client.objects.create(client_type="company", company_name="Acme Ltd")
        bad = [{"service_type": "Photography"},                                      # no client
               {"client": c.id, "new_client": {"first_name": "A", "email": "a@b.lk"}, "service_type": "Photography"},
               {"client": c.id, "service_type": "Weddings"},                         # unknown service
               {"client": c.id, "service_type": "Photography", "event_date": self.past},
               {"new_client": {"client_type": "company", "first_name": "A", "email": "a@b.lk"}, "service_type": "Photography"}]
        for body in bad:
            self.assertEqual(self.api.post("/api/enquiries/", body, format="json").status_code, 400, body)
        manager = as_user(make("dilani", "manager"))
        self.assertEqual(manager.get("/api/enquiries/clients/").status_code, 200)
        self.assertEqual(manager.post("/api/enquiries/", {"client": c.id, "service_type": "Photography"}, format="json").status_code, 403)
        self.assertEqual(as_user(make("cli", "client")).get("/api/enquiries/clients/").status_code, 403)
