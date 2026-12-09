"""Deliverable slots: what a project must hand over, its due date and editor, and the proof/final links of its latest version.

Quality control of a submitted version lives in services/ops.py (approve_deliverable).
"""
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.deliverables.models import Deliverable

from ..common import audit, find, full_name, need, notify, text, to_date
from ..exceptions import RuleViolation
from .rules import final_link_allowed

TYPES = ("video", "photo", "audio", "design", "other")


def _ensure_open(project, final_only=False):
    """Cancelled projects are frozen. A closed project only takes a final link (it has been paid)."""
    if project.stage == "cancelled" or (project.stage == "closed" and not final_only):
        raise RuleViolation(f"This project is {project.stage}, so its deliverables can no longer be changed.", code="archived")


def _editor(raw):
    """Editing is employee work (freelancers only do photo and video), and the person must be active."""
    if raw in (None, ""):
        return None
    u = find(User, raw)
    if u.role != "employee":
        raise RuleViolation("Only employees can edit deliverables.", field="editor", code="not_employee")
    if u.status != "active":
        raise RuleViolation(f"{full_name(u)} is {u.status}.", field="editor", code="inactive")
    return u


def _link(data, field):
    value = text(data, field, max_len=2000)
    if value and not value.lower().startswith(("http://", "https://")):
        raise RuleViolation("Use a full web link starting with https://", field=field, code="bad_input")
    return value


def _fields(data, d=None) -> dict:
    out = {}
    if "name" in data or d is None:
        out["name"] = text(data, "name", max_len=255, required=True)
    if "type" in data or d is None:
        kind = text(data, "type", required=True).lower()
        if kind not in TYPES:
            raise RuleViolation(f"Use one of: {', '.join(TYPES)}.", field="type", code="bad_input")
        out["type"] = kind
    if "due_date" in data:
        due = to_date(data["due_date"], "due_date")
        if due and due < timezone.localdate() and (d is None or due != d.due_date):
            raise RuleViolation("The due date has already passed.", field="due_date", code="bad_input")
        out["due_date"] = due
    if "editor" in data:
        out["editor"] = _editor(data["editor"])
    return out


def create_deliverable(project, data, actor) -> Deliverable:
    _ensure_open(project)
    fields = _fields(data)
    if project.deliverables.filter(name__iexact=fields["name"]).exists():
        raise RuleViolation("This project already has a deliverable with this name.", field="name", code="duplicate")
    with transaction.atomic():
        d = Deliverable.objects.create(project=project, status="draft", **fields)
        if d.editor:
            notify(d.editor, f"You are the editor for {d.name} on {project.title}" + (f", due {d.due_date:%d %b}." if d.due_date else "."))
        audit(actor, f"added deliverable {d.name}", f"project {project.id}")
    return d


def _tell_editors(d, old):
    if old == d.editor:
        return
    if old:
        notify(old, f"{d.name} on {d.project.title} has been given to another editor.")
    if d.editor:
        notify(d.editor, f"You are now the editor for {d.name} on {d.project.title}" + (f", due {d.due_date:%d %b}." if d.due_date else "."))


def _fields_changed(data, d) -> bool:
    """Does `data` change any slot field (name, type, due date, editor) rather than just repeat it?"""
    current = {"name": d.name, "type": d.type, "due_date": d.due_date.isoformat() if d.due_date else "", "editor": str(d.editor_id or "")}
    return any(k in data and str(data[k] or "").strip().lower() != str(current[k]).lower() for k in current)


def update_deliverable(d: Deliverable, data, actor) -> Deliverable:
    """Edit name, type, due date and editor, and the latest version's proof_link / final_link.
    A final link (the clean, full-quality file) may only be given once the client has paid."""
    latest = d.versions.order_by("-version_no", "-id").first()
    # Only links that actually change count (an edit form sends the current ones back unchanged).
    links = {k for k in ("proof_link", "final_link") if k in data and (latest is None or (data[k] or None) != (getattr(latest, k) or None))}
    _ensure_open(d.project, final_only=links == {"final_link"} and not (_fields_changed(data, d)))
    fields = _fields(data, d)
    if "name" in fields and d.project.deliverables.filter(name__iexact=fields["name"]).exclude(pk=d.pk).exists():
        raise RuleViolation("This project already has a deliverable with this name.", field="name", code="duplicate")
    v = latest
    if links and v is None:
        raise RuleViolation("Nothing has been submitted yet, so there is no version to link.", code="no_version")
    if "proof_link" in links and not _link(data, "proof_link"):
        raise RuleViolation("A proof link cannot be empty.", field="proof_link", code="required")
    if data.get("final_link") and not final_link_allowed(d.project):
        raise RuleViolation("The final link can only be added after the client has paid.", field="final_link", code="unpaid")
    old_editor = d.editor
    with transaction.atomic():
        changed = [f for f, val in fields.items() if getattr(d, f) != val]
        for f in changed:
            setattr(d, f, fields[f])
        if changed:
            d.save()
        if links:
            if "proof_link" in links:
                v.proof_link, v.link_status = _link(data, "proof_link"), "ok"
            if "final_link" in links:
                v.final_link = _link(data, "final_link") or None
            v.save()
            changed += sorted(links)
        if changed:
            audit(actor, f"edited deliverable {d.name} ({', '.join(changed)})", f"project {d.project_id}")
        _tell_editors(d, old_editor)
    return d


def reassign_editor(d: Deliverable, editor_raw, actor) -> Deliverable:
    need({"editor": editor_raw}, "editor")
    _ensure_open(d.project)
    if d.status == "approved":
        raise RuleViolation("This deliverable is already approved.", code="approved")
    new = _editor(editor_raw)
    if new == d.editor:
        raise RuleViolation(f"{full_name(new)} is already the editor.", field="editor", code="same")
    old = d.editor
    with transaction.atomic():
        d.editor = new
        d.save(update_fields=["editor", "updated_at"])
        _tell_editors(d, old)
        audit(actor, f"reassigned {d.name} to {full_name(new)}" + (f" (was {full_name(old)})" if old else ""), f"project {d.project_id}")
    return d


def delete_deliverable(d: Deliverable, actor):
    """Only a slot nobody has submitted anything to may be deleted."""
    if d.versions.exists():
        raise RuleViolation("Work has been submitted for this deliverable, so it is kept.", code="has_versions")
    _ensure_open(d.project)
    with transaction.atomic():
        if d.editor:
            notify(d.editor, f"{d.name} on {d.project.title} has been removed.")
        audit(actor, f"deleted deliverable {d.name}", f"project {d.project_id}")
        d.delete()
