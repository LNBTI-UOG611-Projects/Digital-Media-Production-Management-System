from datetime import timedelta

from django.db.models import Avg, Count, Q
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.accounts.models import Certification, User, UserSkill
from apps.assignments.models import Assignment
from apps.employees.models import EmployeeProfile, LeaveRequest, Timesheet
from apps.freelancers.models import FreelancerProfile, PortfolioItem, PortfolioReview
from apps.ratings.models import Rating
from apps.reports.services import _midnight, week_label, week_schedule

from .common import ACTIVE, audit, full_name, get_obj, manager_api, need, notify, ratings_by_user, skills_by_user, to_dt

TIERS = ("applicant", "probation", "approved", "preferred", "suspended", "blacklisted")
VERIFICATION = ("verified", "unverified", "doubtful")


def skills_of(user):
    return [{"name": s.skill.name, "level": s.level, "verified": s.verified} for s in UserSkill.objects.filter(user=user).select_related("skill")]


def avg_rating(user):
    value = Rating.objects.filter(assignment__user=user, rater_type="manager").aggregate(a=Avg("overall"))["a"]
    return round(float(value), 2) if value is not None else None


# ------------------------------------------------------------------ employees
@manager_api("GET")
def employee_list(request):
    today = timezone.localdate()
    load = {w["name"]: w["percent"] for w in week_schedule(today)["workload"]}
    profiles = list(EmployeeProfile.objects.select_related("user").order_by("user__first_name")
                    .annotate(pending=Count("leave_requests", filter=Q(leave_requests__status="pending"))))
    ids = [p.user_id for p in profiles]
    skills, ratings = skills_by_user(ids), ratings_by_user(ids)
    certs: dict[int, list] = {}
    for c in Certification.objects.filter(user_id__in=ids).order_by("id"):
        certs.setdefault(c.user_id, []).append({
            "name": c.name, "expiry_date": c.expiry_date, "expired": bool(c.expiry_date and c.expiry_date < today),
            "expiring": bool(c.expiry_date and today <= c.expiry_date <= today + timedelta(days=60))})
    out = []
    for p in profiles:
        u = p.user
        out.append({"id": u.id, "name": full_name(u), "job_title": p.job_title, "day_rate": p.day_rate, "status": u.status,
                    "skills": skills.get(u.id, []), "certifications": certs.get(u.id, []), "utilisation": load.get(full_name(u), 0),
                    "rating": ratings.get(u.id), "pending_leave": p.pending})
    return Response({"results": out})


@manager_api("GET")
def employee_detail(request, pk):
    p = EmployeeProfile.objects.filter(user_id=pk).select_related("user").first()
    if p is None:
        raise NotFound("Employee not found.")
    u = p.user
    today = timezone.localdate()
    work = Assignment.objects.filter(user=u).select_related("project_role__project").order_by("-from_time")[:10]
    return Response({
        "id": u.id, "name": full_name(u), "job_title": p.job_title, "day_rate": p.day_rate, "email": u.email, "phone": u.phone,
        "status": u.status, "skills": skills_of(u), "rating": avg_rating(u),
        "certifications": [{"name": c.name, "expiry_date": c.expiry_date, "expired": bool(c.expiry_date and c.expiry_date < today)} for c in Certification.objects.filter(user=u)],
        "assignments": [{"id": a.id, "project": a.project_role.project.title, "role": a.project_role.role_type,
                         "from_time": a.from_time, "to_time": a.to_time, "status": a.status} for a in work],
        "timesheets": [{"day": t.day, "hours": t.hours} for t in Timesheet.objects.filter(employee=p).order_by("-day")[:14]],
        "leave": [{"id": l.id, "from_date": l.from_date, "to_date": l.to_date, "status": l.status} for l in LeaveRequest.objects.filter(employee=p).order_by("-from_date")[:10]],
        "ratings": [{"project": r.assignment.project_role.project.title, "overall": r.overall, "comment": r.comment, "rater_type": r.rater_type}
                    for r in Rating.objects.filter(assignment__user=u).select_related("assignment__project_role__project").order_by("-created_at")[:10]],
    })


