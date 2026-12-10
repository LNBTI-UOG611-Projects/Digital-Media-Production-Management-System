from .models import AuditLog


def record(user, action: str, entity: str):
    """Write one line to the audit log, e.g. record(request.user, "created package 'Wedding Gold' (#7)", "package")."""
    AuditLog.objects.create(user=user if user and user.is_authenticated else None, action=action[:255], entity=entity)
