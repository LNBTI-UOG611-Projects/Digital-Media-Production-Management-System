"""A freelancer's own profile and portfolio.

GET    /api/freelancer/profile/            profile, skills, licences, rating and work summary
PATCH  /api/freelancer/profile/            {first_name, last_name, email, phone, location}: the details a freelancer
                                           keeps up to date themselves. Tier, day rate and skills are set by the studio.
GET    /api/freelancer/portfolio/          own portfolio items, newest first
POST   /api/freelancer/portfolio/          {link, role_on_item, tags}
PATCH  /api/freelancer/portfolio/{id}/     a new link goes back to "unverified": the studio has not checked it
DELETE /api/freelancer/portfolio/{id}/     refused (409) when a job application cites the item

Same rules as the manager side (apps/manager/services/people.py): https links, verification reset on a new link,
cited items kept on record. Verification is set only by the studio.
"""
import re

from django.db.models import Avg, Count
from django.utils import timezone
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Certification, User
from apps.assignments.models import Assignment
from apps.reports import audit
from core.permissions import IsFreelancer

from .dashboard import profile_data, rating_breakdown
from .photo import photo_url
from .models import FreelancerProfile, PortfolioItem

MAX_ITEMS = 30
MAX_TAGS = 10
LICENCE_WARNING_DAYS = 30
CAN_EDIT = ("applicant", "probation", "approved", "preferred", "suspended")  # blacklisted accounts are read-only


def _profile(user):
    return FreelancerProfile.objects.filter(user=user).first()


def _no_profile():
    return Response({"detail": "Your freelancer profile has not been set up yet. Please contact the studio."},
                    status=status.HTTP_404_NOT_FOUND)


PHONE = re.compile(r"^\+?[0-9][0-9 \-()]{6,18}$")


class ProfileUpdateSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=False)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    email = serializers.EmailField(max_length=254, required=False)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    location = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate_first_name(self, v):
        v = v.strip()
        if not v:
            raise serializers.ValidationError("Enter your first name.")
        return v

    def validate_email(self, v):
        v = v.strip().lower()
        if User.objects.filter(email__iexact=v).exclude(pk=self.context["user"].pk).exists():
            raise serializers.ValidationError("Another account already uses this email address.")
        return v

    def validate_phone(self, v):
        v = v.strip()
        if v and not PHONE.match(v):
            raise serializers.ValidationError("Enter a phone number like +94 77 123 4567.")
        return v


class ProfileView(APIView):
    permission_classes = [IsFreelancer]

    def get(self, request):
        profile = _profile(request.user)
        if profile is None:
            return _no_profile()
        return Response(self._payload(request, request.user, profile))

    def patch(self, request):
        user, profile = request.user, _profile(request.user)
        if profile is None:
            return _no_profile()
        if profile.tier not in CAN_EDIT:
            return Response({"detail": "Your account cannot change its profile."}, status=status.HTTP_403_FORBIDDEN)
        s = ProfileUpdateSerializer(data=request.data, context={"user": user})
        s.is_valid(raise_exception=True)
        data = {k: (v.strip() if isinstance(v, str) else v) for k, v in s.validated_data.items()}
        changed = []
        for field in ("first_name", "last_name", "email", "phone"):
            if field in data and getattr(user, field) != data[field]:
                setattr(user, field, data[field])
                changed.append(field)
        user_fields = list(changed)
        if "location" in data and profile.location != data["location"]:
            profile.location = data["location"]
            profile.save(update_fields=["location", "updated_at"])
            changed.append("location")
        if user_fields:
            user.save(update_fields=user_fields)
        if changed:
            audit.record(user, "updated their profile (" + ", ".join(f.replace("_", " ") for f in changed) + ")", "freelancer profile")
        return Response(self._payload(request, user, profile))

    def _payload(self, request, user, profile):
        today = timezone.localdate()
        licences = [
            {"id": c.id, "name": c.name, "expiry_date": c.expiry_date.isoformat() if c.expiry_date else None,
             "status": "expired" if c.expiry_date and c.expiry_date < today
             else "expiring" if c.expiry_date and (c.expiry_date - today).days <= LICENCE_WARNING_DAYS else "valid"}
            for c in Certification.objects.filter(user=user).order_by("expiry_date", "name")
        ]
        items = PortfolioItem.objects.filter(freelancer=profile).values("verification").annotate(n=Count("id"))
        by_state = {r["verification"]: r["n"] for r in items}
        done = Assignment.objects.filter(user=user, status="completed")
        return {
            **profile_data(user, profile),
            "username": user.username,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "email": user.email,
            "phone": user.phone,
            "member_since": user.date_joined.date().isoformat(),
            "photo_url": photo_url(request, user),
            "licences": licences,
            "rating_breakdown": rating_breakdown(user),
            "jobs_completed": done.count(),
            "portfolio": {"total": sum(by_state.values()), "verified": by_state.get("verified", 0),
                          "unverified": by_state.get("unverified", 0), "doubtful": by_state.get("doubtful", 0)},
            "can_edit": profile.tier in CAN_EDIT,
        }


