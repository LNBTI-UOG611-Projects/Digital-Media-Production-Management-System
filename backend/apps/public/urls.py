from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("packages", views.PackageViewSet, basename="public-package")
router.register("addons", views.AddOnViewSet, basename="public-addon")

urlpatterns = router.urls
