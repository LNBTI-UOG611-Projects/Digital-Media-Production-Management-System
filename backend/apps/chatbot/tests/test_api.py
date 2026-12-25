from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.assignments.models import Assignment
from apps.chatbot.models import ChatMessage, ChatSession
from apps.chatbot.services import llm
from apps.chatbot.services.access import hash_token
from apps.chatbot.throttles import ChatMessageThrottle
from apps.clients.models import Client, ClientContact
from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.finance.models import Invoice, Payment
from apps.notifications.models import Notification
from apps.projects.models import Project, ProjectRole
from apps.sales.models import AddOn, Enquiry, Package

from .helpers import make, seed_faqs

SESSIONS = "/api/chat/sessions/"


class ChatApiTestCase(TestCase):
    """Two clients with their own projects, invoices and files; a freelancer on my project; live packages."""

    @classmethod
    def setUpTestData(cls):
        seed_faqs()
        cls.manager = make("dilani", "manager")
        cls.freelancer = make("ruwanfree", "freelancer", first_name="Ruwan", last_name="Freelance")
        cls.me = make("ceylontea", "client", first_name="Amal")
        cls.my_co = Client.objects.create(client_type="company", company_name="Ceylon Tea")
        ClientContact.objects.create(client=cls.my_co, user=cls.me)
        cls.other = make("othercorp", "client")
        cls.other_co = Client.objects.create(client_type="company", company_name="Other Corp")
        ClientContact.objects.create(client=cls.other_co, user=cls.other)

        cls.basic = Package.objects.create(name="Basic Photo Shoot", service_type="Photography", base_price=Decimal("50000"), revision_limit=2)
        cls.event = Package.objects.create(name="Event Coverage", service_type="Videography", base_price=Decimal("120000"),
                                           revision_limit=2, description="Full-day event filming.")
        Package.objects.create(name="Old Package", service_type="Photography", base_price=Decimal("1"), is_active=False)
        Package.objects.create(name="Deleted Package", service_type="Photography", base_price=Decimal("2"), deleted_at=timezone.now())
        AddOn.objects.create(name="Drone footage", price=Decimal("40000"))
        AddOn.objects.create(name="Hidden add-on", price=Decimal("1"), is_active=False)

        cls.my_project = Project.objects.create(client=cls.my_co, title="Spring TVC", stage="post_production")
        cls.other_project = Project.objects.create(client=cls.other_co, title="Secret Launch", stage="review")
        role = ProjectRole.objects.create(project=cls.my_project, role_type="Videographer")
        now = timezone.now()
        Assignment.objects.create(project_role=role, user=cls.freelancer, from_time=now, to_time=now + timedelta(hours=3))

        cls.my_invoice = Invoice.objects.create(project=cls.my_project, type="deposit", amount=Decimal("60000"))
        Payment.objects.create(invoice=cls.my_invoice, amount=Decimal("10000"), method="bank", verified=True)
        Invoice.objects.create(project=cls.other_project, type="deposit", amount=Decimal("999000"))

        spot = Deliverable.objects.create(project=cls.my_project, name="30s spot", type="video", status="in_review")
        DeliverableVersion.objects.create(deliverable=spot, submitted_by=cls.manager, version_no=1,
                                          proof_link="https://x.io/proof", final_link="https://x.io/FINAL", visibility="client_visible")
        Deliverable.objects.create(project=cls.other_project, name="Their teaser", type="video", status="approved")

    def setUp(self):
        cache.clear()  # throttling counts live in the cache
        self.api = APIClient()

    # helpers
    def start_guest(self, api=None):
        api = api or self.api
        res = api.post(SESSIONS, {}, format="json")
        self.assertEqual(res.status_code, 201)
        return res.json()

    def start_as(self, user):
        api = APIClient()
        api.force_authenticate(user)
        res = api.post(SESSIONS, {}, format="json")
        self.assertEqual(res.status_code, 201)
        return api, res.json()

    def say(self, session, text, *, api=None, token=None):
        api = api or self.api
        headers = {"HTTP_X_CHAT_TOKEN": token} if token else {}
        return api.post(f"{SESSIONS}{session}/messages/", {"text": text}, format="json", **headers)

    def guest_say(self, guest, text):
        return self.say(guest["id"], text, token=guest["guest_token"])


