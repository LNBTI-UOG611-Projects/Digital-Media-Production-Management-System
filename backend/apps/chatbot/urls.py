from django.urls import path

from . import views

urlpatterns = [
    path("sessions/", views.SessionCreateView.as_view(), name="chat-session-create"),
    path("sessions/<int:pk>/", views.SessionDetailView.as_view(), name="chat-session-detail"),
    path("sessions/<int:pk>/messages/", views.MessageCreateView.as_view(), name="chat-message-create"),
    path("messages/<int:pk>/feedback/", views.FeedbackView.as_view(), name="chat-message-feedback"),
]
