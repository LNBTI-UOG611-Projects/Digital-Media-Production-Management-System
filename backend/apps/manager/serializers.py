"""Read shapes for the Manager API.

Every field is read-only and passes the model value through untouched (RawModelSerializer), so the JSON is exactly what the
API always sent: Decimals render as numbers, datetimes as UTC ISO strings, dates as YYYY-MM-DD. (A plain ModelSerializer
would turn Decimals into strings and datetimes into local time, which would change the response.)

Writes never go through these serializers: services read and check request data themselves.
Payloads that combine many tables (project detail, schedule, candidates...) are plain functions at the bottom.
"""
from datetime import timedelta

from django.utils import timezone
from rest_framework import serializers

from apps.accounts.models import Certification
from apps.assignments.models import Assignment
from apps.clients.models import Client, ClientContact
from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.employees.models import EmployeeProfile, LeaveRequest, Timesheet
from apps.finance.models import Invoice, InvoiceItem, Payment
from apps.freelancers.models import FreelancerProfile, OpenRole, PortfolioItem
from apps.projects.models import Project, ProjectRole
from apps.ratings.models import Rating
from apps.resources.models import Equipment, EquipmentBooking, StudioBooking
from apps.sales.models import Quotation, QuotationItem

from .common import full_name, ratings_by_user, role_window, skills_by_user
from .services.billing import can_change_payments, can_edit_invoice, can_pay
from .services.clients import client_name
from .services.jobboard import OPEN_STATES
from .services.money import METHODS, OPEN_INVOICE, balance_of, paid_on_invoice, pending_on_invoice
from .services.projects import CANCELLED, STAGES, blockers_for, label, next_stage
from .services.quotations import expired
from .services.rules import (ARCHIVED_STAGES, LOCKED_STAGES, final_link_allowed, is_overdue_booking, licence_state, needs_drone_licence,
                             upcoming_work)

Method = serializers.SerializerMethodField
Raw = serializers.ReadOnlyField


class RawModelSerializer(serializers.ModelSerializer):
    """A ModelSerializer whose undeclared fields are ReadOnlyField: the attribute's value, unconverted.
    Meta.fields may also name attributes such as "kit_id" or properties."""

    def build_field(self, field_name, info, model_class, nested_depth):
        return serializers.ReadOnlyField, {}


def _hhmm(t):
    return t.strftime("%H:%M") if t else None


# ---------------------------------------------------------------- crew and projects

class AssignmentRowSerializer(RawModelSerializer):
    name = Method()
    user_role = Raw(source="user.role")

    class Meta:
        model = Assignment
        fields = ("id", "user_id", "name", "user_role", "status", "from_time", "to_time", "rate", "notes")

    def get_name(self, a):
        return full_name(a.user)


class ProjectRowSerializer(RawModelSerializer):
    client = Raw(source="client.display_name")
    client_type = Raw(source="client.client_type")
    stage_label = Method()
    roles_total = Method()
    roles_filled = Method()

    class Meta:
        model = Project
        fields = ("id", "title", "client", "client_type", "stage", "stage_label", "is_large", "start_date", "end_date", "roles_total", "roles_filled")

    def _roles(self, p):
        return [r for r in p.roles.all() if r.status != "cancelled"]

    def get_stage_label(self, p):
        return label(p.stage)

    def get_roles_total(self, p):
        return len(self._roles(p))

    def get_roles_filled(self, p):
        return sum(1 for r in self._roles(p) if len([a for a in r.assignments.all() if a.status not in ("cancelled", "declined")]) >= r.count)


def stage_options() -> list[dict]:
    return [{"value": s, "label": label(s)} for s in STAGES] + [{"value": CANCELLED, "label": "Cancelled"}]


