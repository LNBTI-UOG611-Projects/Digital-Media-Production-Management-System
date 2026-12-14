"""User and role management for the owner.

GET   /api/roles/                         the five roles (read-only), with what each can do and how many people hold it
GET   /api/users/                         ?role=manager  ?status=active|inactive  ?search=<name, username or email>
POST  /api/users/                         create a team account (owner, manager, employee or freelancer)
GET   /api/users/{id}/
PATCH /api/users/{id}/                    name, email, phone, role, job_title
POST  /api/users/{id}/deactivate/         {reason}   stops them signing in
POST  /api/users/{id}/reactivate/
POST  /api/users/{id}/reset-password/     {password} a temporary password to give them

Clients sign themselves up (/api/auth/register/), so they are listed here but not created here.
Freelancer tiers, suspensions and blacklisting are handled on the freelancer pages, not here.
"""
import re

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response

from apps.assignments.models import Assignment
from apps.employees.models import EmployeeProfile
from apps.freelancers.models import FreelancerProfile
from apps.reports import audit
from core.permissions import IsOwner

User = get_user_model()
Role = User.Role

ACTIVE, INACTIVE = "active", "inactive"
TEAM_ROLES = (Role.OWNER, Role.MANAGER, Role.EMPLOYEE, Role.FREELANCER)  # roles the owner can give
NEW_FREELANCER_TIER = FreelancerProfile.Tier.PROBATION  # added by the owner, so past "applicant", but still on probation

ROLE_INFO = {
    Role.OWNER: ("Owner", "Runs the business: pricing, quotations, money, reports and user accounts.",
                 ["Everything a manager can do", "Set prices and approve discounts", "Manage users and roles",
                  "See finance, reports and the audit log"]),
    Role.MANAGER: ("Manager", "Runs day-to-day production: projects, crew, schedules and equipment.",
                   ["Plan projects and call sheets", "Assign employees and freelancers", "Manage equipment and studios",
                    "Read packages and enquiries"]),
    Role.EMPLOYEE: ("Employee", "Lova staff who work on shoots and edits.",
                    ["See their assignments and tasks", "Log time and attendance", "Request leave"]),
    Role.FREELANCER: ("Freelancer", "Outside crew hired per job.",
                      ["Apply for open roles", "Accept invitations", "Submit invoices for completed work"]),
    Role.CLIENT: ("Client", "Customers who book Lova. They create their own accounts.",
                  ["Send enquiries", "Accept quotations", "Review deliverables and pay invoices"]),
}


def _name(user):
    return user.get_full_name() or user.username


def _upcoming_work(user):
    return Assignment.objects.filter(user=user, to_time__gte=timezone.now()).exclude(status__in=("cancelled", "declined"))


def _active_owners_besides(user):
    return User.objects.filter(role=Role.OWNER, status=ACTIVE).exclude(pk=user.pk).count()


# ---------------------------------------------------------------- serializers

class UserRowSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    role_label = serializers.SerializerMethodField()
    job_title = serializers.SerializerMethodField()
    tier = serializers.SerializerMethodField()
    is_self = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "username", "email", "first_name", "last_name", "name", "phone", "role", "role_label",
                  "status", "job_title", "tier", "is_self", "last_login", "date_joined")
        read_only_fields = fields

    def get_name(self, u):
        return _name(u)

    def get_role_label(self, u):
        return ROLE_INFO[u.role][0] if u.role in ROLE_INFO else u.role

    def get_job_title(self, u):
        profile = getattr(u, "employee_profile", None)
        return profile.job_title if profile else None

    def get_tier(self, u):
        profile = getattr(u, "freelancer_profile", None)
        return profile.tier if profile else None

    def get_is_self(self, u):
        request = self.context.get("request")
        return bool(request and request.user.pk == u.pk)


class _UserFieldsMixin:
    def validate_first_name(self, v):
        v = v.strip()
        if not v:
            raise serializers.ValidationError("Enter a first name.")
        return v

    def validate_last_name(self, v):
        return v.strip()

    def validate_email(self, v):
        v = v.strip().lower()
        clash = User.objects.filter(email__iexact=v)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("Another account already uses this email.")
        return v

    def validate_phone(self, v):
        v = v.strip()
        if v and not re.fullmatch(r"[0-9 +()-]{7,20}", v):
            raise serializers.ValidationError("Enter a phone number, e.g. +94 77 123 4567.")
        return v


