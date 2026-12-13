"""Fill in a job application's match_score when it is created, however it is created (apply endpoint, admin, seed)."""
from django.db.models.signals import pre_save
from django.dispatch import receiver

from apps.freelancers.models import JobApplication

from .services.crew import match_score_for


@receiver(pre_save, sender=JobApplication)
def score_new_application(sender, instance: JobApplication, raw=False, **kwargs):
    # raw: loading fixtures keeps their stored scores. An explicit score is kept too.
    if raw or instance.pk or instance.match_score is not None:
        return
    role_type = instance.open_role.project_role.role_type
    instance.match_score = match_score_for(instance.freelancer.user, role_type)