class RoleRowSerializer(RawModelSerializer):
    """context: open_roles = {project_role_id: OpenRole}."""
    start_time = Method()
    end_time = Method()
    from_time = Method()
    to_time = Method()
    filled = Method()
    assignments = Method()
    open_role = Method()

    class Meta:
        model = ProjectRole
        fields = ("id", "role_type", "rate", "count", "date", "start_time", "end_time", "from_time", "to_time", "filled", "assignments", "open_role")

    def _active(self, r):
        return [a for a in r.assignments.all() if a.status not in ("cancelled", "declined")]

    def get_start_time(self, r):
        return _hhmm(r.start_time)

    def get_end_time(self, r):
        return _hhmm(r.end_time)

    def get_from_time(self, r):
        return role_window(r.project, r)[0]

    def get_to_time(self, r):
        return role_window(r.project, r)[1]

    def get_filled(self, r):
        return len(self._active(r)) >= r.count

    def get_assignments(self, r):
        return AssignmentRowSerializer(self._active(r), many=True).data

    def get_open_role(self, r):
        o = self.context["open_roles"].get(r.id)
        return {"id": o.id, "status": o.status} if o else None


def project_payload(p: Project) -> dict:
    open_roles = {o.project_role_id: o for o in OpenRole.objects.filter(project_role__project=p)}
    role_qs = p.roles.exclude(status="cancelled").select_related("project").prefetch_related("assignments__user").order_by("id")
    roles = RoleRowSerializer(role_qs, many=True, context={"open_roles": open_roles}).data
    nxt = next_stage(p)
    return {
        "id": p.id, "title": p.title, "client": p.client.display_name, "client_id": p.client_id, "client_type": p.client.client_type,
        "stage": p.stage, "stage_label": label(p.stage), "is_large": p.is_large,
        "start_date": p.start_date, "end_date": p.end_date, "location": p.location, "budget": p.budget, "notes": p.notes,
        "cancel_reason": p.cancel_reason, "from_quotation": p.quotation_id is not None, "quotation_id": p.quotation_id,
        # the client request it came from, so the team can trace a booking to its project
        "request": {"id": p.enquiry_id, "request_type_label": p.enquiry.get_request_type_display(), "service": p.enquiry.service_type,
                    "created_at": p.enquiry.created_at} if p.enquiry_id else None,
        "locked": p.stage in LOCKED_STAGES, "archived": p.stage in ARCHIVED_STAGES,
        "stages": [{"value": s, "label": label(s)} for s in STAGES], "stage_index": -1 if p.stage == CANCELLED else STAGES.index(p.stage),
        "next_stage": nxt, "next_stage_label": label(nxt) if nxt else None,
        "blockers": blockers_for(p, nxt) if nxt else [],
        "roles": roles,
        "crew": [{"assignment_id": a["id"], "user_id": a["user_id"], "name": a["name"], "role_type": r["role_type"]} for r in roles for a in r["assignments"]],
        "tasks": [{"id": t.id, "title": t.title, "due_date": t.due_date, "status": t.status, "assignment_id": t.assignment_id,
                   "assignee": full_name(t.assignment.user) if t.assignment else None}
                  for t in p.tasks.select_related("assignment__user").order_by("due_date", "id")],
        "call_sheets": [{"id": c.id, "call_time": c.call_time, "notes": c.notes} for c in p.call_sheets.order_by("call_time")],
        "equipment": [{"id": b.id, "item": f"{b.equipment.category} {b.equipment.serial_no}", "from_time": b.from_time, "to_time": b.to_time, "status": b.status}
                      for b in p.equipment_bookings.select_related("equipment")],
        "studios": [{"id": b.id, "studio": b.studio.name, "from_time": b.from_time, "to_time": b.to_time} for b in p.studio_bookings.exclude(status="cancelled").select_related("studio")],
        "invoices": [{"id": i.id, "type": i.type, "amount": i.amount, "status": i.status, "due_date": i.due_date,
                      "paid": paid_on_invoice(i), "balance": balance_of(i)} for i in p.invoices.prefetch_related("payments__refund").order_by("id")],
        "can_invoice": p.stage not in ("paid", "closed", "cancelled"),
        "deliverables": [{"id": d.id, "name": d.name, "status": d.status} for d in p.deliverables.all()],
    }


def client_option(c: Client) -> dict:
    contact = next(iter(c.contacts.all()), None)
    name = c.company_name or (full_name(contact.user) if contact else f"Client #{c.pk}")
    return {"id": c.id, "name": name, "client_type": c.client_type,
            "contact": full_name(contact.user) if contact and c.company_name else None, "projects": c.projects.count()}