class UserCreateSerializer(_UserFieldsMixin, serializers.ModelSerializer):
    role = serializers.ChoiceField(choices=[(r.value, r.label) for r in TEAM_ROLES])
    job_title = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    class Meta:
        model = User
        fields = ("username", "email", "first_name", "last_name", "phone", "role", "job_title", "password")
        extra_kwargs = {"email": {"required": True}, "first_name": {"required": True}, "phone": {"required": False}}

    def validate_username(self, v):
        v = v.strip()
        if not re.fullmatch(r"[A-Za-z0-9_.-]{3,30}", v):
            raise serializers.ValidationError("Use 3 to 30 letters, numbers, dots, dashes or underscores.")
        if User.objects.filter(username__iexact=v).exists():
            raise serializers.ValidationError("That username is already taken.")
        return v

    def validate(self, data):
        data["job_title"] = data.get("job_title", "").strip()
        if data["role"] == Role.EMPLOYEE and not data["job_title"]:
            raise serializers.ValidationError({"job_title": "Give the employee a job title, e.g. Video editor."})
        try:
            validate_password(data["password"], User(username=data["username"], email=data.get("email", ""),
                                                     first_name=data.get("first_name", "")))
        except DjangoValidationError as e:
            raise serializers.ValidationError({"password": list(e.messages)})
        return data

    @transaction.atomic
    def create(self, data):
        job_title, password = data.pop("job_title"), data.pop("password")
        user = User.objects.create_user(**data, password=password, status=ACTIVE)
        _ensure_profile(user, job_title)
        return user


class UserUpdateSerializer(_UserFieldsMixin, serializers.ModelSerializer):
    role = serializers.ChoiceField(choices=Role.choices, required=False)
    job_title = serializers.CharField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = User
        fields = ("email", "first_name", "last_name", "phone", "role", "job_title")

    def validate(self, data):
        user, me = self.instance, self.context["request"].user
        new_role = data.get("role", user.role)
        if new_role != user.role:
            if user.pk == me.pk:
                raise serializers.ValidationError({"role": "You cannot change your own role."})
            if Role.CLIENT in (user.role, new_role):
                raise serializers.ValidationError(
                    {"role": "Client accounts belong to a client record, so they cannot change role."})
            if user.role == Role.OWNER and user.status == ACTIVE and not _active_owners_besides(user):
                raise serializers.ValidationError({"role": "This is the only active owner. Make someone else owner first."})
            if user.role in (Role.EMPLOYEE, Role.FREELANCER) and _upcoming_work(user).exists():
                raise serializers.ValidationError(
                    {"role": f"{_name(user)} still has upcoming jobs. Replace them on those jobs first."})
        if "job_title" in data:
            data["job_title"] = data["job_title"].strip()
        has_profile = hasattr(user, "employee_profile")
        if new_role == Role.EMPLOYEE and not (data.get("job_title") or (has_profile and "job_title" not in data)):
            raise serializers.ValidationError({"job_title": "Give the employee a job title, e.g. Video editor."})
        return data

    @transaction.atomic
    def update(self, user, data):
        job_title = data.pop("job_title", None)
        for k, v in data.items():
            setattr(user, k, v)
        user.save()
        _ensure_profile(user, job_title)
        return user


def _ensure_profile(user, job_title=None):
    """Employees and freelancers need their profile row. Old profiles are kept when a role changes."""
    if user.role == Role.EMPLOYEE:
        profile, created = EmployeeProfile.objects.get_or_create(user=user, defaults={"job_title": job_title or ""})
        if not created and job_title:
            profile.job_title = job_title
            profile.save(update_fields=["job_title", "updated_at"])
    elif user.role == Role.FREELANCER:
        FreelancerProfile.objects.get_or_create(user=user, defaults={"tier": NEW_FREELANCER_TIER})


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)

    def validate_reason(self, v):
        v = v.strip()
        if len(v) < 3:
            raise serializers.ValidationError("Give a reason, so the team knows why.")
        return v


