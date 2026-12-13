from rest_framework import status
from rest_framework.generics import CreateAPIView, GenericAPIView, RetrieveUpdateAPIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.views import TokenObtainPairView

from . import email_change
from .models import Skill
from .serializers import (ChangeEmailSerializer, ChangePasswordSerializer, FreelancerRegisterSerializer, LoginSerializer,
                          MeUpdateSerializer, RegisterSerializer, UserSerializer)


class LoginView(TokenObtainPairView):
    """POST /api/auth/token/  {username, password}  ->  {access, refresh, user}"""
    serializer_class = LoginSerializer
    permission_classes = [AllowAny]


class MeView(RetrieveUpdateAPIView):
    """GET /api/auth/me/ shows the signed-in user. PATCH changes name and phone."""
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.user

    def get_serializer_class(self):
        return MeUpdateSerializer if self.request.method == "PATCH" else UserSerializer

    def patch(self, request, *args, **kwargs):
        serializer = MeUpdateSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(UserSerializer(request.user).data)


class ChangePasswordView(GenericAPIView):
    """POST /api/auth/change-password/  {current_password, new_password}  ->  200 {"detail": "..."}.

    400 {"current_password": [...]} when the current password is wrong, {"new_password": [...]} when the new one is weak.
    Tokens already issued stay valid until they expire (JWT is stateless), so the user stays signed in here.
    """
    serializer_class = ChangePasswordSerializer

    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"detail": "Your password has been changed."})


class ChangeEmailView(GenericAPIView):
    """POST /api/auth/me/email/  {new_email, current_password}  ->  200 {"detail", "pending_email"}.

    Emails a confirmation link to the new address; the account keeps its current email until it is opened.
    400 {"new_email": [...]} or {"current_password": [...]}; 503 when the email could not be sent.
    """
    serializer_class = ChangeEmailSerializer

    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_email = serializer.validated_data["new_email"]
        try:
            email_change.send_verification(request.user, new_email)
        except Exception:
            email_change.logger.exception("Could not send the email-change link to user %s", request.user.pk)
            return Response({"detail": "We could not send the confirmation email. Please try again later."},
                            status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response({"detail": f"We sent a confirmation link to {new_email}.", "pending_email": new_email})


class VerifyEmailView(GenericAPIView):
    """POST /api/auth/verify-email/  {token}  ->  200 {"detail", "email"}, or 400 {"detail"} for a bad/expired/used link.

    Open to anyone holding the link (it may be opened on another device); the signed token is the proof.
    """
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        try:
            user = email_change.confirm(str(request.data.get("token", "")))
        except email_change.EmailChangeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"detail": "Your email address has been changed.", "email": user.email})


class RegisterView(CreateAPIView):
    """POST /api/auth/register/  creates a client account.  201 on success, 400 with {field: [messages]}."""
    serializer_class = RegisterSerializer
    permission_classes = [AllowAny]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response({"id": user.id, "username": user.username, "role": user.role}, status=status.HTTP_201_CREATED)


class FreelancerRegisterView(RegisterView):
    """GET  /api/auth/register/freelancer/  the skills a freelancer can choose from.
    POST /api/auth/register/freelancer/  creates an applicant freelancer account. 201, or 400 with {field: [messages]}.
    """
    serializer_class = FreelancerRegisterSerializer

    def get(self, request, *args, **kwargs):
        return Response({"skills": list(Skill.objects.order_by("name").values_list("name", flat=True))})
