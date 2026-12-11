"""The freelancer job board.

GET  /api/freelancer/jobs/                         open roles this freelancer can apply for, plus the ones they applied for
POST /api/freelancer/jobs/{open_role_id}/apply/    {proposed_rate, portfolio_items: [ids]}
POST /api/freelancer/applications/{id}/withdraw/   take back an application that is not decided yet

Roles are anonymous: no client and no project title until the freelancer is booked.
A role is on the board when it is open, on a large project that has not started, is a photo/video kind of role
(apps.assignments.models.FREELANCER_OK), and its application deadline (if the manager set one) has not passed.
The manager side (shortlist, offer, confirm) decides applications.
"""
from decimal import Decimal

from django.db import transaction
from django.db.models import Avg, Q
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.assignments.models import FREELANCER_OK, Assignment
from apps.notifications.models import Notification
from apps.ratings.models import Rating
from apps.reports import audit
from core.permissions import IsFreelancer

from .models import ApplicationPortfolio, FreelancerProfile, JobApplication, OpenRole, PortfolioItem

WORKING_TIERS = (FreelancerProfile.Tier.PROBATION, FreelancerProfile.Tier.APPROVED, FreelancerProfile.Tier.PREFERRED)
WAITING = ("submitted", "shortlisted")       # can still be withdrawn by the freelancer
UNDECIDED = ("submitted", "shortlisted", "offered")
INACTIVE_ASSIGNMENT = ("cancelled", "declined")
MAX_CITED = 5

# deadline and requirements are added to OpenRole on the manager side (job board posting). Use them when present.
_OPEN_ROLE_FIELDS = {f.name for f in OpenRole._meta.get_fields()}
HAS_DEADLINE = "deadline" in _OPEN_ROLE_FIELDS

NOT_WORKING_MESSAGE = {
    FreelancerProfile.Tier.APPLICANT: "Your profile is still being reviewed. You can apply for jobs once you are approved.",
    FreelancerProfile.Tier.SUSPENDED: "Your account is suspended, so you cannot apply for jobs right now.",
    FreelancerProfile.Tier.BLACKLISTED: "Your account cannot apply for jobs. Contact the studio if you think this is a mistake.",
}


def board_roles(today=None):
    """Open roles any working freelancer may see on the board."""
    today = today or timezone.localdate()
    role_match = Q()
    for keyword in FREELANCER_OK:
        role_match |= Q(project_role__role_type__icontains=keyword)
    qs = (OpenRole.objects.filter(role_match, status="open", project_role__project__is_large=True)
          .filter(Q(project_role__project__start_date__isnull=True) | Q(project_role__project__start_date__gte=today)))
    if HAS_DEADLINE:
        qs = qs.filter(Q(deadline__isnull=True) | Q(deadline__gt=timezone.now()))
    return qs.select_related("project_role__project__template")


def _money(v):
    return float(v) if v is not None else None


def role_dates(project):
    """The days the role covers, from the project's dates."""
    start, end = project.start_date, project.end_date or project.start_date
    return start, end


def clashes(user, start, end):
    """The freelancer is already booked for some of these days."""
    if not start:
        return False
    return (Assignment.objects.filter(user=user, from_time__date__lte=end, to_time__date__gte=start)
            .exclude(status__in=INACTIVE_ASSIGNMENT).exists())


def anonymous_role(o, user=None):
    role, project = o.project_role, o.project_role.project
    start, end = role_dates(project)
    out = {
        "open_role_id": o.id,
        "role_title": role.role_type,
        "project_type": project.template.name if project.template else None,
        "shoot_date": start.isoformat() if start else None,
        "end_date": end.isoformat() if end else None,
        "days": (end - start).days + 1 if start and end else None,
        "rate": _money(o.rate_max or role.rate or o.rate_min) or 0.0,
        "rate_min": _money(o.rate_min),
        "rate_max": _money(o.rate_max),
        "deadline": o.deadline.isoformat() if getattr(o, "deadline", None) else None,
        "requirements": getattr(o, "requirements", "") or "",
        "posted_at": o.created_at.isoformat(),
    }
    if user is not None:
        out["clash"] = clashes(user, start, end)
    return out


def match_score(profile, open_role, proposed_rate, cited):
    """0 to 100, so managers see the best fits first.
    Skills 40 (a skill that matches the role, more if verified), rating 30, rate 20, tier 10. Cited verified work adds a little."""
    role_words = {w for w in open_role.project_role.role_type.lower().replace("-", " ").split() if len(w) > 3}
    role_words |= {k for k in FREELANCER_OK if k in open_role.project_role.role_type.lower()}
    skills = list(profile.user.user_skills.select_related("skill"))
    matching = [s for s in skills if any(w in s.skill.name.lower() for w in role_words)]
    skill = 40 if any(s.verified for s in matching) else 25 if matching else 5

    avg = Rating.objects.filter(assignment__user=profile.user).aggregate(a=Avg("overall"))["a"]
    rating = float(avg) / 5 * 30 if avg is not None else 15

    top = open_role.rate_max or open_role.project_role.rate
    rate = 20 if top is None or proposed_rate <= top else 10 if proposed_rate <= top * Decimal("1.15") else 0

    tier = {"preferred": 10, "approved": 7, "probation": 4}.get(profile.tier, 0)
    bonus = min(sum(1 for i in cited if i.verification == "verified") * 2, 6)
    return Decimal(str(min(round(skill + rating + rate + tier + bonus, 2), 100)))


def _application(a):
    return {"id": a.id, "status": a.status, "proposed_rate": _money(a.proposed_rate), "applied_at": a.created_at.isoformat()}


def _profile(request):
    return FreelancerProfile.objects.filter(user=request.user).first()