# ------------------------------------------------------------------ leave
@manager_api("GET")
def leave_list(request):
    status = request.query_params.get("status", "pending")
    qs = LeaveRequest.objects.select_related("employee__user").order_by("from_date")
    if status != "all":
        qs = qs.filter(status=status)
    requests = list(qs)
    jobs: dict[int, list] = {}  # every active job of these employees in the overall date range, loaded once
    if requests:
        lo = _midnight(min(l.from_date for l in requests))
        hi = _midnight(max(l.to_date for l in requests) + timedelta(days=1))
        for a in (Assignment.objects.filter(ACTIVE, user_id__in={l.employee.user_id for l in requests}, from_time__lt=hi, to_time__gt=lo)
                  .select_related("project_role__project")):
            jobs.setdefault(a.user_id, []).append(a)
    out = []
    for l in requests:
        start, end = _midnight(l.from_date), _midnight(l.to_date + timedelta(days=1))
        busy = [a for a in jobs.get(l.employee.user_id, []) if a.from_time < end and a.to_time > start]
        out.append({"id": l.id, "employee": full_name(l.employee.user), "job_title": l.employee.job_title,
                    "from_date": l.from_date, "to_date": l.to_date, "days": (l.to_date - l.from_date).days + 1, "status": l.status,
                    "conflicts": [{"project": a.project_role.project.title, "role": a.project_role.role_type, "from_time": a.from_time, "to_time": a.to_time} for a in busy]})
    per_status = dict(LeaveRequest.objects.values("status").annotate(n=Count("id")).values_list("status", "n"))
    counts = {s: per_status.get(s, 0) for s in ("pending", "approved", "rejected")}
    return Response({"results": out, "counts": counts})


@manager_api("POST")
def leave_decide(request, pk):
    l = get_obj(LeaveRequest, pk)
    decision = request.data.get("decision")
    if decision not in ("approve", "reject"):
        raise ValidationError({"decision": "Use approve or reject."})
    if l.status != "pending":
        raise ValidationError({"detail": f"This request was already {l.status}."})
    l.status = "approved" if decision == "approve" else "rejected"
    l.save(update_fields=["status", "updated_at"])
    who = full_name(l.employee.user)
    notify(l.employee.user, f"Your leave from {l.from_date:%d %b} to {l.to_date:%d %b} was {l.status}.")
    audit(request.user, f"{l.status} leave for {who}", f"leave request {l.id}")
    return Response({"id": l.id, "status": l.status})


# ------------------------------------------------------------------ freelancers
@manager_api("GET")
def freelancer_list(request):
    qs = FreelancerProfile.objects.select_related("user").order_by("user__first_name")
    if tier := request.query_params.get("tier"):
        qs = qs.filter(tier=tier)
    profiles = list(qs.annotate(
        portfolio_total=Count("portfolio_items", distinct=True),
        portfolio_verified=Count("portfolio_items", filter=Q(portfolio_items__verification="verified"), distinct=True),
    ))
    ids = [f.user_id for f in profiles]
    skills, ratings = skills_by_user(ids), ratings_by_user(ids)
    jobs = dict(Assignment.objects.filter(user_id__in=ids, status="completed").values("user_id").annotate(n=Count("id")).values_list("user_id", "n"))
    out = [{"id": f.id, "name": full_name(f.user), "tier": f.tier, "day_rate": f.day_rate, "location": f.location,
            "skills": skills.get(f.user_id, []), "rating": ratings.get(f.user_id),
            "portfolio_total": f.portfolio_total, "portfolio_verified": f.portfolio_verified, "jobs_done": jobs.get(f.user_id, 0)}
           for f in profiles]
    per_tier = dict(FreelancerProfile.objects.values("tier").annotate(n=Count("id")).values_list("tier", "n"))
    return Response({"results": out, "tiers": TIERS, "counts": {t: per_tier.get(t, 0) for t in TIERS}})


@manager_api("GET")
def freelancer_detail(request, pk):
    f = get_obj(FreelancerProfile, pk)
    u = f.user
    items = []
    for i in PortfolioItem.objects.filter(freelancer=f).prefetch_related("reviews__reviewer").order_by("id"):
        reviews = list(i.reviews.all())
        items.append({"id": i.id, "link": i.link, "role_on_item": i.role_on_item, "tags": i.tags, "verification": i.verification,
                      "average": round(sum(float(r.score) for r in reviews) / len(reviews), 2) if reviews else None,
                      "reviews": [{"score": r.score, "reviewer": full_name(r.reviewer)} for r in reviews]})
    return Response({
        "id": f.id, "name": full_name(u), "email": u.email, "phone": u.phone, "tier": f.tier, "status": u.status,
        "day_rate": f.day_rate, "location": f.location, "skills": skills_of(u), "rating": avg_rating(u),
        "portfolio": items, "tiers": TIERS,
        "assignments": [{"project": a.project_role.project.title, "role": a.project_role.role_type, "status": a.status, "from_time": a.from_time}
                        for a in Assignment.objects.filter(user=u).select_related("project_role__project").order_by("-from_time")[:10]],
    })


