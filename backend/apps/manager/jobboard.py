from datetime import timedelta

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Exists, OuterRef
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.assignments.models import Assignment
from apps.freelancers.models import FreelancerProfile, Invitation, JobApplication, OpenRole, PortfolioItem
from apps.projects.models import ProjectRole

from .common import ACTIVE, FREELANCER_ROLES, ratings_by_user, skills_by_user, audit, django_errors, full_name, get_obj, manager_api, need, notify, role_window

OPEN_STATES = ("submitted", "shortlisted", "offered")


def role_card(o):
    r = o.project_role
    apps_ = o.applications.all()
    return {"id": o.id, "project_id": r.project_id, "project": r.project.title, "role_type": r.role_type,
            "rate_min": o.rate_min, "rate_max": o.rate_max, "status": o.status,
            "applications": sum(1 for a in apps_ if a.status in OPEN_STATES), "invitations": o.invitations.count()}


@manager_api("GET", "POST")
def open_roles(request):
    if request.method == "GET":
        qs = OpenRole.objects.select_related("project_role__project").prefetch_related("applications", "invitations").order_by("-created_at")
        if status := request.query_params.get("status"):
            qs = qs.filter(status=status)
        postable = [{"id": r.id, "label": f"{r.project.title}: {r.role_type}"}
                    for r in (ProjectRole.objects.filter(project__is_large=True, open_role__isnull=True).select_related("project")
                              .annotate(filled=Exists(Assignment.objects.filter(ACTIVE, project_role=OuterRef("pk")))))
                    if any(w in r.role_type.lower() for w in FREELANCER_ROLES) and not r.filled]
        return Response({"results": [role_card(o) for o in qs], "postable_roles": postable})
    need(request.data, "project_role")
    role = get_obj(ProjectRole, request.data["project_role"])
    errors = {}
    if not role.project.is_large:
        errors["project_role"] = "Freelancers can only work on large projects."
    elif not any(w in role.role_type.lower() for w in FREELANCER_ROLES):
        errors["project_role"] = "Freelancers can only fill photography or videography roles."
    elif OpenRole.objects.filter(project_role=role).exists():
        errors["project_role"] = "This role is already on the job board."
    lo, hi = request.data.get("rate_min") or None, request.data.get("rate_max") or None
    if lo and hi and float(lo) > float(hi):
        errors["rate_max"] = "The maximum rate must be at least the minimum."
    if errors:
        raise ValidationError(errors)
    o = OpenRole.objects.create(project_role=role, rate_min=lo, rate_max=hi, status="open")
    audit(request.user, f"posted {role.role_type} on the job board", f"project {role.project_id}")
    return Response({"id": o.id}, status=201)


@manager_api("GET", "PATCH")
def open_role_detail(request, pk):
    o = get_obj(OpenRole, pk)
    if request.method == "PATCH":
        if request.data.get("status") not in ("open", "closed"):
            raise ValidationError({"status": "Use open or closed."})
        if o.status == "filled":
            raise ValidationError({"detail": "This role has already been filled."})
        o.status = request.data["status"]
        o.save(update_fields=["status", "updated_at"])
        return Response({"id": o.id, "status": o.status})
    role = o.project_role
    start, end = role_window(role.project)
    apps_ = list(o.applications.select_related("freelancer__user").prefetch_related("cited_items__item").order_by("-match_score", "id"))
    ids = [a.freelancer.user_id for a in apps_]
    skills, ratings = skills_by_user(ids), ratings_by_user(ids)
    busy = set(Assignment.objects.filter(ACTIVE, user_id__in=ids, from_time__lt=end, to_time__gt=start)
               .exclude(project_role=role).values_list("user_id", flat=True))
    applicants = []
    for a in apps_:
        u = a.freelancer.user
        cited = [{"link": c.item.link, "role_on_item": c.item.role_on_item, "verification": c.item.verification}
                 for c in a.cited_items.all()]
        applicants.append({"id": a.id, "freelancer_id": a.freelancer_id, "name": full_name(u), "tier": a.freelancer.tier,
                           "proposed_rate": a.proposed_rate, "match_score": a.match_score, "status": a.status,
                           "rating": ratings.get(u.id), "skills": skills.get(u.id, []),
                           "available": u.id not in busy, "cited": cited})
    invites = list(o.invitations.select_related("freelancer__user"))
    invitations = [{"id": i.id, "name": full_name(i.freelancer.user), "status": i.status, "expires_at": i.expires_at} for i in invites]
    invited = {i.freelancer_id for i in invites}
    applied = {a["freelancer_id"] for a in applicants}
    can_invite = [{"id": f.id, "name": full_name(f.user), "tier": f.tier}
                  for f in FreelancerProfile.objects.filter(tier__in=("probation", "approved", "preferred")).select_related("user")
                  if f.id not in invited and f.id not in applied]
    return Response({**role_card(o), "window": {"from_time": start, "to_time": end}, "applicants": applicants,
                     "invitations": invitations, "can_invite": can_invite})


