"""Manager API routes (mounted at /api/manager/). Every URL is the same as before the move to ViewSets.

No root view and no format-suffix routes are added, and a ViewSet only gets the methods it defines,
so the router adds no endpoints the API did not already have.
"""
from rest_framework.routers import DefaultRouter

from .views.audit import AuditViewSet
from .views.billing import InvoiceViewSet, PaymentViewSet
from .views.bookings import BookingViewSet
from .views.clients import ClientViewSet, ContactViewSet, QuotationViewSet
from .views.jobboard import ApplicationViewSet, InvitationViewSet, OpenRoleViewSet
from .views.ops import DeliverableSlotViewSet, DeliverableViewSet, EquipmentBookingViewSet, EquipmentViewSet, MaintenanceViewSet, StudioBookingViewSet, StudioViewSet
from .views.people import EmployeeViewSet, FreelancerViewSet, LeaveViewSet, LicenceViewSet, PortfolioItemViewSet, ScheduleViewSet
from .views.projects import AssignmentViewSet, CallSheetViewSet, ProjectViewSet, RoleViewSet, TaskViewSet
from .views.ratings import RatingViewSet


class ManagerRouter(DefaultRouter):
    include_root_view = False
    include_format_suffixes = False


router = ManagerRouter()
# projects, their roles, crew, tasks and call sheets
router.register("projects", ProjectViewSet, basename="manager-project")
router.register("roles", RoleViewSet, basename="manager-role")
router.register("assignments", AssignmentViewSet, basename="manager-assignment")
router.register("tasks", TaskViewSet, basename="manager-task")
router.register("call-sheets", CallSheetViewSet, basename="manager-call-sheet")
# clients, quotations, billing
router.register("clients", ClientViewSet, basename="manager-client")
router.register("contacts", ContactViewSet, basename="manager-contact")
router.register("quotations", QuotationViewSet, basename="manager-quotation")
router.register("bookings", BookingViewSet, basename="manager-booking")
router.register("invoices", InvoiceViewSet, basename="manager-invoice")
router.register("payments", PaymentViewSet, basename="manager-payment")
# people
router.register("employees", EmployeeViewSet, basename="manager-employee")
router.register("licences", LicenceViewSet, basename="manager-licence")
router.register("leave", LeaveViewSet, basename="manager-leave")
router.register("freelancers", FreelancerViewSet, basename="manager-freelancer")
router.register("portfolio-items", PortfolioItemViewSet, basename="manager-portfolio-item")
router.register("schedule", ScheduleViewSet, basename="manager-schedule")
# job board
router.register("open-roles", OpenRoleViewSet, basename="manager-open-role")
router.register("applications", ApplicationViewSet, basename="manager-application")
router.register("invitations", InvitationViewSet, basename="manager-invitation")
# operations
router.register("deliverables", DeliverableViewSet, basename="manager-deliverable")
router.register("deliverable-slots", DeliverableSlotViewSet, basename="manager-deliverable-slot")
router.register("equipment", EquipmentViewSet, basename="manager-equipment")
router.register("equipment-bookings", EquipmentBookingViewSet, basename="manager-equipment-booking")
router.register("maintenance", MaintenanceViewSet, basename="manager-maintenance")
router.register("studios", StudioViewSet, basename="manager-studio")
router.register("studio-bookings", StudioBookingViewSet, basename="manager-studio-booking")
# ratings
router.register("ratings", RatingViewSet, basename="manager-rating")
# audit trail (read-only)
router.register("audit", AuditViewSet, basename="manager-audit")

urlpatterns = router.urls
