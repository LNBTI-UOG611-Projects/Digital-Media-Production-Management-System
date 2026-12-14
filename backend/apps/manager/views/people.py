from datetime import date, timedelta

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import Certification, User
from apps.assignments.models import Assignment
from apps.employees.models import EmployeeProfile, LeaveRequest
from apps.freelancers.models import FreelancerProfile, PortfolioItem
from apps.reports.services import _midnight, week_schedule

from ..common import find, need, ratings_by_user, skills_by_user, to_date, to_dt
from ..exceptions import RuleViolation
from ..filters import FreelancerFilter, LeaveFilter
from ..serializers import (EmployeeRowSerializer, FreelancerRowSerializer, LeaveRowSerializer, cert_row, employee_certs, employee_payload,
                           freelancer_payload, schedule_payload)
from ..services import people
from ..services.schedule import month_schedule
from ..services.rules import ACTIVE
from .base import ManagerViewSet


class EmployeeViewSet(ManagerViewSet):
    """employees/ and employees/<user id>/ (the pk is the employee's user id): GET, PATCH day_rate/notes/skills,
    deactivate/ (reason), reactivate/. Employees are created by the owner, not here (no POST)."""
    queryset = EmployeeProfile.objects.select_related("user")

    def get_object(self):
        p = self.get_queryset().filter(user_id=self.kwargs["pk"]).first()
        if p is None:
            raise RuleViolation("Employee not found.", status=404, code="not_found")
        return p

    def list(self, request):
        today = timezone.localdate()
        load = {w["name"]: w["percent"] for w in week_schedule(today)["workload"]}
        profiles = list(EmployeeProfile.objects.select_related("user").order_by("user__first_name")
                        .annotate(pending=Count("leave_requests", filter=Q(leave_requests__status="pending"))))
        ids = [p.user_id for p in profiles]
        context = {"skills": skills_by_user(ids), "ratings": ratings_by_user(ids), "certs": employee_certs(ids, today), "load": load}
        return Response({"results": EmployeeRowSerializer(profiles, many=True, context=context).data})

    def retrieve(self, request, pk=None):
        return Response(employee_payload(self.get_object()))

    def partial_update(self, request, pk=None):
        return Response(employee_payload(people.update_employee(self.get_object(), request.data, request.user)))

    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None):
        u = people.deactivate_person(self.get_object().user, request.data.get("reason"), request.user)
        return Response({"id": u.id, "status": u.status})

    @action(detail=True, methods=["post"])
    def reactivate(self, request, pk=None):
        u = people.reactivate_person(self.get_object().user, request.user)
        return Response({"id": u.id, "status": u.status})


class LicenceViewSet(ManagerViewSet):
    """licences/ (POST user, name, expiry_date), licences/<pk>/ (PATCH name / expiry_date to renew, DELETE)."""
    queryset = Certification.objects.select_related("user")

    def create(self, request):
        need(request.data, "user")
        c = people.add_licence(find(User, request.data["user"]), request.data, request.user)
        return Response(cert_row(c, timezone.localdate()), status=201)

    def partial_update(self, request, pk=None):
        return Response(cert_row(people.update_licence(self.get_object(), request.data, request.user), timezone.localdate()))

    def destroy(self, request, pk=None):
        people.remove_licence(self.get_object(), request.user)
        return Response(status=204)


class LeaveViewSet(ManagerViewSet):
    """leave/ (?status= pending by default, or all) with each request's clashing jobs; POST (record approved leave: employee = user id,
    from_date, to_date, reason); leave/<pk>/ (PATCH dates/reason of approved leave); decision/, cancel/; clashes/?employee=&from_date=&to_date=."""
    queryset = LeaveRequest.objects.all()
    filterset_class = LeaveFilter

    def list(self, request):
        requests = list(self.filter_queryset(LeaveRequest.objects.select_related("employee__user").order_by("from_date")))
        jobs: dict[int, list] = {}  # every active job of these employees in the overall date range, loaded once
        if requests:
            lo = _midnight(min(lv.from_date for lv in requests))
            hi = _midnight(max(lv.to_date for lv in requests) + timedelta(days=1))
            for a in (Assignment.objects.filter(ACTIVE, user_id__in={lv.employee.user_id for lv in requests}, from_time__lt=hi, to_time__gt=lo)
                      .select_related("project_role__project")):
                jobs.setdefault(a.user_id, []).append(a)
        busy = {}
        for lv in requests:
            start, end = _midnight(lv.from_date), _midnight(lv.to_date + timedelta(days=1))
            busy[lv.id] = [a for a in jobs.get(lv.employee.user_id, []) if a.from_time < end and a.to_time > start]
        per_status = dict(LeaveRequest.objects.values("status").annotate(n=Count("id")).values_list("status", "n"))
        return Response({"results": LeaveRowSerializer(requests, many=True, context={"busy": busy}).data,
                         "counts": {s: per_status.get(s, 0) for s in ("pending", "approved", "rejected", "cancelled")},
                         "employees": [{"id": p.user_id, "name": p.user.get_full_name() or p.user.username}
                                       for p in EmployeeProfile.objects.filter(user__status="active").select_related("user").order_by("user__first_name")]})

    def create(self, request):
        need(request.data, "employee")
        lv, clashes = people.record_leave(self._employee(request.data["employee"]), request.data, request.user)
        return Response({"id": lv.id, "status": lv.status, "conflicts": people.clash_rows(clashes)}, status=201)

    def partial_update(self, request, pk=None):
        lv, clashes = people.update_leave(self.get_object(), request.data, request.user)
        return Response({"id": lv.id, "status": lv.status, "conflicts": people.clash_rows(clashes)})

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        lv = people.cancel_leave(self.get_object(), request.data.get("reason"), request.user)
        return Response({"id": lv.id, "status": lv.status})

    @action(detail=False, methods=["get"])
    def clashes(self, request):
        """The jobs an employee has on those days, to warn before recording leave."""
        q = request.query_params
        need(q, "employee", "from_date", "to_date")
        start, end = to_date(q["from_date"], "from_date"), to_date(q["to_date"], "to_date")
        if end < start:
            return Response({"conflicts": []})
        return Response({"conflicts": people.clash_rows(people.leave_clashes(self._employee(q["employee"]), start, end))})

    @staticmethod
    def _employee(user_id):
        p = EmployeeProfile.objects.select_related("user").filter(user_id=user_id).first() if str(user_id).isdigit() else None
        if p is None:
            raise RuleViolation("Choose an employee.", field="employee", code="not_found")
        return p

    @action(detail=True, methods=["post"])
    def decision(self, request, pk=None):
        lv = people.decide_leave(self.get_object(), request.data.get("decision"), request.user)
        return Response({"id": lv.id, "status": lv.status})


