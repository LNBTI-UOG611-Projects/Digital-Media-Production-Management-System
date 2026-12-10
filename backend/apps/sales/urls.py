from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import AddOnViewSet, EnquiryViewSet, PackageViewSet, QuotationViewSet, service_types

router = DefaultRouter(trailing_slash=True)
router.include_root_view = False
router.register("packages", PackageViewSet, basename="package")
router.register("addons", AddOnViewSet, basename="addon")
router.register("enquiries", EnquiryViewSet, basename="enquiry")
router.register("quotations", QuotationViewSet, basename="quotation")

urlpatterns = [
    path("service-types/", service_types, name="service-types"),
    *router.urls,
]