def candidates_payload(role, start, end, freelancer_ok: bool, rows: list[dict]) -> dict:
    return {"role": {"id": role.id, "role_type": role.role_type, "project": role.project.title, "is_large": role.project.is_large},
            "from_time": start, "to_time": end, "freelancers_allowed": freelancer_ok, "results": rows}


# ---------------------------------------------------------------- clients and quotations

class ContactRowSerializer(RawModelSerializer):
    first_name = Raw(source="user.first_name")
    last_name = Raw(source="user.last_name")
    name = Method()
    email = Raw(source="user.email")
    phone = Raw(source="user.phone")
    can_sign_in = Method()

    class Meta:
        model = ClientContact
        fields = ("id", "user_id", "first_name", "last_name", "name", "email", "phone", "position", "can_sign_in")

    def get_name(self, c):
        return full_name(c.user)

    def get_can_sign_in(self, c):
        return c.user.has_usable_password() and c.user.status == "active"


class ClientRowSerializer(RawModelSerializer):
    """Expects contacts__user prefetched and n_projects annotated."""
    name = Method()
    contact = Method()
    email = Method()
    phone = Method()
    contacts = Method()
    projects = Raw(source="n_projects")

    class Meta:
        model = Client
        fields = ("id", "name", "client_type", "status", "contact", "email", "phone", "contacts", "projects")

    def _main(self, c):
        first = next(iter(c.contacts.all()), None)
        return first.user if first else None

    def get_name(self, c):
        return client_name(c, list(c.contacts.all()))

    def get_contact(self, c):
        main = self._main(c)
        return full_name(main) if main else None

    def get_email(self, c):
        main = self._main(c)
        return main.email if main else None

    def get_phone(self, c):
        main = self._main(c)
        return main.phone if main else None

    def get_contacts(self, c):
        return len(c.contacts.all())


class ClientDetailSerializer(RawModelSerializer):
    name = Method()
    contacts = Method()
    projects = Method()
    quotations = Method()
    outstanding = Method()

    class Meta:
        model = Client
        fields = ("id", "name", "client_type", "company_name", "address", "loyalty_tier", "status", "contacts", "projects", "quotations", "outstanding")

    def _contacts(self, c):
        if not hasattr(self, "_contact_cache"):
            self._contact_cache = list(c.contacts.select_related("user").order_by("id"))
        return self._contact_cache

    def _projects(self, c):
        if not hasattr(self, "_project_cache"):
            self._project_cache = list(c.projects.order_by("-start_date", "-id"))
        return self._project_cache

    def get_name(self, c):
        return client_name(c, self._contacts(c))

    def get_contacts(self, c):
        return ContactRowSerializer(self._contacts(c), many=True).data

    def get_projects(self, c):
        return [{"id": p.id, "title": p.title, "stage": p.stage, "start_date": p.start_date} for p in self._projects(c)]

    def get_quotations(self, c):
        return [{"id": q.id, "service": e.service_type, "total": q.total, "status": q.status, "expiry": q.expiry}
                for e in c.enquiries.prefetch_related("quotations").order_by("-id") for q in e.quotations.all()]

    def get_outstanding(self, c):
        invoices = [i for p in self._projects(c) for i in p.invoices.prefetch_related("payments").all()]
        return sum((balance_of(i) for i in invoices), 0)


class QuotationItemRowSerializer(RawModelSerializer):
    description = Method()
    unit_price = Method()
    package = Raw(source="package_id")
    addon = Raw(source="addon_id")

    class Meta:
        model = QuotationItem
        fields = ("id", "description", "quantity", "unit_price", "amount", "package", "addon")

    def get_description(self, i):
        source = i.package or i.addon  # older lines only name a package or add-on
        return i.description or (source.name if source else "")

    def get_unit_price(self, i):
        return i.unit_price if i.unit_price is not None else i.amount


class QuotationRowSerializer(RawModelSerializer):
    client_id = Raw(source="enquiry.client_id")
    client = Method()
    service = Raw(source="enquiry.service_type")
    event_date = Raw(source="enquiry.event_date")
    expired = Method()
    project_id = Method()

    class Meta:
        model = Quotation
        fields = ("id", "client_id", "client", "service", "event_date", "version", "total", "status", "expiry", "expired", "project_id", "created_at")

    def get_client(self, q):
        return client_name(q.enquiry.client)

    def get_expired(self, q):
        return expired(q)

    def get_project_id(self, q):
        project = getattr(q, "project", None)
        return project.id if project else None


