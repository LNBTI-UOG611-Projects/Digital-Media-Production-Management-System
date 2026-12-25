"""Answers built from live database rows: packages and add-ons, indicative availability, and a signed-in client's own
projects, invoices and deliverables.

Privacy: nothing here names a person. Crew, freelancers and other clients' work are never part of a reply; the
availability answer only counts how busy a day is.
"""
from datetime import timedelta

from django.conf import settings
from django.db.models import Q

from apps.deliverables.models import Deliverable
from apps.finance.models import Invoice
from apps.manager.services.money import balance_of
from apps.projects.models import Project
from apps.resources.models import StudioBooking
from apps.sales.models import AddOn, Package

from . import intents
from .matching import tokens
from .replies import (INDICATIVE, LINK_ENQUIRY_FORM, QR_AVAILABILITY, QR_COMPARE, QR_DELIVERABLES, QR_ENQUIRY,
                      QR_HUMAN, QR_INVOICE, QR_PACKAGES, QR_PROJECT, STUDIO_CONFIRMS, Reply, lkr, nice_date)

# ---- Packages and prices ------------------------------------------------------------------

SERVICE_WORDS = {"photography": "Photography", "videography": "Videography", "voice": "Voice-over", "presenting": "Presenting"}
GENERIC_NAME_WORDS = set(SERVICE_WORDS) | {"package", "shoot", "session"}
_COMPARE = {"compare", "comparison", "vs", "versus", "difference", "between", "better"}
_ADDONS = {"addon", "extra", "extras", "add"}
PRICE_NOTE = "These are starting prices. Your final price comes in a quotation, and " + STUDIO_CONFIRMS[0].lower() + STUDIO_CONFIRMS[1:]


def live_packages():
    return Package.objects.filter(is_active=True, deleted_at__isnull=True).order_by("service_type", "base_price", "id")


def live_addons():
    return AddOn.objects.filter(is_active=True, deleted_at__isnull=True).order_by("price", "id")


def mentioned_packages(text: str, packages) -> list:
    """Packages the message names, in the order it names them. A package counts as named when most of its name is
    there, or a word that only its name has (e.g. "premium")."""
    words = tokens(text)
    names = {p.pk: tokens(p.name) for p in packages}
    counts = {}
    for ws in names.values():
        for w in set(ws):
            counts[w] = counts.get(w, 0) + 1
    found = []
    for p in packages:
        ws = names[p.pk]
        if not ws:
            continue
        hits = [w for w in ws if w in words]
        distinctive = [w for w in hits if counts[w] == 1 and w not in GENERIC_NAME_WORDS]
        if distinctive or len(hits) / len(ws) >= 2 / 3:
            found.append((min(words.index(w) for w in hits), p))
    return [p for _, p in sorted(found, key=lambda f: f[0])]


def _package_line(p) -> str:
    revisions = f"{p.revision_limit} revision round{'s' if p.revision_limit != 1 else ''}"
    return f"• {p.name} ({p.service_type}): from {lkr(p.base_price)}, {revisions}"


def compare_reply(a, b) -> Reply:
    cheaper, dearer = sorted((a, b), key=lambda p: p.base_price)
    diff = dearer.base_price - cheaper.base_price
    lines = [f"Here is how {a.name} and {b.name} compare:", ""]
    for p in (a, b):
        lines.append(_package_line(p))
        if p.description:
            lines.append(f"  {p.description.strip()}")
    lines += ["", f"{dearer.name} starts {lkr(diff)} higher than {cheaper.name}." if diff else "Both start at the same price.",
              "", PRICE_NOTE]
    return Reply("\n".join(lines), intents.PACKAGES_PRICING, [QR_ENQUIRY, QR_AVAILABILITY, QR_HUMAN],
                 [LINK_ENQUIRY_FORM])


