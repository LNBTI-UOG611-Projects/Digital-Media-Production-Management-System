from rest_framework.routers import SimpleRouter

from .owner_costing import ProjectCostingViewSet

router = SimpleRouter()
router.register("", ProjectCostingViewSet, basename="owner-project")

urlpatterns = router.urls  # mounted at /api/owner/projects/
