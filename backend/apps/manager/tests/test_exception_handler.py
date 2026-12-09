"""RuleViolation and the DRF exception handler: the bodies and status codes the API has always sent."""
import json

from django.test import SimpleTestCase
from rest_framework.exceptions import NotAuthenticated, ValidationError

from apps.assignments.models import Assignment
from apps.projects.models import Project

from ..exceptions import RuleViolation, exception_handler
from .base import EditCase
from .testbase import DAY


class HandlerUnitTests(SimpleTestCase):
    def handle(self, exc):
        return exception_handler(exc, {})

    def test_message_goes_under_detail(self):
        r = self.handle(RuleViolation("This project was cancelled."))
        self.assertEqual((r.status_code, r.data), (400, {"detail": "This project was cancelled."}))

    def test_message_under_a_field(self):
        r = self.handle(RuleViolation("Use approve or reject.", field="decision"))
        self.assertEqual(r.data, {"decision": "Use approve or reject."})

    def test_errors_dict_is_sent_as_given(self):
        errors = {"user": ["On leave."], "from_time": ["Already booked."]}
        self.assertEqual(self.handle(RuleViolation(errors=errors)).data, errors)

    def test_extra_keys_are_added(self):
        r = self.handle(RuleViolation("Bob is assigned.", extra={"assigned": ["Bob"]}))
        self.assertEqual(r.data, {"detail": "Bob is assigned.", "assigned": ["Bob"]})

    def test_status_can_be_403_or_404(self):
        self.assertEqual(self.handle(RuleViolation("Owner only.", status=403)).status_code, 403)
        self.assertEqual(self.handle(RuleViolation("Gone.", status=404)).status_code, 404)

    def test_code_is_kept_but_not_sent(self):
        exc = RuleViolation("Nothing was changed.", code="no_change")
        self.assertEqual(exc.code, "no_change")
        self.assertNotIn("code", self.handle(exc).data)

    def test_needs_a_message_or_errors(self):
        with self.assertRaises(TypeError):
            RuleViolation()

    def test_other_exceptions_use_drf_default(self):
        self.assertEqual(self.handle(ValidationError({"x": "bad"})).data, {"x": "bad"})
        self.assertEqual(self.handle(NotAuthenticated()).status_code, 401)
        self.assertIsNone(self.handle(KeyError("not an API error")))  # still a 500, as before


class HandlerThroughTheApiTests(EditCase):
    def test_missing_row_is_404_with_the_usual_message(self):
        r = self.get("projects/99999/")
        self.assertEqual((r.status_code, r.data), (404, {"detail": "Project 99999 was not found."}))

    def test_missing_employee_keeps_its_own_message(self):
        r = self.get("employees/99999/")
        self.assertEqual((r.status_code, r.data), (404, {"detail": "Employee not found."}))

    def test_field_error_body(self):
        r = self.post(f"projects/{self.small.id}/cancel/", {"reason": ""})
        self.assertEqual((r.status_code, r.data), (400, {"reason": "Give a reason for cancelling this project."}))

    def test_failed_replace_rolls_back_the_cancellation(self):
        role = self.role(self.small, "Photographer")
        a, b = self.employee("ann"), self.employee("ben")
        first = self.book(role, a)
        other = self.role(self.large, "Photographer")
        self.book(other, b)  # ben is busy at the same time
        r = self.post(f"assignments/{first.id}/replace/", {"user": b.id})
        self.assertEqual(r.status_code, 400)
        self.assertIn("override_reason", r.data)
        first.refresh_from_db()
        self.assertEqual(first.status, "confirmed")  # the RuleViolation rolled the whole step back
        self.assertEqual(Assignment.objects.filter(user=b, project_role=role).count(), 0)


class RouterAddsNothingTests(EditCase):
    def test_no_root_view_or_format_suffix(self):
        self.assertEqual(self.api.get("/api/manager/").status_code, 404)
        self.assertEqual(self.api.get("/api/manager/projects.json").status_code, 404)

    def test_methods_that_never_existed_are_405(self):
        p = self.small.id
        self.assertEqual(self.api.put(f"/api/manager/projects/{p}/", {}, format="json").status_code, 405)
        self.assertEqual(self.api.delete(f"/api/manager/projects/{p}/").status_code, 405)
        self.assertEqual(self.api.get("/api/manager/ratings/").status_code, 405)
        self.assertEqual(self.api.get("/api/manager/assignments/").status_code, 405)

    def test_employee_still_gets_403_everywhere(self):
        staff = self.employee("eve")
        for url in ("projects/", "clients/", "invoices/", "leave/", "equipment/", "ratings/people/", "schedule/"):
            self.assertEqual(self.get(url, user=staff).status_code, 403, url)


class JsonShapeTests(EditCase):
    """The rendered JSON keeps raw values: Decimals are numbers, datetimes are UTC with a Z."""

    def test_money_is_a_number_and_times_are_utc(self):
        Project.objects.filter(pk=self.small.pk).update(budget="150000.50")
        role = self.role(self.small, "Photographer")
        self.book(role, self.employee("ann"))
        body = json.loads(self.get(f"projects/{self.small.id}/").content)
        self.assertEqual(body["budget"], 150000.5)
        self.assertEqual(body["start_date"], DAY.isoformat())
        a = body["roles"][0]["assignments"][0]
        self.assertTrue(a["from_time"].endswith("Z"))
        self.assertEqual(a["from_time"], "2026-12-10T03:30:00Z")  # 09:00 in Colombo

    def test_equipment_rows_keep_their_keys_and_order(self):
        from apps.resources.models import Equipment
        Equipment.objects.create(serial_no="C1", category="camera", status="available", daily_rate="5000.00")
        item = json.loads(self.get("equipment/").content)["items"][0]
        self.assertEqual(list(item), ["id", "name", "serial_no", "category", "status", "kit", "kit_id", "daily_rate", "purchase_date", "notes",
                                      "in_use", "next_booking", "maintenance"])
        self.assertEqual(item["daily_rate"], 5000.0)


class FilterDefaultTests(EditCase):
    def test_leave_defaults_to_pending_and_all_means_all(self):
        from apps.employees.models import LeaveRequest
        e = self.employee("ann")
        LeaveRequest.objects.create(employee=e.employee_profile, from_date=DAY, to_date=DAY, status="pending")
        LeaveRequest.objects.create(employee=e.employee_profile, from_date=DAY, to_date=DAY, status="approved")
        self.assertEqual(len(self.get("leave/").data["results"]), 1)
        self.assertEqual(len(self.get("leave/?status=all").data["results"]), 2)
        self.assertEqual(len(self.get("leave/?status=approved").data["results"]), 1)

    def test_projects_hide_cancelled_unless_asked(self):
        self.set_stage(self.small, "cancelled")
        ids = {r["id"] for r in self.get("projects/").data["results"]}
        self.assertNotIn(self.small.id, ids)
        self.assertEqual([r["id"] for r in self.get("projects/?stage=cancelled").data["results"]], [self.small.id])

    def test_clients_default_to_active_even_when_blank(self):
        from apps.clients.models import Client
        Client.objects.create(client_type="company", company_name="Old Co", status="archived")
        names = {r["name"] for r in self.get("clients/?status=").data["results"]}
        self.assertIn("Test Co", names)
        self.assertNotIn("Old Co", names)

    def test_unknown_quotation_status_is_ignored_not_rejected(self):
        self.assertEqual(self.get("quotations/?status=bogus").status_code, 200)
