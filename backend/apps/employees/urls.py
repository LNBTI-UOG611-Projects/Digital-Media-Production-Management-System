from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("tasks", views.TaskViewSet, basename="employee-task")
router.register("call-sheets", views.CallSheetViewSet, basename="employee-call-sheet")
router.register("deliverables", views.DeliverableViewSet, basename="employee-deliverable")
router.register("leave-requests", views.LeaveRequestViewSet, basename="employee-leave")
router.register("timesheets", views.TimesheetViewSet, basename="employee-timesheet")
router.register("expense-claims", views.ExpenseClaimViewSet, basename="employee-expense-claim")

urlpatterns = [
    path("employee/dashboard/", views.DashboardView.as_view(), name="employee-dashboard"),
    path("schedule/me/", views.ScheduleView.as_view(), name="employee-schedule"),
    path("assignments/<int:pk>/check-in/", views.CheckInView.as_view(), name="employee-check-in"),
    path("ratings/me/summary/", views.MyRatingSummaryView.as_view(), name="employee-rating-summary"),
    *router.urls,
]
