from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("projects", views.ProjectViewSet, basename="client-project")
router.register("quotations", views.QuotationViewSet, basename="client-quotation")
router.register("invoices", views.InvoiceViewSet, basename="client-invoice")

urlpatterns = [
    path("dashboard/", views.DashboardView.as_view(), name="client-dashboard"),
    path("enquiries/", views.EnquiryView.as_view(), name="client-enquiries"),
    path("deliverables/<int:pk>/approve/", views.DeliverableActionsView.as_view(), {"action": "approve"}, name="client-deliverable-approve"),
    path("deliverables/<int:pk>/request-changes/", views.DeliverableActionsView.as_view(), {"action": "request_changes"}, name="client-deliverable-changes"),
    path("quotations/<int:pk>/respond/", views.QuotationRespondView.as_view(), name="client-quotation-respond"),
    path("assignments/<int:pk>/rate/", views.RateAssignmentView.as_view(), name="client-rate"),
    path("chat/", views.ChatView.as_view(), name="client-chat"),
    path("chat/<int:pk>/", views.ChatSessionView.as_view(), name="client-chat-session"),
    path("chat/<int:pk>/handover/", views.ChatHandoverView.as_view(), name="client-chat-handover"),
    *router.urls,
]