class QuotationDetailSerializer(QuotationRowSerializer):
    items = Method()
    contacts = Method()

    class Meta(QuotationRowSerializer.Meta):
        fields = QuotationRowSerializer.Meta.fields + ("items", "contacts", "enquiry_id", "sent_at", "responded_at", "notes")

    def get_items(self, q):
        return QuotationItemRowSerializer(q.items.select_related("package", "addon").order_by("id"), many=True).data

    def get_contacts(self, q):
        return [c.user.email for c in q.enquiry.client.contacts.select_related("user")]


# ---------------------------------------------------------------- billing

class PaymentRowSerializer(RawModelSerializer):
    class Meta:
        model = Payment
        fields = ("id", "amount", "method", "paid_on", "reference", "slip_link", "status", "verified", "void_reason", "created_at")


class InvoiceItemRowSerializer(RawModelSerializer):
    class Meta:
        model = InvoiceItem
        fields = ("id", "description", "quantity", "unit_price", "amount")


class InvoiceRowSerializer(RawModelSerializer):
    number = Method()
    project = Raw(source="project.title")
    project_stage = Raw(source="project.stage")
    client = Method()
    client_id = Raw(source="project.client_id")
    paid = Method()
    balance = Method()
    overdue = Method()
    awaiting = Method()

    class Meta:
        model = Invoice
        fields = ("id", "number", "project_id", "project", "project_stage", "client", "client_id", "type", "amount", "paid",
                  "balance", "awaiting", "status", "due_date", "overdue", "created_at")

    def get_number(self, inv):
        return f"INV-{inv.id:05d}"

    def get_client(self, inv):
        return client_name(inv.project.client)

    def get_paid(self, inv):
        return paid_on_invoice(inv)

    def get_balance(self, inv):
        return balance_of(inv)

    def get_awaiting(self, inv):
        """Client payments waiting for the manager's check: they do not count towards 'paid' yet."""
        return pending_on_invoice(inv)

    def get_overdue(self, inv):
        return bool(inv.due_date and inv.due_date < timezone.localdate() and inv.status in OPEN_INVOICE)


class InvoiceDetailSerializer(InvoiceRowSerializer):
    items = Method()
    payments = Method()
    methods = Method()
    can_edit = Method()
    can_pay = Method()
    can_change_payments = Method()

    class Meta(InvoiceRowSerializer.Meta):
        fields = InvoiceRowSerializer.Meta.fields + ("items", "payments", "methods", "can_edit", "can_pay", "can_change_payments")

    def get_items(self, inv):
        return InvoiceItemRowSerializer(inv.items.order_by("id"), many=True).data

    def get_payments(self, inv):
        return PaymentRowSerializer(inv.payments.order_by("paid_on", "id"), many=True).data

    def get_methods(self, inv):
        return list(METHODS)

    def get_can_edit(self, inv):
        return can_edit_invoice(inv)

    def get_can_pay(self, inv):
        return can_pay(inv)

    def get_can_change_payments(self, inv):
        return can_change_payments(inv)


# ---------------------------------------------------------------- people

def _skills_of(user):
    from apps.accounts.models import UserSkill
    return [{"name": s.skill.name, "level": s.level, "verified": s.verified} for s in UserSkill.objects.filter(user=user).select_related("skill")]


def _avg_rating(user):
    return ratings_by_user([user.id]).get(user.id)


class EmployeeRowSerializer(RawModelSerializer):
    """context: skills, ratings, certs (per user id) and load (per name). Expects pending annotated."""
    id = Raw(source="user.id")
    name = Method()
    status = Raw(source="user.status")
    skills = Method()
    certifications = Method()
    utilisation = Method()
    rating = Method()
    pending_leave = Raw(source="pending")

    class Meta:
        model = EmployeeProfile
        fields = ("id", "name", "job_title", "day_rate", "status", "skills", "certifications", "utilisation", "rating", "pending_leave")

    def get_name(self, p):
        return full_name(p.user)

    def get_skills(self, p):
        return self.context["skills"].get(p.user_id, [])

    def get_certifications(self, p):
        return self.context["certs"].get(p.user_id, [])

    def get_utilisation(self, p):
        return self.context["load"].get(full_name(p.user), 0)

    def get_rating(self, p):
        return self.context["ratings"].get(p.user_id)


