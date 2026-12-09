from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response

from ..common import full_name
from ..services import audit
from .base import ManagerViewSet


class AuditPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


class AuditViewSet(ManagerViewSet):
    """GET audit/  read-only: overrides, cancellations, deletes and decisions, newest first.

    ?action=override|cancel|delete|decision  ?project=<id>  ?from=YYYY-MM-DD  ?to=YYYY-MM-DD  ?page=
    -> {"count", "next", "previous", "results": [{id, at, kind, kind_label, action, summary, reason, entity,
        project_id, project_title, user: {id, name, role} | null}], "kinds": [{value, label}]}
    """
    pagination_class = AuditPagination

    def list(self, request):
        page = self.paginate_queryset(audit.entries(request.query_params))
        titles = audit.project_titles(page)
        results = []
        for row in page:
            summary, reason = audit.split_reason(row.action)
            kind = audit.kind_of(row.action)
            pid = audit.project_id_of(row.entity)
            results.append({
                "id": row.id, "at": row.at_time, "kind": kind, "kind_label": audit.KIND_LABELS.get(kind, ""),
                "action": row.action, "summary": summary, "reason": reason, "entity": row.entity,
                "project_id": pid, "project_title": titles.get(pid) if pid else None,
                "user": {"id": row.user.id, "name": full_name(row.user), "role": row.user.role} if row.user else None,
            })
        response = self.get_paginated_response(results)
        response.data["kinds"] = [{"value": k, "label": v} for k, v in audit.KIND_LABELS.items()]
        return response

    @action(detail=False, methods=["get"])
    def projects(self, request):
        """GET audit/projects/  every project the trail mentions (cancelled ones too), for the project filter."""
        return Response({"results": audit.projects_in_trail()})