class SessionTests(ChatApiTestCase):
    def test_guest_session_gets_a_token_and_welcome(self):
        body = self.start_guest()
        self.assertTrue(body["guest_token"])
        self.assertEqual(body["status"], "open")
        self.assertIn("Packages and prices", body["welcome"]["quick_replies"])
        session = ChatSession.objects.get(pk=body["id"])
        self.assertIsNone(session.user)
        self.assertEqual(session.guest_token, hash_token(body["guest_token"]))  # only the hash is stored
        self.assertEqual(session.messages.get().sender, "bot")

    def test_client_session_has_no_token_and_is_linked_to_the_client(self):
        _, body = self.start_as(self.me)
        self.assertNotIn("guest_token", body)
        session = ChatSession.objects.get(pk=body["id"])
        self.assertEqual((session.user, session.client), (self.me, self.my_co))
        self.assertIn("My project status", body["welcome"]["quick_replies"])

    def test_history(self):
        guest = self.start_guest()
        self.guest_say(guest, "hello")
        res = self.api.get(f"{SESSIONS}{guest['id']}/", HTTP_X_CHAT_TOKEN=guest["guest_token"])
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual([m["sender"] for m in body["messages"]], ["bot", "user", "bot"])
        self.assertEqual(set(body) >= {"started_at", "last_activity", "status"}, True)
        self.assertTrue(body["messages"][0]["quick_replies"])

    def test_older_client_portal_rows_read_as_user(self):
        _, body = self.start_as(self.me)
        ChatMessage.objects.create(session_id=body["id"], sender="client", message_text="old")
        api = APIClient()
        api.force_authenticate(self.me)
        senders = [m["sender"] for m in api.get(f"{SESSIONS}{body['id']}/").json()["messages"]]
        self.assertEqual(senders[-1], "user")


class PermissionTests(ChatApiTestCase):
    def test_guest_needs_the_right_token(self):
        guest = self.start_guest()
        url = f"{SESSIONS}{guest['id']}/"
        self.assertEqual(self.api.get(url).status_code, 404)
        self.assertEqual(self.api.get(url, HTTP_X_CHAT_TOKEN="wrong").status_code, 404)
        self.assertEqual(self.say(guest["id"], "hi").status_code, 404)

    def test_guest_cannot_read_another_guests_session(self):
        mine, theirs = self.start_guest(), self.start_guest(APIClient())
        res = self.api.get(f"{SESSIONS}{theirs['id']}/", HTTP_X_CHAT_TOKEN=mine["guest_token"])
        self.assertEqual(res.status_code, 404)
        self.assertEqual(self.say(theirs["id"], "hi", token=mine["guest_token"]).status_code, 404)

    def test_guest_cannot_read_a_clients_session(self):
        _, theirs = self.start_as(self.other)
        guest = self.start_guest()
        self.assertEqual(self.api.get(f"{SESSIONS}{theirs['id']}/", HTTP_X_CHAT_TOKEN=guest["guest_token"]).status_code, 404)

    def test_client_cannot_read_another_clients_session(self):
        _, theirs = self.start_as(self.other)
        api, _ = self.start_as(self.me)
        self.assertEqual(api.get(f"{SESSIONS}{theirs['id']}/").status_code, 404)
        self.assertEqual(self.say(theirs["id"], "hi", api=api).status_code, 404)

    def test_guest_who_logs_in_takes_over_their_session(self):
        guest = self.start_guest()
        api = APIClient()
        api.force_authenticate(self.me)
        self.assertEqual(self.say(guest["id"], "hello", api=api, token=guest["guest_token"]).status_code, 201)
        session = ChatSession.objects.get(pk=guest["id"])
        self.assertEqual((session.user, session.client, session.guest_token), (self.me, self.my_co, None))
        self.assertEqual(self.guest_say(guest, "hi").status_code, 404)  # the token no longer works

    def test_deactivated_client_gets_no_personal_data(self):
        api, body = self.start_as(self.me)
        self.me.status = "inactive"
        self.me.save(update_fields=["status"])
        try:
            res = self.say(body["id"], "what is my balance?", api=api)
            self.assertEqual(res.status_code, 404)  # the session is no longer theirs to use
        finally:
            self.me.status = "active"
            self.me.save(update_fields=["status"])