class JobBoardView(APIView):
    permission_classes = [IsFreelancer]

    def get(self, request):
        profile = _profile(request)
        if profile is None or profile.tier not in WORKING_TIERS:
            tier = profile.tier if profile else FreelancerProfile.Tier.APPLICANT
            return Response({"can_apply": False, "message": NOT_WORKING_MESSAGE.get(tier, NOT_WORKING_MESSAGE["applicant"]),
                             "jobs": [], "portfolio": [], "day_rate": None})

        mine = {a.open_role_id: a for a in JobApplication.objects.filter(freelancer=profile).exclude(status="withdrawn")}
        booked_roles = set(Assignment.objects.filter(user=request.user).values_list("project_role_id", flat=True))
        jobs = []
        for o in board_roles().order_by("project_role__project__start_date", "id"):
            if o.project_role_id in booked_roles:
                continue
            row = anonymous_role(o, request.user)
            row["application"] = _application(mine[o.id]) if o.id in mine else None
            jobs.append(row)
        # Applications still being decided on roles that have left the board (e.g. closed) stay visible.
        shown = {j["open_role_id"] for j in jobs}
        for a in mine.values():
            if a.open_role_id not in shown and a.status in UNDECIDED:
                o = OpenRole.objects.select_related("project_role__project__template").get(pk=a.open_role_id)
                jobs.append({**anonymous_role(o, request.user), "application": _application(a), "closed": True})

        portfolio = [
            {"id": i.id, "link": i.link, "role_on_item": i.role_on_item, "tags": i.tags, "verified": i.verification == "verified"}
            for i in PortfolioItem.objects.filter(freelancer=profile).order_by("-verification", "-created_at")
        ]
        return Response({"can_apply": True, "message": "", "jobs": jobs, "portfolio": portfolio,
                         "day_rate": _money(profile.day_rate), "max_cited": MAX_CITED})


class ApplySerializer(serializers.Serializer):
    proposed_rate = serializers.DecimalField(max_digits=12, decimal_places=2)
    portfolio_items = serializers.ListField(child=serializers.IntegerField(), required=False, default=list)

    def validate_proposed_rate(self, v):
        if v <= 0:
            raise serializers.ValidationError("Enter your day rate for this job.")
        return v

    def validate_portfolio_items(self, ids):
        ids = list(dict.fromkeys(ids))
        if len(ids) > MAX_CITED:
            raise serializers.ValidationError(f"Choose up to {MAX_CITED} portfolio items.")
        items = list(PortfolioItem.objects.filter(freelancer=self.context["profile"], pk__in=ids))
        if len(items) != len(ids):
            raise serializers.ValidationError("Choose items from your own portfolio.")
        return items


class ApplyView(APIView):
    permission_classes = [IsFreelancer]

    @transaction.atomic
    def post(self, request, pk):
        profile = _profile(request)
        if profile is None or profile.tier not in WORKING_TIERS:
            return Response({"detail": NOT_WORKING_MESSAGE.get(profile.tier if profile else "applicant",
                                                               NOT_WORKING_MESSAGE["applicant"])}, status=status.HTTP_403_FORBIDDEN)
        o = board_roles().filter(pk=pk).select_related("project_role__project").first()
        if o is None:
            return Response({"detail": "This job is no longer open for applications."}, status=status.HTTP_409_CONFLICT)
        if JobApplication.objects.filter(open_role=o, freelancer=profile).exclude(status="withdrawn").exists():
            return Response({"detail": "You have already applied for this job."}, status=status.HTTP_409_CONFLICT)
        start, end = role_dates(o.project_role.project)
        if clashes(request.user, start, end):
            return Response({"detail": "You are already booked on some of these days, so you cannot apply."},
                            status=status.HTTP_409_CONFLICT)

        s = ApplySerializer(data=request.data, context={"profile": profile})
        s.is_valid(raise_exception=True)
        rate, cited = s.validated_data["proposed_rate"], s.validated_data["portfolio_items"]
        application = JobApplication.objects.create(open_role=o, freelancer=profile, proposed_rate=rate,
                                                    match_score=match_score(profile, o, rate, cited), status="submitted")
        ApplicationPortfolio.objects.bulk_create(ApplicationPortfolio(application=application, item=i) for i in cited)

        name = request.user.get_full_name() or request.user.username
        Notification.objects.bulk_create(
            Notification(user=m, message=f"{name} applied for {o.project_role.role_type} on {o.project_role.project.title}.")
            for m in User.objects.filter(role=User.Role.MANAGER, status="active"))
        audit.record(request.user, f"applied for {o.project_role.role_type} (open role #{o.pk})", "job application")
        return Response({**anonymous_role(o, request.user), "application": _application(application)},
                        status=status.HTTP_201_CREATED)


class WithdrawView(APIView):
    permission_classes = [IsFreelancer]

    @transaction.atomic
    def post(self, request, pk):
        a = JobApplication.objects.filter(pk=pk, freelancer__user=request.user).select_related("open_role__project_role").first()
        if a is None:
            return Response({"detail": "We could not find that application."}, status=status.HTTP_404_NOT_FOUND)
        if a.status not in WAITING:
            what = {"offered": "You have an offer for this job. Reply to the offer instead.",
                    "accepted": "You are already booked for this job.",
                    "rejected": "This application was already turned down.",
                    "withdrawn": "You already withdrew this application."}
            return Response({"detail": what.get(a.status, "This application can no longer be withdrawn.")},
                            status=status.HTTP_409_CONFLICT)
        a.status = "withdrawn"
        a.save(update_fields=["status", "updated_at"])
        audit.record(request.user, f"withdrew application for {a.open_role.project_role.role_type} "
                                   f"(open role #{a.open_role_id})", "job application")
        return Response(_application(a))
