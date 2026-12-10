from datetime import date

from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsOwner, IsOwnerOrManager

from . import dashboard
from .services import build_manager_dashboard


class ManagerDashboardView(APIView):
    """GET /api/manager/dashboard/?date=YYYY-MM-DD  (the date is optional, it defaults to today)."""
    permission_classes = [IsOwnerOrManager]

    def get(self, request):
        raw = request.query_params.get("date")
        try:
            ref = date.fromisoformat(raw) if raw else timezone.localdate()
        except ValueError:
            raise ValidationError({"date": "Use the format YYYY-MM-DD."})
        return Response(build_manager_dashboard(ref))


class OwnerDashboardView(APIView):
    """GET /api/owner/dashboard/  everything the owner home page shows, in one call. Owner only."""
    permission_classes = [IsOwner]

    def get(self, request):
        return Response(dashboard.build(request.user))
