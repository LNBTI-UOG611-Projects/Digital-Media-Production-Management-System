"""Rules used in more than one place, defined once.

The crew rules build on the word lists in apps.assignments.models (used by Assignment.clean), so "which roles are
employee-only" and "which roles freelancers may fill" exist in exactly one place.
"""
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import Certification
from apps.assignments.models import EMPLOYEE_ONLY, FREELANCER_OK
from apps.employees.models import LeaveRequest
from apps.freelancers.models import FreelancerProfile

from ..exceptions import RuleViolation

# ---- bookings
ACTIVE = ~Q(status__in=("cancelled", "declined"))  # an assignment that still holds the person's time
FREELANCER_ROLES = FREELANCER_OK
VETTED_TIERS = ("probation", "approved", "preferred")  # freelancers in any other tier cannot be booked or invited
UNVETTED_OR_BLOCKED = tuple(t for t in FreelancerProfile.Tier.values if t not in VETTED_TIERS)  # applicant, suspended, blacklisted

# ---- project stages
# After delivery the roles, crew and money of a project are history: they can be read but not changed.
LOCKED_STAGES = ("delivered", "paid", "closed", "cancelled")
# Closed and cancelled projects are archived: nothing on them can change (tasks and call sheets included).
ARCHIVED_STAGES = ("closed", "cancelled")

# ---- quality control and equipment
QC_PENDING = {"visibility": "internal"}  # a deliverable version waiting for the manager's check


def overdue_equipment(now=None) -> Q:
    """A checked-out booking whose return time has passed."""
    return Q(status="checked_out", to_time__lt=now or timezone.now())


def is_overdue_booking(booking, now) -> bool:
    return booking.status == "checked_out" and booking.to_time < now


# ---- equipment maintenance
# A maintenance record that is not completed takes its item out of use from its service date until it is completed:
# no booking may end on or after that date, and the item cannot be checked out once that date has come.
LIVE_BOOKING = ("reserved", "checked_out")  # an equipment booking that still holds the item


def blocking_maintenance(equipment, until):
    """The open maintenance record that stops `equipment` being used up to the datetime `until`, or None."""
    from apps.resources.models import OPEN_MAINTENANCE
    return (equipment.maintenance_logs.filter(status__in=OPEN_MAINTENANCE, service_date__lte=timezone.localtime(until).date())
            .order_by("service_date").first())


def ensure_no_maintenance(equipment, until, field="equipment"):
    """Refuse a booking (ending at `until`) or a check-out (until = now) while maintenance is open."""
    m = blocking_maintenance(equipment, until)
    if m:
        what = "is being serviced" if m.status == "in_progress" else f"is booked in for maintenance from {m.service_date:%d %b %Y}"
        raise RuleViolation(f"This item {what}, so it cannot be used until that is completed.", field=field, code="maintenance")


# ---- deliverables
PAID_STAGES = ("paid", "closed")  # the client has paid: only now may a final (unwatermarked) link be given


def final_link_allowed(project) -> bool:
    return project.stage in PAID_STAGES


# ---- licences
LICENCE_WARN_DAYS = 60  # a licence this close to expiry is flagged


def licence_state(expiry, today) -> str:
    """valid, expiring (within LICENCE_WARN_DAYS), expired, or no_expiry."""
    if not expiry:
        return "no_expiry"
    if expiry < today:
        return "expired"
    return "expiring" if (expiry - today).days <= LICENCE_WARN_DAYS else "valid"


def upcoming_work(user, now=None):
    """Active assignments of this person that have not ended yet."""
    from apps.assignments.models import Assignment
    return Assignment.objects.filter(ACTIVE, user=user, to_time__gt=now or timezone.now())


# ---- role types

def is_employee_only(role_type: str) -> bool:
    """Voice-over and presenting roles are for employees only."""
    rt = role_type.lower()
    return any(w in rt for w in EMPLOYEE_ONLY)


def is_freelancer_role_type(role_type: str) -> bool:
    """Photo and video kinds of role (photo, video, drone, camera): the only ones freelancers may fill."""
    rt = role_type.lower()
    return any(w in rt for w in FREELANCER_OK)


def freelancers_allowed(role) -> bool:
    """Freelancers may be offered this role: a large project, a photo/video kind of role, and not employee-only."""
    return role.project.is_large and is_freelancer_role_type(role.role_type) and not is_employee_only(role.role_type)


def needs_drone_licence(role_type: str) -> bool:
    return "drone" in role_type.lower()


# ---- people (bulk, so one query covers a whole list)

def on_leave_user_ids(user_ids, start, end) -> set[int]:
    """Employees with approved leave on any day of [start, end]."""
    first, last = timezone.localtime(start).date(), timezone.localtime(end).date()
    return set(LeaveRequest.objects.filter(employee__user_id__in=list(user_ids), status="approved", from_date__lte=last, to_date__gte=first)
               .values_list("employee__user_id", flat=True))


def licensed_user_ids(user_ids, day) -> set[int]:
    """People holding a drone licence still valid on that day."""
    return set(Certification.objects.filter(user_id__in=list(user_ids), name__icontains="drone", expiry_date__gte=day)
               .values_list("user_id", flat=True))


# ---- guards

def ensure_unlocked(project, what: str = "roles, crew and money"):
    """Refuse a change to a project's roles, crew or money once it has been delivered (or is closed/cancelled)."""
    if project.stage in LOCKED_STAGES:
        raise RuleViolation(f"This project is {project.stage.replace('_', ' ')}, so its {what} can no longer be changed.", code="locked_stage")


def ensure_not_archived(project):
    """Refuse any change to a closed or cancelled project."""
    if project.stage in ARCHIVED_STAGES:
        raise RuleViolation(f"This project is {project.stage}, so it can no longer be changed.", code="archived")
