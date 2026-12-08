from django.urls import path

from .views import FreelancerDashboardView

urlpatterns = [
    path("dashboard/", FreelancerDashboardView.as_view(), name="freelancer-dashboard"),
]
