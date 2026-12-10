from django.utils import timezone
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import User
from apps.deliverables.models import Deliverable, DeliverableVersion
from apps.projects.models import Project
from apps.resources.models import OPEN_MAINTENANCE, Equipment, EquipmentBooking, EquipmentKit, MaintenanceLog, Studio, StudioBooking

from ..common import find, need, to_dt
from ..filters import DeliverableFilter, EquipmentBookingFilter, MaintenanceFilter, StudioBookingFilter
from ..serializers import EquipmentBookingRowSerializer, EquipmentRowSerializer, StudioBookingRowSerializer, VersionRowSerializer, deliverable_row
from ..services import deliverables, ops
from ..services.rules import QC_PENDING
from .base import ManagerViewSet


class DeliverableViewSet(ManagerViewSet):
    """deliverables/ (?queue=pending by default: versions waiting for quality control) and deliverables/<version pk>/qc/."""
    queryset = DeliverableVersion.objects.all()
    filterset_class = DeliverableFilter

    def list(self, request):
        qs = self.filter_queryset(DeliverableVersion.objects.select_related("deliverable__project", "submitted_by")
                                  .prefetch_related("comments__author").order_by("-created_at"))
        return Response({"results": VersionRowSerializer(qs, many=True).data, "pending": DeliverableVersion.objects.filter(**QC_PENDING).count()})

    @action(detail=True, methods=["post"])
    def qc(self, request, pk=None):
        v = ops.approve_deliverable(self.get_object(), request.data.get("decision"), request.data.get("comments"), request.user)
        return Response({"id": v.id, "visibility": v.visibility})


def _open_projects():
    return [{"id": p.id, "title": p.title} for p in Project.objects.exclude(stage__in=("paid", "closed", "cancelled")).order_by("title")]


class DeliverableSlotViewSet(ManagerViewSet):
    """deliverable-slots/ (GET ?project=, POST project, name, type, due_date, editor), <pk>/ (PATCH name, type, due_date, editor,
    proof_link, final_link; DELETE if nothing was submitted), <pk>/reassign/ (editor)."""
    queryset = Deliverable.objects.select_related("project", "editor")

    def list(self, request):
        qs = Deliverable.objects.select_related("project", "editor").prefetch_related("versions").order_by("due_date", "id")
        project = request.query_params.get("project")
        if project:
            qs = qs.filter(project_id=project if str(project).isdigit() else 0)
        else:
            qs = qs.exclude(project__stage__in=("closed", "cancelled"))
        editors = User.objects.filter(role="employee", status="active").order_by("first_name")
        return Response({"results": [deliverable_row(d) for d in qs], "types": deliverables.TYPES,
                         "editors": [{"id": u.id, "name": u.get_full_name() or u.username} for u in editors],
                         "projects": [{"id": p.id, "title": p.title} for p in Project.objects.exclude(stage__in=("closed", "cancelled")).order_by("title")]})

    def create(self, request):
        need(request.data, "project")
        d = deliverables.create_deliverable(find(Project, request.data["project"]), request.data, request.user)
        return Response(deliverable_row(d), status=201)

    def partial_update(self, request, pk=None):
        return Response(deliverable_row(deliverables.update_deliverable(self.get_object(), request.data, request.user)))

    def destroy(self, request, pk=None):
        deliverables.delete_deliverable(self.get_object(), request.user)
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def reassign(self, request, pk=None):
        return Response(deliverable_row(deliverables.reassign_editor(self.get_object(), request.data.get("editor"), request.user)))


class EquipmentViewSet(ManagerViewSet):
    """equipment/ (GET items, kits, studios; POST item), equipment/<pk>/ (PATCH details or status, DELETE: delete or retire),
    equipment/<pk>/history/ (bookings, check-outs, damage, maintenance)."""
    queryset = Equipment.objects.all()

    def list(self, request):
        now = timezone.now()
        live: dict[int, list] = {}  # every booking that is not over yet, loaded once for all items
        for b in (EquipmentBooking.objects.filter(status__in=("reserved", "checked_out"), to_time__gte=now)
                  .select_related("project").order_by("from_time")):
            live.setdefault(b.equipment_id, []).append(b)
        maint = {}
        for m in MaintenanceLog.objects.filter(status__in=OPEN_MAINTENANCE).order_by("-service_date"):
            maint[m.equipment_id] = m  # latest-first, so the earliest open record is kept
        items = EquipmentRowSerializer(Equipment.objects.select_related("kit").order_by("category", "serial_no"), many=True,
                                       context={"live": live, "maint": maint, "now": now}).data
        upcoming_of = {}
        for b in StudioBooking.objects.filter(to_time__gte=now, status="booked").select_related("project").order_by("-from_time"):
            upcoming_of[b.studio_id] = b  # walking latest-first, so the earliest one is kept
        studios = []
        for s in Studio.objects.order_by("-is_active", "name"):
            up = upcoming_of.get(s.id)
            studios.append({"id": s.id, "name": s.name, "type": s.type, "hourly_rate": s.hourly_rate, "is_active": s.is_active,
                            "next_booking": {"project": up.project.title, "from_time": up.from_time, "to_time": up.to_time} if up else None})
        return Response({"items": items, "kits": [{"id": k.id, "name": k.name} for k in EquipmentKit.objects.order_by("name")],
                         "studios": studios, "statuses": ops.EQUIPMENT_STATUS, "studio_types": ops.STUDIO_TYPES})

    def create(self, request):
        return Response({"id": ops.add_equipment(request.data, request.user).id}, status=201)

    def partial_update(self, request, pk=None):
        e = ops.update_equipment(self.get_object(), request.data, request.user)
        return Response({"id": e.id, "status": e.status})

    def destroy(self, request, pk=None):
        return Response(ops.remove_equipment(self.get_object(), request.user))

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        e = self.get_object()
        return Response({"item": {"id": e.id, "name": ops.item_label(e), "serial_no": e.serial_no, "status": e.status}, **ops.equipment_history(e)})