def cert_row(c, today) -> dict:
    """One licence with its expiry state: valid, expiring (within 60 days), expired or no_expiry."""
    state = licence_state(c.expiry_date, today)
    return {"id": c.id, "name": c.name, "expiry_date": c.expiry_date, "expired": state == "expired", "expiring": state == "expiring",
            "state": state, "days_left": (c.expiry_date - today).days if c.expiry_date else None}


def employee_certs(ids, today) -> dict[int, list]:
    certs: dict[int, list] = {}
    for c in Certification.objects.filter(user_id__in=ids).order_by("id"):
        certs.setdefault(c.user_id, []).append(cert_row(c, today))
    return certs


def licence_warnings(user, today) -> list[str]:
    """Plain-language warnings: licences expired or expiring soon, and booked drone work no licence covers."""
    out = []
    certs = list(Certification.objects.filter(user=user).order_by("expiry_date"))
    for c in certs:
        state = licence_state(c.expiry_date, today)
        if state == "expired":
            out.append(f"{c.name} expired on {c.expiry_date:%d %b %Y}.")
        elif state == "expiring":
            out.append(f"{c.name} expires on {c.expiry_date:%d %b %Y} ({(c.expiry_date - today).days} days).")
    drone = [c.expiry_date for c in certs if "drone" in c.name.lower() and c.expiry_date]
    for a in upcoming_work(user).select_related("project_role__project"):
        if needs_drone_licence(a.project_role.role_type) and not any(e >= timezone.localtime(a.to_time).date() for e in drone):
            out.append(f"No valid drone licence for {a.project_role.project.title} on {timezone.localtime(a.from_time):%d %b}.")
    return out


def employee_payload(p: EmployeeProfile) -> dict:
    u = p.user
    today = timezone.localdate()
    work = Assignment.objects.filter(user=u).select_related("project_role__project").order_by("-from_time")[:10]
    return {
        "id": u.id, "name": full_name(u), "job_title": p.job_title, "day_rate": p.day_rate, "email": u.email, "phone": u.phone,
        "status": u.status, "skills": _skills_of(u), "rating": _avg_rating(u), "notes": p.notes,
        "certifications": [cert_row(c, today) for c in Certification.objects.filter(user=u).order_by("expiry_date", "id")],
        "warnings": licence_warnings(u, today),
        "assignments": [{"id": a.id, "project": a.project_role.project.title, "role": a.project_role.role_type,
                         "from_time": a.from_time, "to_time": a.to_time, "status": a.status} for a in work],
        "timesheets": [{"day": t.day, "hours": t.hours} for t in Timesheet.objects.filter(employee=p).order_by("-day")[:14]],
        "leave": [{"id": lv.id, "from_date": lv.from_date, "to_date": lv.to_date, "status": lv.status, "reason": lv.reason} for lv in LeaveRequest.objects.filter(employee=p).order_by("-from_date")[:10]],
        "ratings": [{"project": r.assignment.project_role.project.title, "overall": r.overall, "comment": r.comment, "rater_type": r.rater_type}
                    for r in Rating.objects.filter(assignment__user=u).select_related("assignment__project_role__project").order_by("-created_at")[:10]],
    }


class LeaveRowSerializer(RawModelSerializer):
    """context: busy = {leave id: [Assignment overlapping it]}."""
    employee = Method()
    employee_id = Raw(source="employee.user_id")
    job_title = Raw(source="employee.job_title")
    days = Method()
    conflicts = Method()

    class Meta:
        model = LeaveRequest
        fields = ("id", "employee", "employee_id", "job_title", "from_date", "to_date", "days", "status", "reason", "conflicts")

    def get_employee(self, lv):
        return full_name(lv.employee.user)

    def get_days(self, lv):
        return (lv.to_date - lv.from_date).days + 1

    def get_conflicts(self, lv):
        return [{"project": a.project_role.project.title, "role": a.project_role.role_type, "from_time": a.from_time, "to_time": a.to_time}
                for a in self.context["busy"].get(lv.id, [])]


