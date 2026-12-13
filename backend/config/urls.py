"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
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
    path("api/auth/", include("apps.accounts.urls")),
    path("api/owner/freelancers/", include("apps.freelancers.owner_urls")),  # owner: tiers, blacklist, reinstate
    path("api/owner/projects/", include("apps.projects.owner_urls")),  # owner: projects and costing
    path("api/owner/", include("apps.reports.urls")),
    path("api/freelancer/", include("apps.freelancers.urls")),
    path("api/", include("apps.sales.urls")),
    path("api/", include("apps.accounts.user_urls")),  # owner: /api/users/, /api/roles/
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema")),
]

if settings.DEBUG:  # in development Django serves uploaded files itself
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
