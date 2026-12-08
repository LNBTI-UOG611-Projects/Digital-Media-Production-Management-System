from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsFreelancer

from . import dashboard


class FreelancerDashboardView(APIView):
    """GET /api/freelancer/dashboard/  the signed-in freelancer's home page data. Freelancer only.

    Applicants (not yet approved) get only their application status and profile.
    """
    permission_classes = [IsFreelancer]

    def get(self, request):
        return Response(dashboard.build(request.user))