class PortfolioItemSerializer(serializers.ModelSerializer):
    tags = serializers.ListField(child=serializers.CharField(max_length=40), required=False)
    score = serializers.SerializerMethodField()
    cited_count = serializers.SerializerMethodField()

    class Meta:
        model = PortfolioItem
        fields = ("id", "link", "role_on_item", "tags", "verification", "score", "cited_count", "created_at", "updated_at")
        read_only_fields = ("id", "verification", "score", "cited_count", "created_at", "updated_at")
        extra_kwargs = {"role_on_item": {"required": False}}

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data["tags"] = [t for t in (x.strip() for x in obj.tags.split(",")) if t]
        return data

    def get_score(self, obj):
        avg = getattr(obj, "avg_score", None)
        return round(float(avg), 1) if avg is not None else None

    def get_cited_count(self, obj) -> int:
        return getattr(obj, "cited", 0)

    def validate_link(self, v):
        v = v.strip()
        if not v.lower().startswith(("http://", "https://")):
            raise serializers.ValidationError("Use a full web link starting with https://")
        if len(v) > 2000:
            raise serializers.ValidationError("This link is too long.")
        clash = PortfolioItem.objects.filter(freelancer=self.context["profile"], link__iexact=v)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("This link is already in your portfolio.")
        return v

    def validate_role_on_item(self, v):
        return v.strip()

    def validate_tags(self, tags):
        clean = list(dict.fromkeys(t.strip().lower().replace(",", " ") for t in tags if t.strip()))
        if len(clean) > MAX_TAGS:
            raise serializers.ValidationError(f"Use up to {MAX_TAGS} tags.")
        return ",".join(clean)

    def create(self, data):
        return PortfolioItem.objects.create(freelancer=self.context["profile"], verification="unverified",
                                            **{"tags": "", **data})

    def update(self, item, data):
        if "link" in data and data["link"] != item.link:
            item.verification = "unverified"  # a new link has not been checked by the studio
        for k, v in data.items():
            setattr(item, k, v)
        item.save()
        return item


class PortfolioViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                       mixins.DestroyModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsFreelancer]
    serializer_class = PortfolioItemSerializer
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        self.profile = _profile(request.user)

    def get_queryset(self):
        return (PortfolioItem.objects.filter(freelancer=self.profile)
                .annotate(avg_score=Avg("reviews__score"), cited=Count("applicationportfolio", distinct=True))
                .order_by("-created_at", "-id"))

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "profile": getattr(self, "profile", None)}

    def _blocked(self):
        if self.profile is None:
            return _no_profile()
        if self.profile.tier not in CAN_EDIT:
            return Response({"detail": "Your account cannot change its portfolio."}, status=status.HTTP_403_FORBIDDEN)
        return None

    def list(self, request, *args, **kwargs):
        if self.profile is None:
            return _no_profile()
        user = request.user
        return Response({"items": self.get_serializer(self.get_queryset(), many=True).data,
                         "can_edit": self.profile.tier in CAN_EDIT, "tier": self.profile.tier, "max_items": MAX_ITEMS,
                         "owner": {"name": user.get_full_name() or user.username, "photo_url": photo_url(request, user),
                                   "location": self.profile.location}})

    def _out(self, item, code=status.HTTP_200_OK):
        return Response(self.get_serializer(self.get_queryset().get(pk=item.pk)).data, status=code)

    def create(self, request, *args, **kwargs):
        if (blocked := self._blocked()):
            return blocked
        if PortfolioItem.objects.filter(freelancer=self.profile).count() >= MAX_ITEMS:
            return Response({"detail": f"You can keep up to {MAX_ITEMS} items. Remove one to add another."},
                            status=status.HTTP_409_CONFLICT)
        s = self.get_serializer(data=request.data)
        s.is_valid(raise_exception=True)
        item = s.save()
        audit.record(request.user, f"added portfolio item #{item.pk}", "portfolio item")
        return self._out(item, status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        if (blocked := self._blocked()):
            return blocked
        item = self.get_object()
        was = item.verification
        s = self.get_serializer(item, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        item = s.save()
        reset = " (new link, back to unverified)" if was != "unverified" and item.verification == "unverified" else ""
        audit.record(request.user, f"edited portfolio item #{item.pk}{reset}", "portfolio item")
        return self._out(item)

    def destroy(self, request, *args, **kwargs):
        if (blocked := self._blocked()):
            return blocked
        item = self.get_object()
        if item.applicationportfolio_set.exists():
            return Response({"detail": "This item is part of a job application, so it is kept on record. "
                                       "You can edit its role and tags."}, status=status.HTTP_409_CONFLICT)
        pk = item.pk
        item.delete()
        audit.record(request.user, f"removed portfolio item #{pk}", "portfolio item")
        return Response(status=status.HTTP_204_NO_CONTENT)