class FreelancerViewSet(ManagerViewSet):
    """freelancers/ (?tier=), freelancers/<pk>/ (profile id; PATCH day_rate/notes/skills), tier/, deactivate/, reactivate/."""
    queryset = FreelancerProfile.objects.select_related("user")
    filterset_class = FreelancerFilter

    def list(self, request):
        qs = self.filter_queryset(FreelancerProfile.objects.select_related("user").order_by("user__first_name"))
        profiles = list(qs.annotate(
            portfolio_total=Count("portfolio_items", distinct=True),
            portfolio_verified=Count("portfolio_items", filter=Q(portfolio_items__verification="verified"), distinct=True),
        ))
        ids = [f.user_id for f in profiles]
        jobs = dict(Assignment.objects.filter(user_id__in=ids, status="completed").values("user_id").annotate(n=Count("id")).values_list("user_id", "n"))
        context = {"skills": skills_by_user(ids), "ratings": ratings_by_user(ids), "jobs": jobs}
        per_tier = dict(FreelancerProfile.objects.values("tier").annotate(n=Count("id")).values_list("tier", "n"))
        return Response({"results": FreelancerRowSerializer(profiles, many=True, context=context).data,
                         "tiers": people.TIERS, "counts": {t: per_tier.get(t, 0) for t in people.TIERS}})

    def retrieve(self, request, pk=None):
        return Response(freelancer_payload(self.get_object(), people.TIERS))

    def partial_update(self, request, pk=None):
        f = people.update_freelancer(self.get_object(), request.data, request.user)
        return Response(freelancer_payload(f, people.TIERS))

    @action(detail=True, methods=["post"])
    def tier(self, request, pk=None):
        f = people.set_freelancer_tier(self.get_object(), request.data.get("tier"), request.data.get("reason"), request.user)
        return Response({"id": f.id, "tier": f.tier})

    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None):
        u = people.deactivate_person(self.get_object().user, request.data.get("reason"), request.user)
        return Response({"id": u.id, "status": u.status})

    @action(detail=True, methods=["post"])
    def reactivate(self, request, pk=None):
        u = people.reactivate_person(self.get_object().user, request.user)
        return Response({"id": u.id, "status": u.status})


class PortfolioItemViewSet(ManagerViewSet):
    """portfolio-items/ (POST freelancer, link, role_on_item, tags), <pk>/ (PATCH, DELETE unless cited), <pk>/review/."""
    queryset = PortfolioItem.objects.select_related("freelancer__user")

    @staticmethod
    def row(i):
        return {"id": i.id, "link": i.link, "role_on_item": i.role_on_item, "tags": i.tags, "verification": i.verification}

    def create(self, request):
        need(request.data, "freelancer")
        item = people.add_portfolio_item(find(FreelancerProfile, request.data["freelancer"]), request.data, request.user)
        return Response(self.row(item), status=201)

    def partial_update(self, request, pk=None):
        return Response(self.row(people.update_portfolio_item(self.get_object(), request.data, request.user)))

    def destroy(self, request, pk=None):
        people.remove_portfolio_item(self.get_object(), request.user)
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        item = people.review_portfolio(self.get_object(), request.data, request.user)
        return Response({"id": item.id, "verification": item.verification}, status=201)


class ScheduleViewSet(ManagerViewSet):
    """schedule/?date= : the week containing that date (default this week).
    schedule/?month=YYYY-MM : the month calendar (each day's jobs, leave, bookings and double bookings)."""

    def list(self, request):
        month = request.query_params.get("month")
        if month is not None:
            try:
                start = date.fromisoformat(f"{month}-01")
            except ValueError:
                raise RuleViolation("Give the month as YYYY-MM.", field="month", code="bad_input")
            return Response({**month_schedule(start), "today": timezone.localdate().isoformat()})
        raw = request.query_params.get("date")
        ref = to_dt(raw, "date").date() if raw else timezone.localdate()
        return Response(schedule_payload(ref))