def packages_reply(text: str) -> Reply:
    packages = list(live_packages())
    words = set(tokens(text))
    if not packages:
        return Reply("Our packages are being updated right now. A member of the team can give you current prices.",
                     intents.PACKAGES_PRICING, [QR_HUMAN, QR_ENQUIRY], handover_suggested=True)

    named = mentioned_packages(text, packages)
    wants_compare = bool(words & _COMPARE)
    if len(named) >= 2:
        return compare_reply(named[0], named[1])
    if wants_compare:
        return Reply("Which two packages would you like to compare? For example: \"Compare "
                     f"{packages[0].name} and {packages[-1].name}\".\n\n" + "\n".join(_package_line(p) for p in packages),
                     intents.PACKAGES_PRICING, [QR_ENQUIRY, QR_HUMAN])
    if len(named) == 1:
        p = named[0]
        text_out = "\n".join(filter(None, [_package_line(p), p.description.strip() if p.description else "", "", PRICE_NOTE]))
        return Reply(text_out, intents.PACKAGES_PRICING, [QR_COMPARE, QR_ENQUIRY, QR_AVAILABILITY], [LINK_ENQUIRY_FORM])

    if words & _ADDONS:
        addons = list(live_addons())
        if not addons:
            return Reply("We have no add-ons listed right now. Ask the team if you need something extra.",
                         intents.PACKAGES_PRICING, [QR_PACKAGES, QR_HUMAN])
        lines = ["Add-ons you can include with a package:"] + [f"• {a.name}: {lkr(a.price)}" for a in addons]
        return Reply("\n".join(lines + ["", PRICE_NOTE]), intents.PACKAGES_PRICING, [QR_PACKAGES, QR_ENQUIRY])

    services = [label for word, label in SERVICE_WORDS.items() if word in words]
    shown = [p for p in packages if p.service_type in services] if services else packages
    if not shown:
        shown = packages
        lead = f"We have no {services[0].lower()} package listed right now, but here is what we offer:"
    else:
        lead = f"Our {services[0].lower()} packages:" if services and len(services) == 1 else "Our packages:"
    lines = [lead] + [_package_line(p) for p in shown]
    return Reply("\n".join(lines + ["", PRICE_NOTE]), intents.PACKAGES_PRICING, [QR_COMPARE, QR_ENQUIRY, QR_AVAILABILITY])


# ---- Availability ---------------------------------------------------------------------------

BOOKED_STAGES = ("confirmed", "pre_production", "production")  # work that holds a day


def busy_count(day) -> int:
    """How many pieces of booked work fall on a day: confirmed projects running that day plus studio bookings."""
    projects = Project.objects.filter(stage__in=BOOKED_STAGES).filter(
        Q(start_date__lte=day, end_date__gte=day) | Q(start_date=day, end_date__isnull=True)).count()
    studio = StudioBooking.objects.filter(status="booked", from_time__date__lte=day, to_time__date__gte=day).count()
    return projects + studio


def availability_reply(day, today) -> Reply:
    links = [LINK_ENQUIRY_FORM]
    if day < today:
        return Reply(f"{nice_date(day)} has already passed. Which date are you thinking of?", intents.AVAILABILITY,
                     [QR_HUMAN])
    busy = busy_count(day)
    full_at = int(getattr(settings, "CHATBOT_BUSY_DAY", 3))
    if busy == 0:
        hint = "looks open"
    elif busy < full_at:
        hint = "has some bookings already, but there may still be room"
    else:
        hint = "looks busy, so space may be limited"
    lines = [f"{INDICATIVE}: {nice_date(day)} {hint}."]
    if day - today < timedelta(days=3):
        lines.append("That is short notice, so please talk to the team as soon as you can.")
    lines.append(STUDIO_CONFIRMS)
    return Reply(" ".join(lines), intents.AVAILABILITY, [QR_ENQUIRY, QR_AVAILABILITY, QR_HUMAN], links)


# ---- A signed-in client's own records ------------------------------------------------------

STAGE_LABELS = {
    "enquiry": "enquiry received", "quoted": "quotation sent", "confirmed": "confirmed",
    "pre_production": "being planned", "production": "in production (shooting or recording)",
    "post_production": "being edited", "review": "ready for your review", "delivered": "delivered",
    "paid": "paid", "closed": "completed", "cancelled": "cancelled",
}
DELIVERABLE_LABELS = {
    "draft": "being worked on", "in_progress": "being worked on", "in_review": "a proof is ready for your review",
    "changes_requested": "your changes are being made", "approved": "approved", "delivered": "delivered",
}
MAX_ROWS = 5