@manager_api("POST")
def portfolio_review(request, pk):
    item = get_obj(PortfolioItem, pk)
    need(request.data, "score", "verification")
    try:
        score = float(request.data["score"])
    except (TypeError, ValueError):
        raise ValidationError({"score": "Enter a number from 0 to 5."})
    if not 0 <= score <= 5:
        raise ValidationError({"score": "Enter a number from 0 to 5."})
    if request.data["verification"] not in VERIFICATION:
        raise ValidationError({"verification": "Use verified, unverified or doubtful."})
    PortfolioReview.objects.create(item=item, reviewer=request.user, score=score)
    item.verification = request.data["verification"]
    item.save(update_fields=["verification", "updated_at"])
    audit(request.user, f"marked a portfolio item {item.verification} ({score}/5)", f"freelancer {item.freelancer_id}")
    return Response({"id": item.id, "verification": item.verification}, status=201)


@manager_api("POST")
def freelancer_tier(request, pk):
    f = get_obj(FreelancerProfile, pk)
    tier = request.data.get("tier")
    if tier not in TIERS:
        raise ValidationError({"tier": f"Use one of: {', '.join(TIERS)}."})
    reason = (request.data.get("reason") or "").strip()
    if tier in ("suspended", "blacklisted") and len(reason) < 3:
        raise ValidationError({"reason": "Give a reason for suspending or blacklisting."})
    if f.tier == "blacklisted" and tier != "blacklisted" and request.user.role != "owner":
        raise PermissionDenied("Only the owner can reinstate a blacklisted freelancer.")
    old = f.tier
    f.tier = tier
    f.save(update_fields=["tier", "updated_at"])
    f.user.status = tier if tier in ("suspended", "blacklisted") else "active"
    f.user.save(update_fields=["status"])
    notify(f.user, f"Your freelancer status is now {tier}.")
    audit(request.user, f"changed {full_name(f.user)} from {old} to {tier}" + (f": {reason}" if reason else ""), f"freelancer {f.id}")
    return Response({"id": f.id, "tier": f.tier})


# ------------------------------------------------------------------ schedule
@manager_api("GET")
def schedule(request):
    raw = request.query_params.get("date")
    ref = to_dt(raw, "date").date() if raw else timezone.localdate()
    data = week_schedule(ref)
    from apps.resources.models import EquipmentBooking, StudioBooking
    monday = ref - timedelta(days=ref.weekday())
    start = _midnight(monday)
    end = _midnight(monday + timedelta(days=7))
    bookings = [{"kind": "Equipment", "what": f"{b.equipment.category} {b.equipment.serial_no}", "project": b.project.title, "project_id": b.project_id, "from_time": b.from_time, "to_time": b.to_time, "status": b.status}
                for b in EquipmentBooking.objects.filter(from_time__lt=end, to_time__gt=start).select_related("equipment", "project")]
    bookings += [{"kind": "Studio", "what": b.studio.name, "project": b.project.title, "project_id": b.project_id, "from_time": b.from_time, "to_time": b.to_time, "status": "booked"}
                 for b in StudioBooking.objects.filter(from_time__lt=end, to_time__gt=start).select_related("studio", "project")]
    jobs = [{"project": a.project_role.project.title, "project_id": a.project_role.project_id, "role": a.project_role.role_type, "person": full_name(a.user),
             "from_time": a.from_time, "to_time": a.to_time, "status": a.status}
            for a in sorted(data["assignments"], key=lambda a: a.from_time)]  # already loaded for the grid
    bookings.sort(key=lambda b: b["from_time"])
    sunday = data["sunday"]
    return Response({"week": {"start": monday.isoformat(), "end": sunday.isoformat(), "label": week_label(monday, sunday)},
                     "days": [f"{d:%a} {d.day}" for d in data["days"]], "schedule": data["schedule"], "assignments": jobs, "bookings": bookings})
