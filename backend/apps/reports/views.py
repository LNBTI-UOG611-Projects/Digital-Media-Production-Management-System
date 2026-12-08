from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsOwner

from . import dashboard


class OwnerDashboardView(APIView):
    """GET /api/owner/dashboard/  everything the owner home page shows, in one call. Owner only."""
    permission_classes = [IsOwner]

    def get(self, request):
        return Response(dashboard.build(request.user))
