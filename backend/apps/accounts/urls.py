from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from .views import (ChangeEmailView, ChangePasswordView, FreelancerRegisterView, LoginView, MeView, RegisterView,
                    VerifyEmailView)

urlpatterns = [
    path("token/", LoginView.as_view(), name="token"),
    path("token/refresh/", TokenRefreshView.as_view(), name="token-refresh"),
    path("me/", MeView.as_view(), name="me"),
    path("me/email/", ChangeEmailView.as_view(), name="change-email"),
    path("verify-email/", VerifyEmailView.as_view(), name="verify-email"),
    path("change-password/", ChangePasswordView.as_view(), name="change-password"),
    path("register/", RegisterView.as_view(), name="register"),
    path("register/freelancer/", FreelancerRegisterView.as_view(), name="register-freelancer"),
]
