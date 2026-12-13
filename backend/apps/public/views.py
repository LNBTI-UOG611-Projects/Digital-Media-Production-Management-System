"""Public website API (Member 1). Read-only, no sign-in needed.

GET /api/public/packages/        GET /api/public/packages/{id}/
GET /api/public/addons/          GET /api/public/addons/{id}/
"""
from rest_framework import viewsets
from rest_framework.permissions import AllowAny

from apps.sales.models import AddOn, Package

from .serializers import PublicAddOnSerializer, PublicPackageSerializer


class PublicReadOnlyViewSet(viewsets.ReadOnlyModelViewSet):
    # No authentication: a visitor with an old or broken token must still see the public site.
    authentication_classes = []
    permission_classes = [AllowAny]


class PackageViewSet(PublicReadOnlyViewSet):
    queryset = Package.objects.order_by("base_price", "id")
    serializer_class = PublicPackageSerializer


class AddOnViewSet(PublicReadOnlyViewSet):
    queryset = AddOn.objects.order_by("price", "id")
    serializer_class = PublicAddOnSerializer
