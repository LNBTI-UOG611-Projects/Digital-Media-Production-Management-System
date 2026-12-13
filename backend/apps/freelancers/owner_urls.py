from rest_framework.routers import SimpleRouter

from .owner_admin import FreelancerAdminViewSet

router = SimpleRouter()
router.register("", FreelancerAdminViewSet, basename="owner-freelancer")

urlpatterns = router.urls  # mounted at /api/owner/freelancers/