class PasswordSerializer(serializers.Serializer):
    password = serializers.CharField(style={"input_type": "password"})

    def validate_password(self, v):
        try:
            validate_password(v, self.instance)
        except DjangoValidationError as e:
            raise serializers.ValidationError(list(e.messages))
        return v


# ---------------------------------------------------------------- views

class UserViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                  mixins.UpdateModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsOwner]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        qs = User.objects.select_related("employee_profile", "freelancer_profile").order_by("first_name", "last_name", "username")
        if self.action != "list":
            return qs
        p = self.request.query_params
        if p.get("role"):
            qs = qs.filter(role=p["role"])
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        search = p.get("search", "").strip()
        if search:
            qs = qs.filter(Q(first_name__icontains=search) | Q(last_name__icontains=search)
                           | Q(username__icontains=search) | Q(email__icontains=search))
        return qs

    def get_serializer_class(self):
        return {"create": UserCreateSerializer, "partial_update": UserUpdateSerializer}.get(self.action, UserRowSerializer)

    def _out(self, user, code=status.HTTP_200_OK):
        user = self.get_queryset().get(pk=user.pk)
        return Response(UserRowSerializer(user, context={"request": self.request}).data, status=code)

    def _log(self, verb, user, extra=""):
        audit.record(self.request.user, f"{verb} {ROLE_INFO[user.role][0].lower()} '{_name(user)}' (#{user.pk}){extra}", "user")

    def create(self, request, *args, **kwargs):
        s = self.get_serializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = s.save()
        self._log("created", user)
        return self._out(user, status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        user = self.get_object()
        before = user.role
        s = UserUpdateSerializer(user, data=request.data, partial=True, context={"request": request})
        s.is_valid(raise_exception=True)
        s.save()
        if user.role != before:
            self._log("changed the role of", user, f" from {before} to {user.role}")
        else:
            self._log("updated", user)
        return self._out(user)

    def _refuse(self, message, field=None):
        body = {field: [message]} if field else {"detail": message}
        return Response(body, status=status.HTTP_400_BAD_REQUEST if field else status.HTTP_409_CONFLICT)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def deactivate(self, request, pk=None):
        user = self.get_object()
        s = ReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if user.pk == request.user.pk:
            return self._refuse("You cannot deactivate your own account.")
        if user.status != ACTIVE:
            return self._refuse(f"This account is already {user.status}.")
        if user.role == Role.OWNER and not _active_owners_besides(user):
            return self._refuse("This is the only active owner, so it cannot be deactivated.")
        work = list(_upcoming_work(user).select_related("project_role__project").order_by("from_time")[:3])
        if work:
            jobs = "; ".join(f"{a.project_role.project.title} ({a.from_time:%d %b})" for a in work)
            return self._refuse(f"{_name(user)} still has upcoming jobs: {jobs}. Replace them on those jobs first.")
        user.status = INACTIVE
        user.save(update_fields=["status"])
        self._log("deactivated", user, f": {s.validated_data['reason']}")
        return self._out(user)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def reactivate(self, request, pk=None):
        user = self.get_object()
        if user.status != INACTIVE:
            if user.status in ("suspended", "blacklisted"):
                return self._refuse(f"This freelancer is {user.status}. Change that on the freelancer pages.")
            return self._refuse("This account is already active.")
        user.status = ACTIVE
        user.save(update_fields=["status"])
        self._log("reactivated", user)
        return self._out(user)

    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, pk=None):
        user = self.get_object()
        s = PasswordSerializer(user, data=request.data)
        s.is_valid(raise_exception=True)
        user.set_password(s.validated_data["password"])
        user.save(update_fields=["password"])
        self._log("set a new password for", user)
        return self._out(user)


@api_view(["GET"])
@permission_classes([IsOwner])
def roles(request):
    """The five roles. They are fixed in code (User.Role), so this list is read-only."""
    counts = {(r["role"], r["status"]): r["n"] for r in User.objects.values("role", "status").annotate(n=Count("id"))}
    out = []
    for value, (label, description, can) in ROLE_INFO.items():
        active = counts.get((value, ACTIVE), 0)
        total = sum(n for (role, _), n in counts.items() if role == value)
        out.append({"value": value, "label": label, "description": description, "can": can,
                    "active_users": active, "total_users": total, "assignable": value in TEAM_ROLES})
    return Response(out)
