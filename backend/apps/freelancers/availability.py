"""A freelancer's availability calendar.

GET  /api/freelancer/availability/   ?from=YYYY-MM-DD&to=YYYY-MM-DD  (default: this month and the next 11)
POST /api/freelancer/availability/   {days: ["2027-01-05", ...], available: true|false}

A day is "available" unless the freelancer marked it unavailable (an Availability row with is_free=False),
and "booked" when they have an assignment on it. Only unavailable days are stored: marking a day available
removes its row. Past days cannot change, and a booked day cannot be marked unavailable (the studio must
move the booking first).
"""
from datetime import date, timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.assignments.models import Assignment
from apps.reports import audit
from apps.scheduling.models import Availability
from core.permissions import IsFreelancer

from .models import FreelancerProfile

INACTIVE_ASSIGNMENT = ("cancelled", "declined")
MAX_RANGE_DAYS = 400
MAX_AHEAD_DAYS = 366
MAX_DAYS_PER_CHANGE = 200


def _month_start(d: date, add_months=0) -> date:
    m = d.month - 1 + add_months
    return date(d.year + m // 12, m % 12 + 1, 1)


def bookings_by_day(user, first: date, last: date):
    """{day: [booking, ...]} for the freelancer's assignments overlapping first..last (local dates)."""
    out: dict[date, list] = {}
    qs = (Assignment.objects.filter(user=user, from_time__date__lte=last, to_time__date__gte=first)
          .exclude(status__in=INACTIVE_ASSIGNMENT).select_related("project_role__project").order_by("from_time"))
    for a in qs:
        start, end = timezone.localtime(a.from_time), timezone.localtime(a.to_time)
        booking = {"assignment_id": a.id, "role_title": a.project_role.role_type,
                   "project_title": a.project_role.project.title, "status": a.status,
                   "from_time": start.isoformat(), "to_time": end.isoformat()}
        d = max(start.date(), first)
        while d <= min(end.date(), last):
            out.setdefault(d, []).append(booking)
            d += timedelta(days=1)
    return out


def _parse(value, field):
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        raise serializers.ValidationError({field: "Use a date like 2027-01-31."})


class ChangeSerializer(serializers.Serializer):
    days = serializers.ListField(child=serializers.DateField(), allow_empty=False)
    available = serializers.BooleanField()

    def validate_days(self, days):
        days = sorted(set(days))
        if len(days) > MAX_DAYS_PER_CHANGE:
            raise serializers.ValidationError(f"Change up to {MAX_DAYS_PER_CHANGE} days at a time.")
        today = timezone.localdate()
        if days[0] < today:
            raise serializers.ValidationError("Past days cannot be changed.")
        if days[-1] > today + timedelta(days=MAX_AHEAD_DAYS):
            raise serializers.ValidationError("You can plan up to a year ahead.")
        return days


class AvailabilityView(APIView):
    permission_classes = [IsFreelancer]

    def get(self, request):
        today = timezone.localdate()
        first = _parse(request.query_params["from"], "from") if "from" in request.query_params else _month_start(today)
        last = (_parse(request.query_params["to"], "to") if "to" in request.query_params
                else _month_start(today, 12) - timedelta(days=1))
        if last < first or (last - first).days > MAX_RANGE_DAYS:
            return Response({"detail": f"Ask for up to {MAX_RANGE_DAYS} days at a time."}, status=status.HTTP_400_BAD_REQUEST)

        unavailable = set(Availability.objects.filter(user=request.user, day__range=(first, last), is_free=False)
                          .values_list("day", flat=True))
        booked = bookings_by_day(request.user, first, last)
        days = []
        d = first
        while d <= last:
            state = "booked" if d in booked else "unavailable" if d in unavailable else "available"
            days.append({"date": d.isoformat(), "status": state, "marked_unavailable": d in unavailable,
                         "past": d < today, "bookings": booked.get(d, [])})
            d += timedelta(days=1)
        profile = FreelancerProfile.objects.filter(user=request.user).first()
        return Response({"from": first.isoformat(), "to": last.isoformat(), "today": today.isoformat(),
                         "can_edit": bool(profile and profile.tier != FreelancerProfile.Tier.BLACKLISTED),
                         "max_ahead_days": MAX_AHEAD_DAYS, "days": days})

    @transaction.atomic
    def post(self, request):
        profile = FreelancerProfile.objects.filter(user=request.user).first()
        if not profile or profile.tier == FreelancerProfile.Tier.BLACKLISTED:
            return Response({"detail": "Your account cannot change its availability."}, status=status.HTTP_403_FORBIDDEN)
        s = ChangeSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        days, available = s.validated_data["days"], s.validated_data["available"]

        if not available:
            booked = bookings_by_day(request.user, days[0], days[-1])
            clash = [d for d in days if d in booked]
            if clash:
                listed = ", ".join(d.strftime("%a %d %b") for d in clash[:5]) + (" and more" if len(clash) > 5 else "")
                return Response({"detail": f"You are booked on {listed}. Ask the studio to move the booking first.",
                                 "booked_days": [d.isoformat() for d in clash]}, status=status.HTTP_409_CONFLICT)
            existing = {a.day: a for a in Availability.objects.filter(user=request.user, day__in=days)}
            Availability.objects.filter(pk__in=[a.pk for a in existing.values() if a.is_free]).update(is_free=False)
            Availability.objects.bulk_create(Availability(user=request.user, day=d, is_free=False)
                                             for d in days if d not in existing)
        else:
            Availability.objects.filter(user=request.user, day__in=days).delete()

        audit.record(request.user, f"marked {len(days)} day{'s' if len(days) != 1 else ''} "
                                   f"{'available' if available else 'unavailable'} "
                                   f"({days[0]:%d %b %Y}{f' to {days[-1]:%d %b %Y}' if len(days) > 1 else ''})", "availability")
        return Response({"changed": [d.isoformat() for d in days], "available": available})