class FreelancerRowSerializer(RawModelSerializer):
    """context: skills, ratings, jobs (per user id). Expects portfolio_total and portfolio_verified annotated."""
    name = Method()
    skills = Method()
    rating = Method()
    jobs_done = Method()

    class Meta:
        model = FreelancerProfile
        fields = ("id", "name", "tier", "day_rate", "location", "skills", "rating", "portfolio_total", "portfolio_verified", "jobs_done")

    def get_name(self, f):
        return full_name(f.user)

    def get_skills(self, f):
        return self.context["skills"].get(f.user_id, [])

    def get_rating(self, f):
        return self.context["ratings"].get(f.user_id)

    def get_jobs_done(self, f):
        return self.context["jobs"].get(f.user_id, 0)


def freelancer_payload(f: FreelancerProfile, tiers) -> dict:
    u = f.user
    items = []
    for i in PortfolioItem.objects.filter(freelancer=f).prefetch_related("reviews__reviewer").order_by("id"):
        reviews = list(i.reviews.all())
        items.append({"id": i.id, "link": i.link, "role_on_item": i.role_on_item, "tags": i.tags, "verification": i.verification,
                      "cited": i.applicationportfolio_set.exists(),
                      "average": round(sum(float(r.score) for r in reviews) / len(reviews), 2) if reviews else None,
                      "reviews": [{"score": r.score, "reviewer": full_name(r.reviewer)} for r in reviews]})
    return {
        "id": f.id, "name": full_name(u), "email": u.email, "phone": u.phone, "tier": f.tier, "status": u.status,
        "day_rate": f.day_rate, "location": f.location, "skills": _skills_of(u), "rating": _avg_rating(u), "notes": f.notes,
        "user_id": u.id, "certifications": [cert_row(c, timezone.localdate()) for c in Certification.objects.filter(user=u).order_by("expiry_date", "id")],
        "warnings": licence_warnings(u, timezone.localdate()),
        "portfolio": items, "tiers": tiers,
        "assignments": [{"project": a.project_role.project.title, "role": a.project_role.role_type, "status": a.status, "from_time": a.from_time}
                        for a in Assignment.objects.filter(user=u).select_related("project_role__project").order_by("-from_time")[:10]],
    }


# ---------------------------------------------------------------- job board

class OpenRoleCardSerializer(RawModelSerializer):
    project_id = Raw(source="project_role.project_id")
    project = Raw(source="project_role.project.title")
    role_type = Raw(source="project_role.role_type")
    applications = Method()
    invitations = Method()

    class Meta:
        model = OpenRole
        fields = ("id", "project_id", "project", "role_type", "rate_min", "rate_max", "status", "applications", "invitations",
                  "deadline", "requirements")

    def get_applications(self, o):
        return sum(1 for a in o.applications.all() if a.status in OPEN_STATES)

    def get_invitations(self, o):
        return o.invitations.count()


# ---------------------------------------------------------------- operations

class VersionRowSerializer(RawModelSerializer):
    project = Raw(source="deliverable.project.title")
    project_id = Raw(source="deliverable.project_id")
    deliverable = Raw(source="deliverable.name")
    type = Raw(source="deliverable.type")
    status = Raw(source="deliverable.status")
    submitted_by = Method()
    submitted_at = Raw(source="created_at")
    notes = Method()

    class Meta:
        model = DeliverableVersion
        fields = ("id", "project", "project_id", "deliverable", "type", "status", "version_no", "submitted_by", "submitted_at",
                  "proof_link", "final_link", "link_status", "visibility", "notes")

    def get_submitted_by(self, v):
        return full_name(v.submitted_by)

    def get_notes(self, v):
        return [{"author": full_name(c.author), "text": c.comment_text} for c in sorted(v.comments.all(), key=lambda c: c.id)]


def _brief(b):
    return {"project": b.project.title, "from_time": b.from_time, "to_time": b.to_time, "status": b.status} if b else None