def project_status_reply(client) -> Reply:
    projects = list(Project.objects.filter(client=client).order_by("-start_date", "-id")[: MAX_ROWS + 1])
    if not projects:
        return Reply("You have no projects with us yet. Would you like to start an enquiry?", intents.PROJECT_STATUS,
                     [QR_ENQUIRY, QR_PACKAGES])
    lines = ["Your projects:"]
    for p in projects[:MAX_ROWS]:
        when = f", {nice_date(p.start_date)}" if p.start_date else ""
        lines.append(f"• {p.title}: {STAGE_LABELS.get(p.stage, p.stage.replace('_', ' '))}{when}")
    if len(projects) > MAX_ROWS:
        lines.append("Older projects are in your portal.")
    return Reply("\n".join(lines), intents.PROJECT_STATUS, [QR_DELIVERABLES, QR_INVOICE, QR_HUMAN],
                 [{"label": "Open my projects", "href": "/client/projects"}])


def invoice_balance_reply(client) -> Reply:
    invoices = (Invoice.objects.filter(project__client=client).exclude(status="cancelled")
                .select_related("project").prefetch_related("payments__refund").order_by("due_date", "id"))
    owing = [(inv, balance_of(inv)) for inv in invoices]
    owing = [(inv, bal) for inv, bal in owing if bal > 0]
    if not owing:
        return Reply("You have nothing to pay right now. Thank you!", intents.INVOICE_BALANCE, [QR_PROJECT, QR_DELIVERABLES],
                     [{"label": "Open my invoices", "href": "/client/invoices"}])
    total = sum(bal for _, bal in owing)
    lines = [f"Your balance is {lkr(total)} across {len(owing)} invoice{'s' if len(owing) != 1 else ''}:"]
    for inv, bal in owing[:MAX_ROWS]:
        due = f", due {nice_date(inv.due_date)}" if inv.due_date else ""
        lines.append(f"• Invoice #{inv.pk} ({inv.type}, {inv.project.title}): {lkr(bal)}{due}")
    lines.append("Payments you have just sent may still be waiting for the studio to check them.")
    links = [{"label": f"Invoice #{inv.pk}", "href": f"/client/invoices/{inv.pk}"} for inv, _ in owing[:3]]
    return Reply("\n".join(lines), intents.INVOICE_BALANCE, [QR_PROJECT, QR_HUMAN], links)


def deliverable_status_reply(client) -> Reply:
    deliverables = list(Deliverable.objects.filter(project__client=client).exclude(project__stage="cancelled")
                        .select_related("project").prefetch_related("versions").order_by("-id")[: MAX_ROWS + 1])
    if not deliverables:
        return Reply("Nothing has been delivered yet. Once the team shares a proof, it appears in your portal.",
                     intents.DELIVERABLE_STATUS, [QR_PROJECT, QR_HUMAN])
    lines = ["Your photos, videos and recordings:"]
    for d in deliverables[:MAX_ROWS]:
        visible = [v for v in d.versions.all() if v.visibility == "client_visible"]
        label = DELIVERABLE_LABELS.get(d.status, d.status.replace("_", " "))
        if d.status == "in_review" and not visible:
            label = "being prepared for review"
        lines.append(f"• {d.name} ({d.project.title}): {label}")
    lines.append("Proof links open in your portal. Final download links unlock once the project's balance is paid.")
    return Reply("\n".join(lines), intents.DELIVERABLE_STATUS, [QR_INVOICE, QR_PROJECT, QR_HUMAN],
                 [{"label": "Open my projects", "href": "/client/projects"}])


PERSONAL_ANSWERS = {
    intents.PROJECT_STATUS: project_status_reply,
    intents.INVOICE_BALANCE: invoice_balance_reply,
    intents.DELIVERABLE_STATUS: deliverable_status_reply,
}
