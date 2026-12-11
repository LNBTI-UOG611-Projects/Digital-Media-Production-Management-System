from django.urls import path
from rest_framework.routers import DefaultRouter

from .user_admin import UserViewSet, roles

router = DefaultRouter()
router.include_root_view = False
router.register("users", UserViewSet, basename="user")

urlpatterns = [path("roles/", roles, name="roles"), *router.urls]
