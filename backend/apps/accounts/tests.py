from django.test import TestCase
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.clients.models import Client, ClientContact
from core.permissions import IsManager, IsOwnerOrManager, IsStaffMember, roles


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="Lova@1234", role=role, **kw)


class LoginTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        make("dilani", "manager", first_name="Dilani", last_name="Fernando")

    def login(self, identifier, password="Lova@1234"):
        return self.api.post("/api/auth/token/", {"username": identifier, "password": password}, format="json")

    def test_login_with_username(self):
        r = self.login("dilani")
        self.assertEqual(r.status_code, 200)
        self.assertIn("access", r.data)
        self.assertIn("refresh", r.data)
        self.assertEqual(r.data["user"]["role"], "manager")

    def test_login_is_not_case_sensitive_and_accepts_email(self):
        self.assertEqual(self.login("DILANI").status_code, 200)
        self.assertEqual(self.login("Dilani@Lova.lk").status_code, 200)

    def test_wrong_password_is_rejected(self):
        self.assertEqual(self.login("dilani", "nope").status_code, 401)
        self.assertEqual(self.login("nobody").status_code, 401)

    def test_suspended_account_cannot_sign_in(self):
        make("sam", "employee", status="suspended")
        self.assertEqual(self.login("sam").status_code, 401)

    def test_me_returns_role_and_name(self):
        token = self.login("dilani").data["access"]
        r = self.api.get("/api/auth/me/", HTTP_AUTHORIZATION=f"Bearer {token}")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data["role"], r.data["first_name"], r.data["last_name"]), ("manager", "Dilani", "Fernando"))

    def test_me_needs_a_token(self):
        self.assertEqual(self.api.get("/api/auth/me/").status_code, 401)

    def test_me_patch_changes_only_allowed_fields(self):
        token = self.login("dilani").data["access"]
        r = self.api.patch("/api/auth/me/", {"phone": "0771234567", "role": "owner"}, format="json", HTTP_AUTHORIZATION=f"Bearer {token}")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["phone"], "0771234567")
        self.assertEqual(r.data["role"], "manager")  # cannot promote yourself


class ProfileAndPasswordTests(TestCase):
    def setUp(self):
        self.user = make("dilani", "manager", first_name="Dilani", last_name="Fernando")
        self.api = APIClient()
        self.api.force_authenticate(self.user)

    def change(self, current, new):
        return self.api.post("/api/auth/change-password/", {"current_password": current, "new_password": new}, format="json")

    def test_me_patch_name_and_phone_are_trimmed_and_checked(self):
        r = self.api.patch("/api/auth/me/", {"first_name": "  Dil ", "last_name": " F ", "phone": "+94 77 123 4567"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data["first_name"], r.data["last_name"], r.data["phone"]), ("Dil", "F", "+94 77 123 4567"))
        self.assertIn("first_name", self.api.patch("/api/auth/me/", {"first_name": "   "}, format="json").data)
        self.assertIn("phone", self.api.patch("/api/auth/me/", {"phone": "call me"}, format="json").data)

    def test_change_password(self):
        r = self.change("Lova@1234", "Brighter-Sunset-42")
        self.assertEqual(r.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("Brighter-Sunset-42"))
        self.assertEqual(APIClient().post("/api/auth/token/", {"username": "dilani", "password": "Brighter-Sunset-42"}, format="json").status_code, 200)

    def test_wrong_current_password_is_refused(self):
        r = self.change("wrong", "Brighter-Sunset-42")
        self.assertEqual(r.status_code, 400)
        self.assertIn("current_password", r.data)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("Lova@1234"))

    def test_weak_or_unchanged_new_password_is_refused(self):
        for new in ("123", "password", "Lova@1234"):
            with self.subTest(new=new):
                r = self.change("Lova@1234", new)
                self.assertEqual(r.status_code, 400)
                self.assertIn("new_password", r.data)

    def test_needs_sign_in_and_both_fields(self):
        self.assertEqual(APIClient().post("/api/auth/change-password/", {}, format="json").status_code, 401)
        r = self.api.post("/api/auth/change-password/", {}, format="json")
        self.assertEqual(set(r.data), {"current_password", "new_password"})


class RegisterTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.data = {"client_type": "individual", "first_name": "Nethmi", "last_name": "R", "company_name": "",
                     "email": "n@example.com", "phone": "", "username": "nethmi", "password": "Str0ng-Pass!9"}

    def post(self, **over):
        return self.api.post("/api/auth/register/", {**self.data, **over}, format="json")

    def test_individual_registration_creates_user_client_and_contact(self):
        r = self.post()
        self.assertEqual(r.status_code, 201)
        user = User.objects.get(username="nethmi")
        self.assertEqual(user.role, "client")
        client = ClientContact.objects.get(user=user).client
        self.assertEqual((client.client_type, client.company_name), ("individual", ""))
        self.assertEqual(self.api.post("/api/auth/token/", {"username": "nethmi", "password": "Str0ng-Pass!9"}, format="json").status_code, 200)

    def test_company_registration_needs_a_company_name(self):
        r = self.post(client_type="company")
        self.assertEqual(r.status_code, 400)
        self.assertIn("company_name", r.data)
        ok = self.post(client_type="company", company_name="Demo Co")
        self.assertEqual(ok.status_code, 201)
        self.assertEqual(Client.objects.get(company_name="Demo Co").client_type, "company")

    def test_duplicates_and_weak_passwords_return_field_errors(self):
        self.post()
        r = self.post(email="other@example.com")
        self.assertIn("username", r.data)
        r = self.post(username="other")
        self.assertIn("email", r.data)
        r = self.post(username="third", email="third@example.com", password="12345678")
        self.assertIn("password", r.data)
        self.assertEqual(Client.objects.count(), 1)  # nothing half-created


class PermissionTests(TestCase):
    def check(self, permission, user):
        class V(APIView):
            permission_classes = [permission]

            def get(self, request):
                return Response("ok")

        request = APIRequestFactory().get("/x")
        if user:
            force_authenticate(request, user=user)
        return V.as_view()(request).status_code

    def test_role_classes(self):
        mgr, emp, cli = make("m", "manager"), make("e", "employee"), make("c", "client")
        self.assertEqual(self.check(IsManager, mgr), 200)
        self.assertEqual(self.check(IsManager, emp), 403)
        self.assertEqual(self.check(IsOwnerOrManager, mgr), 200)
        self.assertEqual(self.check(IsStaffMember, emp), 200)
        self.assertEqual(self.check(IsStaffMember, cli), 403)
        self.assertEqual(self.check(roles("client", "freelancer"), cli), 200)
        self.assertEqual(self.check(IsManager, None), 401)


class ChangeEmailTests(TestCase):
    def setUp(self):
        from django.core import mail
        self.mail = mail
        self.api = APIClient()
        self.user = make("dilani", "manager", first_name="Dilani")
        self.api.force_authenticate(self.user)

    def ask(self, new_email="new@example.com", password="Lova@1234"):
        return self.api.post("/api/auth/me/email/", {"new_email": new_email, "current_password": password}, format="json")

    def token_from_mail(self):
        import re
        return re.search(r"token=(\S+)", self.mail.outbox[-1].body).group(1)

    def verify(self, token):
        return APIClient().post("/api/auth/verify-email/", {"token": token}, format="json")

    def test_link_goes_to_new_address_and_changes_email_only_when_opened(self):
        r = self.ask("New@Example.com")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["pending_email"], "new@example.com")
        self.assertEqual(self.mail.outbox[-1].to, ["new@example.com"])
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "dilani@lova.lk")

        r = self.verify(self.token_from_mail())
        self.assertEqual(r.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "new@example.com")
        self.assertEqual(self.mail.outbox[-1].to, ["dilani@lova.lk"])  # the old address is told

    def test_link_works_once(self):
        self.ask()
        token = self.token_from_mail()
        self.assertEqual(self.verify(token).status_code, 200)
        self.assertEqual(self.verify(token).status_code, 400)

    def test_wrong_password_taken_or_same_email_rejected(self):
        make("other", "employee")
        self.assertIn("current_password", self.ask(password="nope").data)
        self.assertIn("new_email", self.ask("OTHER@lova.lk").data)
        self.assertIn("new_email", self.ask("dilani@lova.lk").data)
        self.assertEqual(len(self.mail.outbox), 0)

    def test_tampered_or_expired_link_rejected(self):
        from unittest import mock
        self.ask()
        token = self.token_from_mail()
        self.assertEqual(self.verify(token[:-2] + "xx").status_code, 400)
        with mock.patch("apps.accounts.email_change.EMAIL_CHANGE_MAX_AGE", -1):
            r = self.verify(token)
        self.assertEqual(r.status_code, 400)
        self.assertIn("expired", r.data["detail"])

    def test_address_taken_before_link_opened(self):
        self.ask()
        User.objects.filter(pk=make("late", "client").pk).update(email="new@example.com")
        self.assertEqual(self.verify(self.token_from_mail()).status_code, 400)

    def test_requires_sign_in(self):
        r = APIClient().post("/api/auth/me/email/", {"new_email": "x@example.com", "current_password": "Lova@1234"}, format="json")
        self.assertEqual(r.status_code, 401)