class PersonalDataTests(ChatApiTestCase):
    def test_guest_is_asked_to_log_in_for_personal_questions(self):
        guest = self.start_guest()
        for text in ("What's the status of my project?", "What is my balance?", "Where are my photos?"):
            reply = self.guest_say(guest, text).json()["reply"]
            self.assertIn("log in", reply["text"].lower())
            self.assertIn({"label": "Log in", "href": "/login"}, reply["links"])
            self.assertNotIn("Spring TVC", reply["text"])
            self.assertNotIn("Secret Launch", reply["text"])

    def test_staff_get_no_client_lookups(self):
        api, body = self.start_as(self.freelancer)
        reply = self.say(body["id"], "What is my balance?", api=api).json()["reply"]
        self.assertIn("client accounts", reply["text"])
        self.assertNotIn("LKR", reply["text"])

    def test_client_sees_only_their_projects(self):
        api, body = self.start_as(self.me)
        reply = self.say(body["id"], "What's the status of my project?", api=api).json()["reply"]
        self.assertEqual(reply["intent"], "project_status")
        self.assertIn("Spring TVC: being edited", reply["text"])
        self.assertNotIn("Secret Launch", reply["text"])

    def test_client_balance_counts_only_their_verified_payments(self):
        api, body = self.start_as(self.me)
        reply = self.say(body["id"], "how much do I owe", api=api).json()["reply"]
        self.assertIn("LKR 50,000", reply["text"])
        self.assertNotIn("999,000", reply["text"])
        self.assertIn({"label": f"Invoice #{self.my_invoice.pk}", "href": f"/client/invoices/{self.my_invoice.pk}"}, reply["links"])

    def test_deliverables_never_leak_final_links_or_other_clients(self):
        api, body = self.start_as(self.me)
        reply = self.say(body["id"], "Where are my photos?", api=api).json()["reply"]
        self.assertIn("30s spot (Spring TVC): a proof is ready", reply["text"])
        self.assertNotIn("FINAL", reply["text"])
        self.assertNotIn("Their teaser", reply["text"])
        self.assertIn("unlock once", reply["text"])

    def test_freelancer_names_never_appear(self):
        api, body = self.start_as(self.me)
        for text in ("What's the status of my project?", "Where are my photos?", "who is on my project?",
                     "Who will be the presenter for our event?"):
            reply = self.say(body["id"], text, api=api).json()["reply"]
            self.assertNotIn("Ruwan", reply["text"])
            self.assertNotIn("ruwanfree", reply["text"])


class PackageTests(ChatApiTestCase):
    def test_lists_only_live_packages(self):
        guest = self.start_guest()
        reply = self.guest_say(guest, "Packages and prices").json()["reply"]
        self.assertEqual(reply["intent"], "packages_pricing")
        self.assertIn("Basic Photo Shoot (Photography): from LKR 50,000", reply["text"])
        self.assertIn("Event Coverage", reply["text"])
        self.assertNotIn("Old Package", reply["text"])
        self.assertNotIn("Deleted Package", reply["text"])
        self.assertIn("studio will confirm", reply["text"].lower())

    def test_compare_two_packages(self):
        guest = self.start_guest()
        reply = self.guest_say(guest, "Compare basic photo shoot and event coverage").json()["reply"]
        self.assertIn("Here is how Basic Photo Shoot and Event Coverage compare", reply["text"])
        self.assertIn("Event Coverage starts LKR 70,000 higher", reply["text"])
        self.assertIn("Full-day event filming.", reply["text"])

    def test_compare_without_names_asks_which(self):
        guest = self.start_guest()
        reply = self.guest_say(guest, "Compare two packages").json()["reply"]
        self.assertIn("Which two packages", reply["text"])

    def test_service_filter_and_addons(self):
        guest = self.start_guest()
        photo = self.guest_say(guest, "what are your photography prices?").json()["reply"]["text"]
        self.assertIn("Basic Photo Shoot", photo)
        self.assertNotIn("Event Coverage", photo)
        addons = self.guest_say(guest, "what add-ons do you have").json()["reply"]["text"]
        self.assertIn("Drone footage: LKR 40,000", addons)
        self.assertNotIn("Hidden add-on", addons)


class AvailabilityTests(ChatApiTestCase):
    def test_answer_is_indicative_and_never_confirms(self):
        day = timezone.localdate() + timedelta(days=30)
        guest = self.start_guest()
        reply = self.guest_say(guest, f"Are you available on {day.isoformat()}?").json()["reply"]
        self.assertTrue(reply["text"].startswith("Indicative only:"))
        self.assertIn("looks open", reply["text"])
        self.assertIn("cannot confirm a booking", reply["text"])

    def test_busy_day_counts_bookings_without_naming_them(self):
        day = timezone.localdate() + timedelta(days=30)
        for i in range(3):
            Project.objects.create(client=self.other_co, title=f"Busy {i}", stage="confirmed", start_date=day, end_date=day)
        guest = self.start_guest()
        text = self.guest_say(guest, f"is {day:%d/%m/%Y} free").json()["reply"]["text"]
        self.assertIn("looks busy", text)
        self.assertNotIn("Busy 0", text)

    def test_asks_for_a_date_then_answers(self):
        guest = self.start_guest()
        first = self.guest_say(guest, "Check a date").json()["reply"]
        self.assertIn("Which date", first["text"])
        day = timezone.localdate() + timedelta(days=40)
        second = self.guest_say(guest, f"{day.day} {day:%B %Y}").json()["reply"]
        self.assertIn("Indicative only", second["text"])
        self.assertIsNone(ChatSession.objects.get(pk=guest["id"]).flow)