class EquipmentRowSerializer(RawModelSerializer):
    """context: live = {equipment id: [bookings not over yet, by start]}, maint = {equipment id: open MaintenanceLog}, now."""
    kit = Method()
    in_use = Method()
    next_booking = Method()
    maintenance = Method()

    class Meta:
        model = Equipment
        fields = ("id", "name", "serial_no", "category", "status", "kit", "kit_id", "daily_rate", "purchase_date", "notes",
                  "in_use", "next_booking", "maintenance")

    def get_maintenance(self, e):
        m = self.context.get("maint", {}).get(e.id)
        return {"id": m.id, "service_date": m.service_date, "status": m.status, "notes": m.notes} if m else None

    def get_kit(self, e):
        return e.kit.name if e.kit else None

    def get_in_use(self, e):
        now = self.context["now"]
        return _brief(next((b for b in self.context["live"].get(e.id, []) if b.from_time <= now <= b.to_time), None))

    def get_next_booking(self, e):
        now = self.context["now"]
        return _brief(next((b for b in self.context["live"].get(e.id, []) if b.from_time > now and b.status == "reserved"), None))


class EquipmentBookingRowSerializer(RawModelSerializer):
    """context: now."""
    item = Method()
    project = Raw(source="project.title")
    overdue = Method()

    class Meta:
        model = EquipmentBooking
        fields = ("id", "item", "equipment_id", "project", "project_id", "from_time", "to_time", "status", "overdue")

    def get_item(self, b):
        return b.equipment.name or f"{b.equipment.category} {b.equipment.serial_no}"

    def get_overdue(self, b):
        return is_overdue_booking(b, self.context["now"])


class StudioBookingRowSerializer(RawModelSerializer):
    studio = Raw(source="studio.name")
    project = Raw(source="project.title")

    class Meta:
        model = StudioBooking
        fields = ("id", "studio", "studio_id", "project", "project_id", "from_time", "to_time", "buffer_mins", "status")


# ---------------------------------------------------------------- payloads for one endpoint each

def schedule_payload(ref) -> dict:
    """The week containing ref: the crew grid (from the dashboard's week_schedule), jobs, and equipment/studio bookings."""
    from apps.reports.services import _midnight, week_label, week_schedule
    data = week_schedule(ref)
    monday = ref - timedelta(days=ref.weekday())
    start, end = _midnight(monday), _midnight(monday + timedelta(days=7))
    bookings = [{"kind": "Equipment", "what": f"{b.equipment.category} {b.equipment.serial_no}", "project": b.project.title, "project_id": b.project_id,
                 "from_time": b.from_time, "to_time": b.to_time, "status": b.status}
                for b in EquipmentBooking.objects.filter(from_time__lt=end, to_time__gt=start).exclude(status="cancelled").select_related("equipment", "project")]
    bookings += [{"kind": "Studio", "what": b.studio.name, "project": b.project.title, "project_id": b.project_id,
                  "from_time": b.from_time, "to_time": b.to_time, "status": "booked"}
                 for b in StudioBooking.objects.filter(from_time__lt=end, to_time__gt=start, status="booked").select_related("studio", "project")]
    jobs = [{"project": a.project_role.project.title, "project_id": a.project_role.project_id, "role": a.project_role.role_type, "person": full_name(a.user),
             "from_time": a.from_time, "to_time": a.to_time, "status": a.status}
            for a in sorted(data["assignments"], key=lambda a: a.from_time)]  # already loaded for the grid
    bookings.sort(key=lambda b: b["from_time"])
    sunday = data["sunday"]
    return {"week": {"start": monday.isoformat(), "end": sunday.isoformat(), "label": week_label(monday, sunday)},
            "days": [f"{d:%a} {d.day}" for d in data["days"]], "schedule": data["schedule"], "assignments": jobs, "bookings": bookings}


