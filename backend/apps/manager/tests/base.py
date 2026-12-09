from django.test import override_settings

from apps.assignments.models import Assignment

from .testbase import DAY, ManagerCase, at


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])  # fast test users
class EditCase(ManagerCase):
    """ManagerCase plus PATCH/DELETE helpers and a quick way to book someone."""

    def patch(self, url, data=None, user=None):
        if user:
            self.api.force_authenticate(user)
        return self.api.patch(f"/api/manager/{url}", data or {}, format="json")

    def delete(self, url, user=None):
        if user:
            self.api.force_authenticate(user)
        return self.api.delete(f"/api/manager/{url}")

    def book(self, role, user, day=DAY, start=9, end=17, status="confirmed"):
        return Assignment.objects.create(project_role=role, user=user, from_time=at(day, start), to_time=at(day, end), status=status)

    def set_stage(self, project, stage):
        project.stage = stage
        project.save()