class EnquiryFlowTests(ChatApiTestCase):
    def test_guest_enquiry_goes_to_the_team_and_books_nothing(self):
        guest = self.start_guest()
        day = timezone.localdate() + timedelta(days=60)
        self.assertIn("Which service", self.guest_say(guest, "I want to book a shoot").json()["reply"]["text"])
        self.assertIn("What date", self.guest_say(guest, "Photography").json()["reply"]["text"])
        self.assertIn("couldn't read a date", self.guest_say(guest, "whenever").json()["reply"]["text"])
        self.assertIn("Tell me a little", self.guest_say(guest, day.isoformat()).json()["reply"]["text"])
        self.assertIn("reach you", self.guest_say(guest, "Wedding in Galle").json()["reply"]["text"])
        self.assertIn("couldn't find", self.guest_say(guest, "Nimal").json()["reply"]["text"])
        done = self.guest_say(guest, "Nimal, nimal@example.com").json()["reply"]
        self.assertIn("passed your enquiry", done["text"])
        self.assertIn("cannot confirm a booking", done["text"])
        self.assertEqual(Enquiry.objects.count(), 0)  # a guest has no client account
        note = Notification.objects.get(user=self.manager, kind="chat_enquiry")
        self.assertIn("nimal@example.com", note.message)
        self.assertIn("Wedding in Galle", note.message)

    def test_client_enquiry_creates_a_new_enquiry(self):
        api, body = self.start_as(self.me)
        day = timezone.localdate() + timedelta(days=60)
        first = self.say(body["id"], f"Can I book a videography shoot on {day.isoformat()}?", api=api).json()["reply"]
        self.assertIn("Tell me a little", first["text"])  # service and date were already in the message
        done = self.say(body["id"], "skip", api=api).json()["reply"]
        enquiry = Enquiry.objects.get(client=self.my_co)
        self.assertEqual((enquiry.source, enquiry.status, enquiry.service_type, enquiry.event_date),
                         ("chatbot", "new", "Videography", day))
        self.assertIn(f"#{enquiry.pk}", done["text"])
        self.assertTrue(Notification.objects.filter(user=self.manager, kind="enquiry").exists())

    def test_cancel_leaves_the_flow(self):
        guest = self.start_guest()
        self.guest_say(guest, "Start an enquiry")
        reply = self.guest_say(guest, "Cancel").json()["reply"]
        self.assertIn("stopped", reply["text"])
        self.assertIsNone(ChatSession.objects.get(pk=guest["id"]).flow)


class SafetyTests(ChatApiTestCase):
    def test_fallback_after_two_misses_offers_a_person(self):
        guest = self.start_guest()
        first = self.guest_say(guest, "Can I bring my dog to the shoot?").json()["reply"]
        self.assertEqual(first["intent"], "unknown")
        self.assertFalse(first["handover_suggested"])
        self.assertIn("not sure", first["text"])
        second = self.guest_say(guest, "What's the weather like on Mars?").json()["reply"]
        self.assertEqual(second["intent"], "unknown")
        self.assertTrue(second["handover_suggested"])
        self.assertIn("don't want to guess", second["text"])
        self.assertIn("Talk to a person", second["quick_replies"])

    def test_an_answer_resets_the_miss_count(self):
        guest = self.start_guest()
        self.guest_say(guest, "asdfgh qwerty")
        self.guest_say(guest, "How do I pay?")
        reply = self.guest_say(guest, "asdfgh qwerty").json()["reply"]
        self.assertFalse(reply["handover_suggested"])

    def test_unknown_never_returns_an_faq_answer(self):
        guest = self.start_guest()
        reply = self.guest_say(guest, "Do you sell cameras?").json()["reply"]
        self.assertEqual(reply["intent"], "unknown")
        self.assertIsNone(ChatMessage.objects.filter(session_id=guest["id"], sender="bot").last().faq)

    def test_faq_answer_carries_confidence(self):
        guest = self.start_guest()
        reply = self.guest_say(guest, "Is a deposit required?").json()["reply"]
        self.assertEqual(reply["intent"], "faq")
        self.assertIn("deposit invoice", reply["text"])
        self.assertGreaterEqual(reply["confidence"], 0.25)

    def test_llm_hook_is_used_only_when_nothing_matched(self):
        guest = self.start_guest()
        with mock.patch.object(llm, "generate_reply", return_value="From the model") as hook:
            self.guest_say(guest, "How do I pay?")
            hook.assert_not_called()
            reply = self.guest_say(guest, "Do you sell cameras?").json()["reply"]
        self.assertEqual(reply["text"], "From the model")

    def test_handover_tells_the_team_and_silences_the_bot(self):
        guest = self.start_guest()
        res = self.guest_say(guest, "Talk to a person").json()
        self.assertEqual(res["session"]["status"], "handed_over")
        self.assertTrue(res["reply"]["handover_suggested"])
        self.assertEqual(Notification.objects.filter(user=self.manager, kind="chat_handover").count(), 1)
        later = self.guest_say(guest, "my number is 0771234567").json()
        self.assertIsNone(later["reply"])
        self.assertEqual(ChatMessage.objects.filter(session_id=guest["id"]).last().message_text, "my number is 0771234567")

    def test_closed_session_refuses_messages(self):
        guest = self.start_guest()
        ChatSession.objects.filter(pk=guest["id"]).update(status="closed")
        res = self.guest_say(guest, "hello")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json(), {"detail": "This chat has ended. Please start a new one."})


