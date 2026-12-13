import re

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from apps.clients.models import Client, ClientContact
from apps.freelancers.models import FreelancerProfile, PortfolioItem
from core.notify import notify

from .models import Skill, UserSkill

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("id", "username", "email", "first_name", "last_name", "role", "phone", "status")
        read_only_fields = fields


class MeUpdateSerializer(serializers.ModelSerializer):
    """The fields a signed-in user may change about themselves."""

    class Meta:
        model = User
        fields = ("first_name", "last_name", "phone")

    def validate_first_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter your first name.")
        return value

    def validate_last_name(self, value):
        return value.strip()

    def validate_phone(self, value):
        value = value.strip()
        if value and not re.fullmatch(r"\+?[0-9 ()-]{7,20}", value):
            raise serializers.ValidationError("Enter a phone number such as 077 123 4567.")
        return value


class ChangeEmailSerializer(serializers.Serializer):
    """Ask to change the signed-in user's email. Nothing changes until the link sent to the new address is opened."""

    new_email = serializers.EmailField()
    current_password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Your current password is not correct.")
        return value

    def validate_new_email(self, value):
        value = value.strip().lower()
        user = self.context["request"].user
        if value == user.email.lower():
            raise serializers.ValidationError("This is already your email address.")
        if User.objects.filter(email__iexact=value).exclude(pk=user.pk).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return value


class ChangePasswordSerializer(serializers.Serializer):
    """The signed-in user's current password, then the new one (checked against Django's password rules)."""

    current_password = serializers.CharField(write_only=True, style={"input_type": "password"})
    new_password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Your current password is not correct.")
        return value

    def validate(self, attrs):
        if attrs["new_password"] == attrs["current_password"]:
            raise serializers.ValidationError({"new_password": "Choose a password different from your current one."})
        try:
            validate_password(attrs["new_password"], user=self.context["request"].user)  # length, common, too like the name…
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)})
        return attrs

    def save(self, **kwargs):
        user = self.context["request"].user
        user.set_password(self.validated_data["new_password"])
        user.save(update_fields=["password"])
        return user


class LoginSerializer(TokenObtainPairSerializer):
    """Sign in with a username OR an email address (not case-sensitive)."""

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["role"] = user.role
        token["name"] = user.get_full_name()
        return token

    def validate(self, attrs):
        identifier = (attrs.get(self.username_field) or "").strip()
        lookup = {"email__iexact": identifier} if "@" in identifier else {"username__iexact": identifier}
        match = User.objects.filter(**lookup).first()
        if match:
            attrs[self.username_field] = match.get_username()
        data = super().validate(attrs)  # raises 401 for a wrong password
        if self.user.status != "active":
            raise AuthenticationFailed("This account is not active.")
        data["user"] = UserSerializer(self.user).data
        return data


class NewAccountSerializer(serializers.Serializer):
    """The fields and checks every self sign-up shares (client and freelancer)."""

    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    username = serializers.CharField(max_length=30)
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate_username(self, value):
        value = value.strip()
        if not re.fullmatch(r"[A-Za-z0-9_.-]{3,30}", value):
            raise serializers.ValidationError("Use 3 to 30 letters, numbers, dots, dashes or underscores.")
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("That username is already taken.")
        return value

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return value

    def validate_password(self, value):
        validate_password(value)  # Django's rules (length, common passwords, numeric only)
        return value


class RegisterSerializer(NewAccountSerializer):
    """Client sign-up: creates the User, the Client and the ClientContact together."""

    client_type = serializers.ChoiceField(choices=Client.Type.choices)
    company_name = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if attrs["client_type"] == Client.Type.COMPANY and not attrs.get("company_name", "").strip():
            raise serializers.ValidationError({"company_name": "Enter your company or business name."})
        if attrs["client_type"] == Client.Type.INDIVIDUAL:
            attrs["company_name"] = ""
        return attrs

    @transaction.atomic
    def create(self, data):
        user = User.objects.create_user(
            username=data["username"], email=data["email"], password=data["password"],
            first_name=data["first_name"], last_name=data["last_name"], phone=data.get("phone", ""),
            role=User.Role.CLIENT,
        )
        client = Client.objects.create(client_type=data["client_type"], company_name=data["company_name"].strip())
        ClientContact.objects.create(client=client, user=user)
        return user


class SkillLevelSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    level = serializers.IntegerField(min_value=1, max_value=5)


class FreelancerRegisterSerializer(NewAccountSerializer):
    """Freelancer sign-up: an applicant account the managers vet before it can be booked.

    Creates the User (role freelancer), a FreelancerProfile at tier 'applicant', the skills they claim (unverified)
    and their portfolio links (unverified). Managers and the owner are told a new application is waiting.
    """

    MAX_SKILLS, MAX_LINKS, MAX_SKILL_NAME = 8, 5, 50
    ROLE_SKILLS = ("Photography", "Videography")  # the only kinds of freelancer we take on

    phone = serializers.CharField(max_length=20)
    location = serializers.CharField(max_length=255)
    day_rate = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False, allow_null=True, default=None)
    skills = SkillLevelSerializer(many=True)
    portfolio = serializers.ListField(child=serializers.URLField(max_length=500), min_length=1)

    def validate_phone(self, value):
        value = value.strip()
        if not re.fullmatch(r"\+?[0-9 ()-]{7,20}", value):
            raise serializers.ValidationError("Enter a valid phone number.")
        return value

    def validate_location(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter the city or area you work from.")
        return value

    def validate_skills(self, value):
        """Freelancers are photographers and/or videographers: one of ROLE_SKILLS is required. Other skills may be
        typed in freely; a name we do not know yet becomes a new Skill when the account is created."""
        if not value:
            raise serializers.ValidationError("Choose at least one skill.")
        if len(value) > self.MAX_SKILLS:
            raise serializers.ValidationError(f"Choose at most {self.MAX_SKILLS} skills.")
        known = {s.name.lower(): s.name for s in Skill.objects.all()}
        out, seen = [], set()
        for item in value:
            name = " ".join(item["name"].split())[:self.MAX_SKILL_NAME]
            if not name:
                raise serializers.ValidationError("A skill name cannot be empty.")
            name = known.get(name.lower(), name)
            if name.lower() in seen:
                raise serializers.ValidationError(f"{name} is listed twice.")
            seen.add(name.lower())
            out.append({"name": name, "level": item["level"]})
        if not seen & {r.lower() for r in self.ROLE_SKILLS}:
            raise serializers.ValidationError("Say whether you work as a photographer, a videographer or both.")
        return out

    def validate_portfolio(self, value):
        links = list(dict.fromkeys(v.strip() for v in value if v.strip()))
        if not links:
            raise serializers.ValidationError("Add at least one link to your work.")
        if len(links) > self.MAX_LINKS:
            raise serializers.ValidationError(f"Add at most {self.MAX_LINKS} links.")
        return links

    @transaction.atomic
    def create(self, data):
        user = User.objects.create_user(
            username=data["username"], email=data["email"], password=data["password"],
            first_name=data["first_name"], last_name=data["last_name"], phone=data["phone"],
            role=User.Role.FREELANCER,
        )
        profile = FreelancerProfile.objects.create(user=user, tier=FreelancerProfile.Tier.APPLICANT,
                                                   day_rate=data.get("day_rate"), location=data["location"])
        UserSkill.objects.bulk_create(
            UserSkill(user=user, skill=Skill.objects.get_or_create(name=s["name"])[0], level=s["level"], verified=False)
            for s in data["skills"])
        PortfolioItem.objects.bulk_create(PortfolioItem(freelancer=profile, link=link) for link in data["portfolio"])
        reviewers = User.objects.filter(role__in=(User.Role.MANAGER, User.Role.OWNER), status="active")
        notify(reviewers, f"{user.get_full_name()} applied to join as a freelancer.", title="New freelancer application",
               kind="freelancer_application", link=f"/manager/freelancers/{profile.pk}")
        return user