@manager_api("POST")
def application_decide(request, pk):
    a = get_obj(JobApplication, pk)
    action = request.data.get("action")
    if action not in ("shortlist", "reject", "offer", "confirm"):
        raise ValidationError({"action": "Use shortlist, reject, offer or confirm."})
    o, u = a.open_role, a.freelancer.user
    if o.status != "open":
        raise ValidationError({"detail": "This role is no longer open."})
    if a.status in ("accepted", "rejected"):
        raise ValidationError({"detail": f"This application was already {a.status}."})
    project = o.project_role.project
    if action == "shortlist":
        a.status = "shortlisted"
    elif action == "reject":
        reason = (request.data.get("reason") or "").strip()
        if len(reason) < 3:
            raise ValidationError({"reason": "Give the applicant a short reason."})
        a.status = "rejected"
        notify(u, f"Your application for {o.project_role.role_type} on a project was not successful: {reason}")
    elif action == "offer":
        a.status = "offered"
        notify(u, f"You have been offered {o.project_role.role_type} on {project.title}. Please reply to accept.")
    else:  # confirm: the freelancer accepted, so create the assignment
        start, end = role_window(project)
        asg = Assignment(project_role=o.project_role, user=u, application=a, status="confirmed", from_time=start, to_time=end)
        try:
            asg.full_clean()
        except DjangoValidationError as exc:
            raise django_errors(exc)
        with transaction.atomic():
            asg.save()
            a.status = "accepted"
            o.status = "filled"
            o.save(update_fields=["status", "updated_at"])
            for other in o.applications.exclude(pk=a.pk).exclude(status__in=("accepted", "rejected")):
                other.status = "rejected"
                other.save(update_fields=["status", "updated_at"])
                notify(other.freelancer.user, f"The {o.project_role.role_type} role on {project.title} has been filled.")
            o.invitations.filter(status="pending").update(status="expired")
        notify(u, f"You are confirmed as {o.project_role.role_type} on {project.title}.")
    a.save(update_fields=["status", "updated_at"])
    audit(request.user, f"{action} for {full_name(u)}", f"project {project.id}")
    return Response({"id": a.id, "status": a.status})


@manager_api("POST")
def invite(request, pk):
    o = get_obj(OpenRole, pk)
    if o.status != "open":
        raise ValidationError({"detail": "This role is no longer open."})
    ids = request.data.get("freelancers") or []
    if not ids:
        raise ValidationError({"freelancers": "Choose at least one freelancer."})
    made = 0
    for f in FreelancerProfile.objects.filter(pk__in=ids, tier__in=("probation", "approved", "preferred")).select_related("user"):
        _, created = Invitation.objects.get_or_create(
            open_role=o, freelancer=f, defaults={"expires_at": timezone.now() + timedelta(hours=24), "status": "pending"})
        if created:
            made += 1
            notify(f.user, f"You are invited to apply for {o.project_role.role_type} on {o.project_role.project.title}. This invitation lasts 24 hours.")
    audit(request.user, f"invited {made} freelancer(s)", f"project {o.project_role.project_id}")
    return Response({"invited": made}, status=201)