class MaintenanceViewSet(ManagerViewSet):
    """maintenance/ (GET ?status=open|scheduled|in_progress|completed&equipment=; POST equipment, service_date, status, notes),
    maintenance/<pk>/ (PATCH service_date, status, notes), maintenance/<pk>/complete/ (POST completed_on, notes)."""
    queryset = MaintenanceLog.objects.select_related("equipment")
    filterset_class = MaintenanceFilter

    @staticmethod
    def row(m):
        return {"id": m.id, "equipment_id": m.equipment_id, "item": ops.item_label(m.equipment), "service_date": m.service_date,
                "status": m.status, "completed_on": m.completed_on, "notes": m.notes}

    def list(self, request):
        qs = self.filter_queryset(MaintenanceLog.objects.select_related("equipment").order_by("-service_date", "-id"))
        return Response({"results": [self.row(m) for m in qs]})

    def create(self, request):
        need(request.data, "equipment")
        m = ops.schedule_maintenance(find(Equipment, request.data["equipment"]), request.data, request.user)
        return Response(self.row(m), status=201)

    def partial_update(self, request, pk=None):
        return Response(self.row(ops.update_maintenance(self.get_object(), request.data, request.user)))

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        return Response(self.row(ops.complete_maintenance(self.get_object(), request.data, request.user)))


class EquipmentBookingViewSet(ManagerViewSet):
    """equipment-bookings/ (GET ?status=&equipment=, POST reserve), <pk>/ (PATCH move), cancel/, check-out/, check-in/."""
    queryset = EquipmentBooking.objects.select_related("equipment", "project")
    filterset_class = EquipmentBookingFilter

    def list(self, request):
        qs = self.filter_queryset(EquipmentBooking.objects.select_related("equipment", "project").order_by("from_time"))
        return Response({"results": EquipmentBookingRowSerializer(qs, many=True, context={"now": timezone.now()}).data,
                         "projects": _open_projects()})

    def create(self, request):
        d = request.data
        need(d, "equipment", "project", "from_time", "to_time")
        b = ops.book_equipment(find(Equipment, d["equipment"]), find(Project, d["project"]),
                               to_dt(d["from_time"], "from_time"), to_dt(d["to_time"], "to_time"), request.user)
        return Response({"id": b.id}, status=201)

    def partial_update(self, request, pk=None):
        b = ops.update_booking(self.get_object(), request.data, request.user)
        return Response({"id": b.id, "status": b.status})

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        b = ops.cancel_booking(self.get_object(), request.data.get("reason"), request.user)
        return Response({"id": b.id, "status": b.status})

    @action(detail=True, methods=["post"], url_path="check-out")
    def check_out(self, request, pk=None):
        b = ops.check_out(self.get_object(), request.user)
        return Response({"id": b.id, "status": b.status})

    @action(detail=True, methods=["post"], url_path="check-in")
    def check_in(self, request, pk=None):
        b = ops.check_in(self.get_object(), request.data.get("condition"), bool(request.data.get("damaged")), request.user)
        return Response({"id": b.id, "status": b.status, "equipment_status": b.equipment.status})


class StudioViewSet(ManagerViewSet):
    """studios/ (GET, POST name, type, hourly_rate), studios/<pk>/ (PATCH details and/or is_active)."""
    queryset = Studio.objects.all()

    @staticmethod
    def row(s):
        return {"id": s.id, "name": s.name, "type": s.type, "hourly_rate": s.hourly_rate, "is_active": s.is_active}

    def list(self, request):
        return Response({"results": [self.row(s) for s in Studio.objects.order_by("-is_active", "name")], "types": ops.STUDIO_TYPES})

    def create(self, request):
        return Response(self.row(ops.add_studio(request.data, request.user)), status=201)

    def partial_update(self, request, pk=None):
        return Response(self.row(ops.update_studio(self.get_object(), request.data, request.user)))


class StudioBookingViewSet(ManagerViewSet):
    """studio-bookings/ (GET ?status=&studio=, POST), <pk>/ (PATCH move), <pk>/cancel/."""
    queryset = StudioBooking.objects.select_related("studio", "project")
    filterset_class = StudioBookingFilter

    def list(self, request):
        qs = self.filter_queryset(StudioBooking.objects.select_related("studio", "project").order_by("from_time"))
        return Response({"results": StudioBookingRowSerializer(qs, many=True).data, "projects": _open_projects()})

    def create(self, request):
        d = request.data
        need(d, "studio", "project", "from_time", "to_time")
        b = ops.book_studio(find(Studio, d["studio"]), find(Project, d["project"]), to_dt(d["from_time"], "from_time"),
                            to_dt(d["to_time"], "to_time"), d.get("buffer_mins"), request.user)
        return Response({"id": b.id}, status=201)

    def partial_update(self, request, pk=None):
        b = ops.update_studio_booking(self.get_object(), request.data, request.user)
        return Response({"id": b.id, "status": b.status})

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        b = ops.cancel_studio_booking(self.get_object(), request.data.get("reason"), request.user)
        return Response({"id": b.id, "status": b.status})
