
"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views.
"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView


def health(request):
    return JsonResponse({"status": "ok", "service": "lova-dms"})


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health),

    # Authentication
    path("api/auth/", include("apps.accounts.urls")),

    # Notifications
    path("api/notifications/", include("apps.notifications.urls")),

    # Owner APIs
    path(
        "api/owner/freelancers/",
        include("apps.freelancers.owner_urls")
    ),
    path(
        "api/owner/projects/",
        include("apps.projects.owner_urls")
    ),

    # Freelancer APIs
    path("api/freelancer/", include("apps.freelancers.urls")),

    # Sales and enquiries
    path("api/", include("apps.sales.urls")),

    # User management
    path("api/", include("apps.accounts.user_urls")),

    # API documentation
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path(
        "api/docs/",
        SpectacularSwaggerView.as_view(url_name="schema")
    ),

    # Reports: manager and owner dashboards
    path("api/", include("apps.reports.urls")),

    # Manager APIs
    path("api/manager/", include("apps.manager.urls")),
    path("api/public/", include("apps.public.urls")),    # public website (Member 1)
    path("api/client/", include("apps.clients.urls")),   # client portal (Member 1)
    path("api/", include("apps.employees.urls")),        # employee portal (Member 1)
    path("api/chat/", include("apps.chatbot.urls")),      # chatbot, public: guests and every role
]

if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT
    )