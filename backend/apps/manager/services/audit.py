"""Read-only audit trail for the Manager: overrides, cancellations, deletes and decisions.

AuditLog stores one sentence per change (``action``) and what it was about (``entity``, e.g. "project 12").
There is no separate type or reason column, so both are read from the sentence the services write:

    overrode a double booking for Ann: client insisted       -> override, reason "client insisted"
    cancelled project (was quoted): budget cut                -> cancel,   reason "budget cut"
    deleted task Rough cut                                    -> delete,   no reason
    approved leave for Anna                                   -> decision, no reason

Every service writes "<what happened>: <reason>" when there is a reason, so the reason is the text after the first ": ".
If you add a new audited action of one of these kinds, keep that shape and, if the wording is new, add it to KINDS.
"""
import re

from django.db.models import Q

from apps.projects.models import Project
from apps.reports.models import AuditLog

from ..exceptions import RuleViolation

# The kind of an action, decided by its wording. Checked in this order; the first match wins.
# Simple patterns only (^, |, literal words) so SQLite and PostgreSQL read them the same way (iregex).
KINDS = {
    "override": r"overrode|deposit waived|without a quotation",
    "cancel": r"cancelled|withdrew|voided",
    "delete": r"deleted|removed|retired|unassigned",
    "decision": r"^(approved|rejected) leave|^quality check|^marked the quotation|^(shortlist|reject|offer|confirm) for "
                r"|^marked a portfolio item|^deactivated|^reactivated|^changed .* from [a-z]+ to [a-z]+",
}
KIND_LABELS = {"override": "Override", "cancel": "Cancellation", "delete": "Delete", "decision": "Decision"}
_COMPILED = {k: re.compile(p, re.IGNORECASE) for k, p in KINDS.items()}
# Actions whose text after ": " is a name, not a reason.
_NO_REASON = re.compile(r"^quality check", re.IGNORECASE)
_PROJECT = re.compile(r"^project (\d+)$")


def kind_of(action: str) -> str | None:
    return next((k for k, rx in _COMPILED.items() if rx.search(action)), None)


def split_reason(action: str) -> tuple[str, str]:
    """('overrode a double booking for Ann', 'client insisted'), or (action, '') when no reason was given."""
    if _NO_REASON.search(action) or ": " not in action:
        return action, ""
    summary, reason = action.split(": ", 1)
    return summary, reason.strip()


def project_id_of(entity: str) -> int | None:
    m = _PROJECT.match(entity or "")
    return int(m.group(1)) if m else None


def _kind_q(kind: str) -> Q:
    """Rows of exactly this kind: they match its pattern and none of the patterns checked before it."""
    order = list(KINDS)
    q = Q(action__iregex=KINDS[kind])
    for earlier in order[: order.index(kind)]:
        q &= ~Q(action__iregex=KINDS[earlier])
    return q


def entries(params):
    """The audit rows to show, newest first. params: ?action= override|cancel|delete|decision (default: all four),
    ?project=<id>, ?from=YYYY-MM-DD, ?to=YYYY-MM-DD (both inclusive, Sri Lanka dates)."""
    from ..common import to_date

    kind = (params.get("action") or "").strip()
    if kind and kind not in KINDS:
        raise RuleViolation("Use override, cancel, delete or decision.", field="action", code="bad_action")
    if kind:
        qs = AuditLog.objects.filter(_kind_q(kind))
    else:
        any_kind = Q()
        for pattern in KINDS.values():
            any_kind |= Q(action__iregex=pattern)
        qs = AuditLog.objects.filter(any_kind)

    project = (params.get("project") or "").strip()
    if project:
        if not project.isdigit():
            raise RuleViolation("Choose a project.", field="project", code="bad_input")
        qs = qs.filter(entity=f"project {project}")

    start, end = to_date(params.get("from"), "from"), to_date(params.get("to"), "to")
    if start and end and end < start:
        raise RuleViolation("The end date is before the start date.", field="to", code="bad_range")
    if start:
        qs = qs.filter(at_time__date__gte=start)
    if end:
        qs = qs.filter(at_time__date__lte=end)
    return qs.select_related("user").order_by("-at_time", "-id")


def projects_in_trail() -> list[dict]:
    """[{id, title, stage}] of every project an audit row names, by title."""
    entities = AuditLog.objects.filter(entity__startswith="project ").values_list("entity", flat=True).distinct()
    ids = {pid for e in entities if (pid := project_id_of(e))}
    return list(Project.objects.filter(id__in=ids).order_by("title", "id").values("id", "title", "stage"))


def project_titles(rows) -> dict[int, str]:
    """{project id: title} for the projects a page of rows mentions (one query)."""
    ids = {pid for r in rows if (pid := project_id_of(r.entity))}
    return dict(Project.objects.filter(id__in=ids).values_list("id", "title")) if ids else {}
