"""Small database helpers any app can use to keep the number of round trips down."""
from django.db import connections


def count_many(**querysets) -> dict[str, int]:
    """Count several querysets in one round trip.

        counts = count_many(leave=LeaveRequest.objects.filter(status="pending"), vet=FreelancerProfile.objects.filter(tier="applicant"))
        counts["leave"]  # -> 3
    """
    if not querysets:
        return {}
    parts, params = [], []
    db = next(iter(querysets.values())).db
    for i, qs in enumerate(querysets.values()):
        sql, p = qs.order_by().values("pk").query.sql_with_params()
        parts.append(f"(SELECT COUNT(*) FROM ({sql}) AS q{i})")
        params.extend(p)
    with connections[db].cursor() as cursor:
        cursor.execute("SELECT " + ", ".join(parts), params)
        row = cursor.fetchone()
    return {name: int(n) for name, n in zip(querysets, row)}