class FreelancerRegisterTests(TestCase):
    URL = "/api/auth/register/freelancer/"

    def setUp(self):
        from apps.accounts.models import Skill
        self.api = APIClient()
        for name in ("Photography", "Videography"):
            Skill.objects.create(name=name)
        self.manager = User.objects.create_user(username="mgr", password="x", role="manager")
        self.data = {"first_name": "Kasun", "last_name": "P", "email": "k@example.com", "phone": "+94 77 123 4567",
                     "username": "kasun", "password": "Str0ng-Pass!9", "location": "Colombo", "day_rate": "20000",
                     "skills": [{"name": "photography", "level": 4}, {"name": "Videography", "level": 2}],
                     "portfolio": ["https://example.com/work"]}

    def post(self, **over):
        return self.api.post(self.URL, {**self.data, **over}, format="json")

    def test_get_lists_the_skills(self):
        self.assertEqual(self.api.get(self.URL).data, {"skills": ["Photography", "Videography"]})

    def test_creates_an_applicant_with_unverified_skills_and_portfolio(self):
        from apps.accounts.models import UserSkill
        from apps.freelancers.models import FreelancerProfile
        from apps.notifications.models import Notification
        r = self.post()
        self.assertEqual(r.status_code, 201)
        user = User.objects.get(username="kasun")
        self.assertEqual(user.role, "freelancer")
        profile = FreelancerProfile.objects.get(user=user)
        self.assertEqual((profile.tier, profile.location, profile.day_rate), ("applicant", "Colombo", 20000))
        self.assertEqual(set(UserSkill.objects.filter(user=user).values_list("skill__name", "level", "verified")),
                         {("Photography", 4, False), ("Videography", 2, False)})
        self.assertEqual(list(profile.portfolio_items.values_list("link", "verification")), [("https://example.com/work", "unverified")])
        self.assertTrue(Notification.objects.filter(user=self.manager, link=f"/manager/freelancers/{profile.pk}").exists())
        self.assertEqual(self.api.post("/api/auth/token/", {"username": "kasun", "password": "Str0ng-Pass!9"}, format="json").status_code, 200)

    def test_field_errors_and_nothing_half_created(self):
        r = self.post(skills=[], portfolio=[], phone="", location=" ")
        self.assertEqual(r.status_code, 400)
        self.assertTrue({"skills", "portfolio", "phone", "location"} <= set(r.data))
        r = self.post(skills=[{"name": "Drone Operation", "level": 3}])  # neither a photographer nor a videographer
        self.assertIn("skills", r.data)
        r = self.post(skills=[{"name": "Photography", "level": 3}, {"name": "  ", "level": 3}])
        self.assertIn("skills", r.data)
        r = self.post(skills=[{"name": "Photography", "level": 3}, {"name": "photography", "level": 5}])
        self.assertIn("skills", r.data)
        r = self.post(portfolio=["not a link"])
        self.assertIn("portfolio", r.data)
        self.assertFalse(User.objects.filter(username="kasun").exists())

    def test_typed_in_skills_are_created_and_known_ones_reused(self):
        from apps.accounts.models import Skill, UserSkill
        r = self.post(skills=[{"name": "videography", "level": 3}, {"name": "  Wedding   films ", "level": 4}])
        self.assertEqual(r.status_code, 201)
        self.assertEqual(Skill.objects.filter(name__iexact="videography").count(), 1)
        self.assertEqual(set(UserSkill.objects.filter(user__username="kasun").values_list("skill__name", "level")),
                         {("Videography", 3), ("Wedding films", 4)})

    def test_day_rate_is_optional(self):
        self.assertEqual(self.post(day_rate=None).status_code, 201)
