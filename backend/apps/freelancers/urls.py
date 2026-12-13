from django.urls import path
from rest_framework.routers import SimpleRouter

from .availability import AvailabilityView
from .photo import ProfilePhotoView
from .jobs import ApplyView, JobBoardView, WithdrawView
from .portfolio import PortfolioViewSet, ProfileView
from .views import FreelancerDashboardView

router = SimpleRouter()
router.register("portfolio", PortfolioViewSet, basename="freelancer-portfolio")

urlpatterns = [
    path("dashboard/", FreelancerDashboardView.as_view(), name="freelancer-dashboard"),
    path("profile/", ProfileView.as_view(), name="freelancer-profile"),
    path("profile/photo/", ProfilePhotoView.as_view(), name="freelancer-profile-photo"),
    path("availability/", AvailabilityView.as_view(), name="freelancer-availability"),
    path("jobs/", JobBoardView.as_view(), name="freelancer-jobs"),
    path("jobs/<int:pk>/apply/", ApplyView.as_view(), name="freelancer-apply"),
    path("applications/<int:pk>/withdraw/", WithdrawView.as_view(), name="freelancer-withdraw"),
    *router.urls,
]
