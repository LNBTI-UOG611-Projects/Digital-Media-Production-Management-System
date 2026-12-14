from rest_framework.decorators import action
from rest_framework.response import Response

from apps.projects.models import ProjectTemplate
from apps.sales.models import Enquiry

from ..services import bookings
from .base import ManagerViewSet


class BookingViewSet(ManagerViewSet):
    """bookings/ (GET ?request_type=&show=open|all&q=), bookings/<pk>/ (GET), bookings/<pk>/project/ (POST: start a project)."""
    queryset = Enquiry.objects.all()

    def list(self, request):
        return Response({"results": bookings.rows(request.query_params), "open": bookings.open_counts(),
                         "templates": list(ProjectTemplate.objects.order_by("name").values("id", "name"))})

    def retrieve(self, request, pk=None):
        return Response(bookings.row(self.get_object()))

    @action(detail=True, methods=["post"])
    def project(self, request, pk=None):
        p = bookings.project_from_booking(self.get_object(), request.data, request.user)
        return Response({"id": p.id}, status=201)