def people_scores_payload(weights, weighted) -> list[dict]:
    """Composite score per employee/freelancer, best first. Three queries for everyone."""
    from django.db.models import Avg

    from apps.accounts.models import User
    from apps.ratings.models import PerformanceMetric
    people = list(User.objects.filter(role__in=("employee", "freelancer")).order_by("first_name"))
    ids = [u.id for u in people]
    parts_of: dict[int, dict] = {}
    for r in (Rating.objects.filter(assignment__user_id__in=ids, rater_type__in=("manager", "client", "peer"))
              .values("assignment__user_id", "rater_type").annotate(a=Avg("overall"))):
        if r["a"] is not None:
            parts_of.setdefault(r["assignment__user_id"], {})[r["rater_type"]] = float(r["a"])
    for r in PerformanceMetric.objects.filter(assignment__user_id__in=ids).values("assignment__user_id").annotate(a=Avg("objective_score")):
        if r["a"] is not None:
            parts_of.setdefault(r["assignment__user_id"], {})["objective"] = float(r["a"])
    history: dict[int, list] = {}
    for uid, overall in Rating.objects.filter(assignment__user_id__in=ids).order_by("-created_at", "-id").values_list("assignment__user_id", "overall"):
        history.setdefault(uid, []).append(overall)
    out = []
    for u in people:
        parts = parts_of.get(u.id, {})
        score = weighted(parts)
        recent = history.get(u.id, [])[:5]
        out.append({"id": u.id, "name": full_name(u), "kind": u.role, "composite": score, "ratings": len(history.get(u.id, [])),
                    "manager": parts.get("manager"), "client": parts.get("client"), "peer": parts.get("peer"), "objective": parts.get("objective"),
                    "recent": [float(x) for x in reversed(recent)], "low": score is not None and score < 3.0})
    out.sort(key=lambda r: (r["composite"] is None, -(r["composite"] or 0)))
    return out


def open_role_payload(o) -> dict:
    """One job-board posting with its applicants (availability, skills, ratings, cited work), invitations and who else could be invited."""
    from .services.rules import ACTIVE, VETTED_TIERS
    role = o.project_role
    start, end = role_window(role.project, role)
    apps_ = list(o.applications.select_related("freelancer__user").prefetch_related("cited_items__item").order_by("-match_score", "id"))
    ids = [a.freelancer.user_id for a in apps_]
    skills, ratings = skills_by_user(ids), ratings_by_user(ids)
    busy = set(Assignment.objects.filter(ACTIVE, user_id__in=ids, from_time__lt=end, to_time__gt=start)
               .exclude(project_role=role).values_list("user_id", flat=True))
    applicants = []
    for a in apps_:
        u = a.freelancer.user
        cited = [{"link": c.item.link, "role_on_item": c.item.role_on_item, "verification": c.item.verification} for c in a.cited_items.all()]
        applicants.append({"id": a.id, "freelancer_id": a.freelancer_id, "name": full_name(u), "tier": a.freelancer.tier,
                           "proposed_rate": a.proposed_rate, "match_score": a.match_score, "status": a.status,
                           "rating": ratings.get(u.id), "skills": skills.get(u.id, []), "available": u.id not in busy, "cited": cited})
    invites = list(o.invitations.select_related("freelancer__user"))
    invited = {i.freelancer_id for i in invites}
    applied = {a["freelancer_id"] for a in applicants}
    can_invite = [{"id": f.id, "name": full_name(f.user), "tier": f.tier}
                  for f in FreelancerProfile.objects.filter(tier__in=VETTED_TIERS).select_related("user")
                  if f.id not in invited and f.id not in applied]
    return {**OpenRoleCardSerializer(o).data, "window": {"from_time": start, "to_time": end}, "applicants": applicants,
            "invitations": [{"id": i.id, "name": full_name(i.freelancer.user), "status": i.status, "expires_at": i.expires_at} for i in invites],
            "can_invite": can_invite}


# ---------------------------------------------------------------- deliverable slots

def deliverable_row(d: Deliverable) -> dict:
    """A deliverable slot with its editor and latest version. Expects versions prefetched (or not: one query each)."""
    versions = sorted(d.versions.all(), key=lambda v: (v.version_no, v.id))
    v = versions[-1] if versions else None
    p = d.project
    return {"id": d.id, "project_id": d.project_id, "project": p.title, "project_stage": p.stage, "name": d.name, "type": d.type,
            "status": d.status, "due_date": d.due_date, "editor_id": d.editor_id, "editor": full_name(d.editor) if d.editor else None,
            "versions": len(versions), "can_delete": not versions, "final_allowed": final_link_allowed(p),
            "latest": {"id": v.id, "version_no": v.version_no, "proof_link": v.proof_link, "final_link": v.final_link,
                       "link_status": v.link_status, "visibility": v.visibility} if v else None}
