"""Freelancer management for the owner: tiers, suspension, blacklisting and reinstatement.

GET   /api/owner/freelancers/                  ?tier=blacklisted  ?search=<name, username, email or location>
GET   /api/owner/freelancers/{id}/             one freelancer, with upcoming work and the tier history
POST  /api/owner/freelancers/{id}/tier/        {tier, reason?}  approve or move between probation, approved, preferred
POST  /api/owner/freelancers/{id}/suspend/     {reason}         a pause: cannot apply or be booked; can be reinstated
POST  /api/owner/freelancers/{id}/blacklist/   {reason}         barred from work; open applications and invitations close
POST  /api/owner/freelancers/{id}/reinstate/   {reason, tier?}  lifts a suspension or blacklisting

{id} is the freelancer profile id. Suspended and blacklisted freelancers can still sign in: their pages are
read-only and tell them to contact the studio. Every change is kept in TierChange and the audit log.
"""
from django.db import transaction
from django.db.models import Avg, Count, Q
from django.utils import timezone
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from apps.accounts.models import User
from apps.assignments.models import Assignment
from apps.notifications.models import Notification
from apps.ratings.models import Rating
from apps.reports import audit
from core.permissions import IsOwner

from .models import FreelancerProfile, Invitation, JobApplication, PortfolioItem, TierChange

Tier = FreelancerProfile.Tier
WORKING_TIERS = (Tier.PROBATION, Tier.APPROVED, Tier.PREFERRED)
BLOCKED_TIERS = (Tier.SUSPENDED, Tier.BLACKLISTED)
OPEN_APPLICATION = ("submitted", "shortlisted", "offered")
INACTIVE_ASSIGNMENT = ("cancelled", "declined")
UPCOMING_SHOWN = 5


def _name(user):
    return user.get_full_name() or user.username


def _upcoming(profile):
    return (Assignment.objects.filter(user=profile.user, to_time__gte=timezone.now())
            .exclude(status__in=INACTIVE_ASSIGNMENT).select_related("project_role__project").order_by("from_time"))


def _block(profile):
    """The change that put a suspended or blacklisted freelancer where they are, or None."""
    if profile.tier not in BLOCKED_TIERS:
        return None
    return profile.tier_changes.filter(to_tier=profile.tier).select_related("changed_by").first()


def _return_tier(profile):
    """Where a reinstatement goes by default: the tier before the block, or probation if that is unknown."""
    change = _block(profile)
    if change and change.from_tier not in BLOCKED_TIERS:
        return change.from_tier
    return Tier.PROBATION


def _change_out(c):
    return {"id": c.id, "from_tier": c.from_tier, "to_tier": c.to_tier, "reason": c.reason,
            "changed_by": _name(c.changed_by) if c.changed_by else None, "at": c.created_at.isoformat()}


def _queryset():
    now = timezone.now()
    done = Q(user__assignments__to_time__lt=now) & ~Q(user__assignments__status__in=INACTIVE_ASSIGNMENT)
    return (FreelancerProfile.objects.select_related("user")
            .annotate(jobs_done=Count("user__assignments", filter=done, distinct=True))
            .order_by("user__first_name", "user__last_name", "user__username"))


def _rating(profile):
    avg = Rating.objects.filter(assignment__user=profile.user).aggregate(v=Avg("overall"))["v"]
    return round(float(avg), 2) if avg is not None else None


def _row(profile, request):
    u = profile.user
    block = _block(profile)
    return {
        "id": profile.id,
        "user_id": u.id,
        "name": _name(u),
        "username": u.username,
        "email": u.email,
        "phone": u.phone,
        "photo": request.build_absolute_uri(u.photo.url) if u.photo else None,
        "location": profile.location,
        "day_rate": float(profile.day_rate) if profile.day_rate is not None else None,
        "tier": profile.tier,
        "account_status": u.status,
        "jobs_done": getattr(profile, "jobs_done", 0),
        "rating": _rating(profile),
        "joined": u.date_joined.isoformat(),
        "block": None if block is None else {
            "reason": block.reason, "at": block.created_at.isoformat(),
            "by": _name(block.changed_by) if block.changed_by else None,
            "return_tier": _return_tier(profile),
        },
    }


# ---------------------------------------------------------------- input

class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=1000)

    def validate_reason(self, v):
        v = v.strip()
        if len(v) < 5:
            raise serializers.ValidationError("Give a reason, so the team knows why.")
        return v


class TierSerializer(serializers.Serializer):
    tier = serializers.ChoiceField(choices=[(t.value, t.label) for t in WORKING_TIERS])
    reason = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")


class ReinstateSerializer(ReasonSerializer):
    tier = serializers.ChoiceField(choices=[(t.value, t.label) for t in (Tier.APPLICANT, *WORKING_TIERS)], required=False)


# ---------------------------------------------------------------- views

class FreelancerAdminViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsOwner]

    def get_queryset(self):
        qs = _queryset()
        if self.action != "list":
            return qs
        p = self.request.query_params
        if p.get("tier"):
            qs = qs.filter(tier=p["tier"])
        search = p.get("search", "").strip()
        if search:
            qs = qs.filter(Q(user__first_name__icontains=search) | Q(user__last_name__icontains=search)
                           | Q(user__username__icontains=search) | Q(user__email__icontains=search)
                           | Q(location__icontains=search))
        return qs

    def get_object(self):
        obj = self.get_queryset().filter(pk=self.kwargs["pk"]).first()
        if obj is None:
            raise NotFound("We could not find that freelancer.")
        return obj

    def list(self, request, *args, **kwargs):
        return Response([_row(p, request) for p in self.get_queryset()])

    def retrieve(self, request, *args, **kwargs):
        return Response(self._detail(self.get_object()))

    def _detail(self, profile):
        profile = _queryset().get(pk=profile.pk)  # fresh counts after a change
        upcoming = list(_upcoming(profile)[:UPCOMING_SHOWN])
        skills = profile.user.user_skills.select_related("skill").order_by("skill__name")
        return {
            **_row(profile, self.request),
            "skills": [{"name": s.skill.name, "level": s.level, "verified": s.verified} for s in skills],
            "portfolio_items": PortfolioItem.objects.filter(freelancer=profile).count(),
            "open_applications": JobApplication.objects.filter(freelancer=profile, status__in=OPEN_APPLICATION).count(),
            "pending_invitations": Invitation.objects.filter(freelancer=profile, status="pending").count(),
            "upcoming_jobs": _upcoming(profile).count(),
            "upcoming": [{"id": a.id, "project": a.project_role.project.title, "role": a.project_role.role_type,
                          "from_time": a.from_time.isoformat(), "to_time": a.to_time.isoformat(), "status": a.status}
                         for a in upcoming],
            "history": [_change_out(c) for c in profile.tier_changes.select_related("changed_by")],
        }

    # -- helpers

    def _refuse(self, message):
        return Response({"detail": message}, status=status.HTTP_409_CONFLICT)

    def _upcoming_refusal(self, profile, doing):
        work = list(_upcoming(profile)[:3])
        if not work:
            return None
        jobs = "; ".join(f"{a.project_role.project.title} ({a.from_time:%d %b})" for a in work)
        return self._refuse(f"{_name(profile.user)} still has upcoming jobs: {jobs}. "
                            f"Replace them on those jobs before you {doing} them.")

    def _change(self, profile, to_tier, reason, verb):
        before = profile.tier
        TierChange.objects.create(freelancer=profile, from_tier=before, to_tier=to_tier, reason=reason,
                                  changed_by=self.request.user)
        profile.tier = to_tier
        profile.save(update_fields=["tier", "updated_at"])
        extra = f": {reason}" if reason else ""
        audit.record(self.request.user, f"{verb} freelancer '{_name(profile.user)}' (#{profile.pk}) "
                                        f"from {before} to {to_tier}{extra}", "freelancer")

    def _tell(self, profile, message):
        Notification.objects.create(user=profile.user, message=message)

    # -- actions

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def tier(self, request, pk=None):
        profile = self.get_object()
        s = TierSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        new = s.validated_data["tier"]
        if profile.tier in BLOCKED_TIERS:
            return self._refuse(f"This freelancer is {profile.tier}. Reinstate them first.")
        if profile.tier == new:
            return self._refuse(f"This freelancer is already {new}.")
        was_applicant = profile.tier == Tier.APPLICANT
        self._change(profile, new, s.validated_data["reason"].strip(), "approved" if was_applicant else "moved")
        if was_applicant:
            self._tell(profile, "Your freelancer profile has been approved. You can now apply for jobs on the job board.")
        else:
            self._tell(profile, f"Your freelancer tier is now {new}.")
        return Response(self._detail(profile))

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def suspend(self, request, pk=None):
        profile = self.get_object()
        s = ReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if profile.tier == Tier.SUSPENDED:
            return self._refuse("This freelancer is already suspended.")
        if profile.tier == Tier.BLACKLISTED:
            return self._refuse("This freelancer is blacklisted. Reinstate them before changing anything else.")
        refusal = self._upcoming_refusal(profile, "suspend")
        if refusal:
            return refusal
        self._change(profile, Tier.SUSPENDED, s.validated_data["reason"], "suspended")
        self._tell(profile, "Your freelancer account has been suspended, so you cannot apply for or take new jobs "
                            "for now. Please contact the studio for details.")
        return Response(self._detail(profile))

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def blacklist(self, request, pk=None):
        profile = self.get_object()
        s = ReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if profile.tier == Tier.BLACKLISTED:
            return self._refuse("This freelancer is already blacklisted.")
        refusal = self._upcoming_refusal(profile, "blacklist")
        if refusal:
            return refusal
        self._change(profile, Tier.BLACKLISTED, s.validated_data["reason"], "blacklisted")
        closed = JobApplication.objects.filter(freelancer=profile, status__in=OPEN_APPLICATION).update(
            status="rejected", updated_at=timezone.now())
        cancelled = Invitation.objects.filter(freelancer=profile, status="pending").update(
            status="cancelled", updated_at=timezone.now())
        if closed or cancelled:
            audit.record(request.user, f"closed {closed} application(s) and cancelled {cancelled} invitation(s) of "
                                       f"blacklisted freelancer '{_name(profile.user)}' (#{profile.pk})", "freelancer")
        self._tell(profile, "Your freelancer account can no longer take jobs with the studio. "
                            "Please contact the studio if you think this is a mistake.")
        managers = User.objects.filter(role__in=(User.Role.MANAGER, User.Role.OWNER), status="active").exclude(pk=request.user.pk)
        Notification.objects.bulk_create(
            Notification(user=m, message=f"{_name(profile.user)} has been blacklisted. Do not book them for work.")
            for m in managers)
        return Response(self._detail(profile))

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def reinstate(self, request, pk=None):
        profile = self.get_object()
        s = ReinstateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if profile.tier not in BLOCKED_TIERS:
            return self._refuse("This freelancer is not suspended or blacklisted.")
        to_tier = s.validated_data.get("tier") or _return_tier(profile)
        self._change(profile, to_tier, s.validated_data["reason"], "reinstated")
        if to_tier == Tier.APPLICANT:
            self._tell(profile, "Your freelancer account has been reinstated. Your profile will be reviewed again.")
        else:
            self._tell(profile, f"Your freelancer account has been reinstated as {to_tier}. You can apply for jobs again.")
        return Response(self._detail(profile))
