from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import viewsets

from core.permissions import IsOwnerOrManager

from ..common import find


class ManagerViewSet(viewsets.GenericViewSet):
    """Owners and managers only (anyone else gets 403). Only the handlers a subclass defines are routed, so no PUT/DELETE
    appears unless written. A missing row gives {"detail": "<Model> <pk> was not found."} with 404, as always."""
    permission_classes = [IsOwnerOrManager]
    lookup_value_regex = r"\d+"
    filter_backends = [DjangoFilterBackend]

    def get_object(self):
        obj = find(self.get_queryset(), self.kwargs[self.lookup_url_kwarg or self.lookup_field])
        self.check_object_permissions(self.request, obj)
        return obj