class InputAndThrottleTests(ChatApiTestCase):
    def test_message_length_is_capped(self):
        guest = self.start_guest()
        res = self.guest_say(guest, "a" * 1001)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json(), {"text": ["Keep messages to 1000 characters or fewer."]})
        self.assertEqual(self.guest_say(guest, "a" * 1000).status_code, 201)

    def test_blank_message_is_refused(self):
        guest = self.start_guest()
        res = self.guest_say(guest, "   ")
        self.assertEqual(res.status_code, 400)
        self.assertIn("text", res.json())

    def test_messages_are_throttled_per_session(self):
        guest = self.start_guest()
        with mock.patch.object(ChatMessageThrottle, "THROTTLE_RATES", {"chat_message": "3/min"}):
            codes = [self.guest_say(guest, "hello").status_code for _ in range(4)]
            self.assertEqual(codes, [201, 201, 201, 429])
            other = self.start_guest()
            self.assertEqual(self.guest_say(other, "hello").status_code, 201)  # a different session has its own count

    def test_session_creation_is_throttled(self):
        from apps.chatbot.throttles import ChatSessionThrottle
        with mock.patch.object(ChatSessionThrottle, "THROTTLE_RATES", {"chat_session": "2/hour"}):
            codes = [self.api.post(SESSIONS, {}, format="json").status_code for _ in range(3)]
        self.assertEqual(codes, [201, 201, 429])


class FeedbackTests(ChatApiTestCase):
    def test_feedback_on_a_bot_reply(self):
        guest = self.start_guest()
        reply = self.guest_say(guest, "How do I pay?").json()["reply"]
        url = f"/api/chat/messages/{reply['message_id']}/feedback/"
        res = self.api.post(url, {"feedback": "up"}, format="json", HTTP_X_CHAT_TOKEN=guest["guest_token"])
        self.assertEqual(res.json(), {"id": reply["message_id"], "feedback": "up"})
        self.assertEqual(ChatMessage.objects.get(pk=reply["message_id"]).feedback, "up")
        bad = self.api.post(url, {"feedback": "meh"}, format="json", HTTP_X_CHAT_TOKEN=guest["guest_token"])
        self.assertEqual(bad.status_code, 400)

    def test_feedback_needs_access_and_a_bot_message(self):
        guest = self.start_guest()
        reply = self.guest_say(guest, "How do I pay?").json()["reply"]
        url = f"/api/chat/messages/{reply['message_id']}/feedback/"
        self.assertEqual(self.api.post(url, {"feedback": "down"}, format="json").status_code, 404)
        other = self.start_guest(APIClient())
        self.assertEqual(self.api.post(url, {"feedback": "down"}, format="json",
                                       HTTP_X_CHAT_TOKEN=other["guest_token"]).status_code, 404)
        mine = ChatMessage.objects.filter(session_id=guest["id"], sender="user").first()
        res = self.api.post(f"/api/chat/messages/{mine.pk}/feedback/", {"feedback": "up"}, format="json",
                            HTTP_X_CHAT_TOKEN=guest["guest_token"])
        self.assertEqual(res.status_code, 400)
