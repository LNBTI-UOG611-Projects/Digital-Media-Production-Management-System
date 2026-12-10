from django.urls import path

from .views import ManagerDashboardView, OwnerDashboardView

# Included at /api/ in config/urls.py.
urlpatterns = [
    path("manager/dashboard/", ManagerDashboardView.as_view(), name="manager-dashboard"),
    path("owner/dashboard/", OwnerDashboardView.as_view(), name="owner-dashboard"),
]
