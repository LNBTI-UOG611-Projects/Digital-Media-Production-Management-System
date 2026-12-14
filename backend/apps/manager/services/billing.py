"""Invoices and payments.

An invoice is unpaid -> partially_paid -> paid as payments are recorded (or cancelled). Its status is always worked out
from the payments, so the project stage gates (deposit paid before Confirmed, every invoice paid before Paid) follow it.
"""
from django.db import transaction
from django.utils import timezone

from apps.finance.models import Invoice, InvoiceItem, Payment

from ..common import audit, notify_many, to_date, to_money
from ..exceptions import RuleViolation
from .money import METHODS, OPEN_INVOICE, awaiting_check, balance_of, paid_on_invoice, parse_items, refresh_status, total_of

TYPES = ("deposit", "final")
NO_NEW_BILLING = ("paid", "closed", "cancelled")  # project stages where invoices can no longer be added or changed
NO_PAYMENT_CHANGES = ("paid", "closed")           # the 'Paid' gate has been passed: payments are history


def lkr(value) -> str:
    return f"LKR {value:,.2f}"


def client_users(project):
    return [c.user for c in project.client.contacts.select_related("user")]


def can_edit_invoice(inv) -> bool:
    return inv.status in OPEN_INVOICE and inv.project.stage not in NO_NEW_BILLING


def can_pay(inv) -> bool:
    return inv.status in OPEN_INVOICE and inv.project.stage not in NO_PAYMENT_CHANGES


def can_change_payments(inv) -> bool:
    return inv.status != "cancelled" and inv.project.stage not in NO_PAYMENT_CHANGES


def _ensure_billing_open(project):
    if project.stage in NO_NEW_BILLING:
        raise RuleViolation(f"This project is {project.stage}, so its invoices can no longer be changed.", code="locked_stage")


def _ensure_payments_open(project):
    if project.stage in NO_PAYMENT_CHANGES:
        raise RuleViolation(f"This project is {project.stage}, so its payments can no longer be changed.", code="locked_stage")


def _read_invoice(data, project, inv: Invoice | None = None) -> dict:
    out = {}
    if inv is None:
        if data.get("type") not in TYPES:
            raise RuleViolation("Choose deposit or final.", field="type", code="bad_type")
        if project.invoices.filter(type=data["type"]).exclude(status="cancelled").exists():
            raise RuleViolation(f"This project already has a {data['type']} invoice. Edit or cancel it instead.", field="type", code="duplicate")
        out["type"] = data["type"]
    if inv is None or "due_date" in data:
        out["due_date"] = to_date(data.get("due_date"), "due_date")
    if inv is None or "items" in data:
        out["items"] = parse_items(data.get("items"))
    return out


def _save_lines(inv: Invoice, items):
    InvoiceItem.objects.bulk_create([InvoiceItem(invoice=inv, **{k: v for k, v in i.items() if k not in ("package", "addon")}) for i in items])


def create_invoice(project, data, actor) -> Invoice:
    """Invoice a project: {type: deposit|final, due_date, items: [{description, quantity, unit_price}]}."""
    _ensure_billing_open(project)
    data = _read_invoice(data, project)
    with transaction.atomic():
        inv = Invoice.objects.create(project=project, quotation=project.quotation, type=data["type"], due_date=data["due_date"],
                                     amount=total_of(data["items"]), status="unpaid")
        _save_lines(inv, data["items"])
        audit(actor, f"created a {inv.type} invoice for {lkr(inv.amount)}", f"project {project.id}")
        notify_many(client_users(project), f"New {inv.type} invoice for {project.title}: {lkr(inv.amount)}" + (f", due {inv.due_date}." if inv.due_date else "."))
    return inv


def edit_invoice(inv: Invoice, data, actor) -> tuple[Invoice, str]:
    """Edit the due date or lines while the invoice is not fully paid. The new total cannot be below what is already paid.
    Returns (invoice, its status after the edit)."""
    project = inv.project
    _ensure_billing_open(project)
    if inv.status not in OPEN_INVOICE:
        raise RuleViolation(f"This invoice is {inv.status.replace('_', ' ')}, so it can no longer be edited.", code="not_open")
    data = _read_invoice(data, project, inv)
    if not data:
        raise RuleViolation("Nothing was changed.", code="no_change")
    paid = paid_on_invoice(inv)
    if "items" in data and total_of(data["items"]) < paid:
        raise RuleViolation(errors={"items": [f"{lkr(paid)} has already been paid, so the total cannot be lower than that."]}, code="below_paid")
    old_amount = inv.amount
    with transaction.atomic():
        if "due_date" in data:
            inv.due_date = data["due_date"]
        if "items" in data:
            inv.items.all().delete()  # nothing references an invoice line
            _save_lines(inv, data["items"])
            inv.amount = total_of(data["items"])
        inv.save()
        _, status = refresh_status(inv)
        audit(actor, f"edited the {inv.type} invoice ({lkr(old_amount)} -> {lkr(inv.amount)})", f"project {project.id}")
        notify_many(client_users(project), f"Your {inv.type} invoice for {project.title} was updated: {lkr(inv.amount)}" + (f", due {inv.due_date}." if inv.due_date else "."))
    return inv, status


def cancel_invoice(inv: Invoice, reason_raw, actor) -> Invoice:
    """Cancel an invoice with a reason. Only possible while no payment is recorded on it."""
    project = inv.project
    _ensure_billing_open(project)
    reason = str(reason_raw or "").strip()
    if len(reason) < 3:
        raise RuleViolation("Give a reason for cancelling this invoice.", field="reason", code="reason_required")
    if inv.status == "cancelled":
        raise RuleViolation("This invoice is already cancelled.", code="already_cancelled")
    if inv.payments.exclude(status__in=("void", "rejected")).exists():
        raise RuleViolation("Payments are recorded on this invoice. Void them (or reject the client's slips) first.", code="has_payments")
    with transaction.atomic():
        inv.status = "cancelled"
        inv.save(update_fields=["status", "updated_at"])
        audit(actor, f"cancelled the {inv.type} invoice ({lkr(inv.amount)}): {reason}", f"project {project.id}")
        notify_many(client_users(project), f"Your {inv.type} invoice for {project.title} ({lkr(inv.amount)}) was cancelled. Reason: {reason}")
    return inv


# ---------------------------------------------------------------- payments

def _read_payment(data, p: Payment | None = None) -> dict:
    out = {}
    if p is None or "amount" in data:
        amount = to_money(data.get("amount"), "amount")
        if not amount:
            raise RuleViolation("Enter the amount received.", field="amount", code="required")
        out["amount"] = amount
    if p is None or "method" in data:
        if data.get("method") not in METHODS:
            raise RuleViolation(f"Use one of: {', '.join(METHODS)}.", field="method", code="bad_method")
        out["method"] = data["method"]
    if p is None or "paid_on" in data:
        paid_on = to_date(data.get("paid_on"), "paid_on")
        if paid_on is None:
            raise RuleViolation("Give the date the money was received.", field="paid_on", code="required")
        if paid_on > timezone.localdate():
            raise RuleViolation("The payment date cannot be in the future.", field="paid_on", code="future_date")
        out["paid_on"] = paid_on
    if p is None or "reference" in data:
        out["reference"] = str(data.get("reference") or "").strip()[:100]
    if "slip_link" in data:
        out["slip_link"] = str(data.get("slip_link") or "").strip() or None
    return out


def _after_payment_change(inv: Invoice, action: str, actor) -> str:
    """Recalculate the invoice status, log it and tell the client when it becomes paid (or stops being paid)."""
    old, new = refresh_status(inv)
    project = inv.project
    if old != new:
        audit(actor, f"{inv.type} invoice is now {new.replace('_', ' ')} ({action})", f"project {project.id}")
    if new == "paid" and old != "paid":
        notify_many(client_users(project), f"Thank you: your {inv.type} invoice for {project.title} is fully paid.")
    elif old == "paid" and new != "paid":
        notify_many(client_users(project), f"Your {inv.type} invoice for {project.title} has a balance again: {lkr(balance_of(inv))}.")
    return new


def record_payment(inv: Invoice, data, actor, *, verified: bool = True) -> tuple[Payment, str]:
    """Record money received: {amount, method, paid_on, reference, slip_link}. It cannot be more than the balance.
    verified=False saves it as waiting for the manager's check (like a client's bank slip): it does not count until
    approve_payment, so the invoice cannot become paid and the deposit gate stays shut until then.
    Returns (payment, the invoice's new status)."""
    _ensure_payments_open(inv.project)
    if inv.status not in OPEN_INVOICE:
        raise RuleViolation(f"This invoice is {inv.status.replace('_', ' ')}, so no payment can be recorded.", code="not_open")
    data = _read_payment(data)
    balance = balance_of(inv)
    if data["amount"] > balance:
        raise RuleViolation(f"The balance is {lkr(balance)}. A payment cannot be more than that.", field="amount", code="over_balance")
    with transaction.atomic():
        p = Payment.objects.create(invoice=inv, verified=verified, status="recorded", **data)
        status = _after_payment_change(inv, f"payment {p.id}", actor)
        audit(actor, f"recorded a {p.method.replace('_', ' ')} payment of {lkr(p.amount)} on the {inv.type} invoice"
              + ("" if verified else ", waiting for the manager's check"), f"project {inv.project_id}")
    return p, status


def edit_payment(p: Payment, data, actor) -> tuple[Payment, str]:
    inv = p.invoice
    _ensure_payments_open(inv.project)
    if p.status == "void":
        raise RuleViolation("This payment was voided and cannot be edited.", code="void")
    if p.status == "rejected":
        raise RuleViolation("This slip was rejected and cannot be edited.", code="rejected")
    if inv.status == "cancelled":
        raise RuleViolation("This invoice was cancelled.", code="cancelled")
    data = _read_payment(data, p)
    changed = {k: v for k, v in data.items() if getattr(p, k) != v}
    if not changed:
        raise RuleViolation("Nothing was changed.", code="no_change")
    if "amount" in changed:
        room = inv.amount - (paid_on_invoice(inv) - p.amount)
        if changed["amount"] > room:
            raise RuleViolation(f"With the other payments, this payment can be at most {lkr(room)}.", field="amount", code="over_balance")
    old_amount = p.amount
    with transaction.atomic():
        for k, v in changed.items():
            setattr(p, k, v)
        p.save()
        status = _after_payment_change(inv, f"payment {p.id} edited", actor)
        audit(actor, f"edited a payment on the {inv.type} invoice ({', '.join(changed)}; {lkr(old_amount)} -> {lkr(p.amount)})", f"project {inv.project_id}")
    return p, status


def void_payment(p: Payment, reason_raw, actor) -> tuple[Payment, str]:
    """Void a payment entered by mistake (it is kept, marked void). The invoice balance goes back up."""
    inv = p.invoice
    _ensure_payments_open(inv.project)
    reason = str(reason_raw or "").strip()
    if len(reason) < 3:
        raise RuleViolation("Give a reason for voiding this payment.", field="reason", code="reason_required")
    if p.status == "void":
        raise RuleViolation("This payment is already void.", code="void")
    if p.status == "rejected":
        raise RuleViolation("This slip was rejected, so there is nothing to void.", code="rejected")
    if getattr(p, "refund", None):
        raise RuleViolation("This payment has a refund and cannot be voided.", code="refunded")
    with transaction.atomic():
        p.status, p.void_reason = "void", reason
        p.save(update_fields=["status", "void_reason", "updated_at"])
        status = _after_payment_change(inv, f"payment {p.id} voided", actor)
        audit(actor, f"voided a payment of {lkr(p.amount)} on the {inv.type} invoice: {reason}", f"project {inv.project_id}")
    return p, status


# ---------------------------------------------------------------- client payments waiting for a check
# A client's bank slip, and a client's card payment on a deposit invoice, are saved unverified. The manager approves
# (the money arrived: it now counts) or rejects them (with a reason for the client).

def _ensure_awaiting(p: Payment):
    if not awaiting_check(p):
        state = "rejected" if p.status == "rejected" else "voided" if p.status == "void" else "already approved"
        raise RuleViolation(f"This payment is {state}, so it is not waiting to be checked.", code="not_pending")


def approve_payment(p: Payment, actor) -> tuple[Payment, str]:
    """Approve a client's payment (bank slip or card deposit): the money has arrived, so it now counts towards the invoice."""
    inv = p.invoice
    _ensure_payments_open(inv.project)
    _ensure_awaiting(p)
    if inv.status not in OPEN_INVOICE:
        raise RuleViolation(f"This invoice is {inv.status.replace('_', ' ')}. Reject the slip instead.", code="not_open")
    balance = balance_of(inv)
    if p.amount > balance:
        raise RuleViolation(f"The balance is only {lkr(balance)}. Edit the slip amount or reject it.", field="amount", code="over_balance")
    with transaction.atomic():
        p.verified = True
        p.save(update_fields=["verified", "updated_at"])
        status = _after_payment_change(inv, f"slip {p.id} approved", actor)
        audit(actor, f"approved a client bank slip of {lkr(p.amount)} on the {inv.type} invoice", f"project {inv.project_id}")
        if status != "paid":  # a fully paid invoice already sends its own thank-you
            notify_many(client_users(inv.project), f"We received your payment of {lkr(p.amount)} for {inv.project.title}. Thank you.",
                        title="Payment confirmed", kind="payment", link=f"/client/invoices/{inv.id}")
    return p, status


def reject_payment(p: Payment, reason_raw, actor) -> Payment:
    """Reject a client's payment with a reason (e.g. the money never arrived). It is kept and never counts."""
    inv = p.invoice
    _ensure_awaiting(p)
    reason = str(reason_raw or "").strip()
    if len(reason) < 3:
        raise RuleViolation("Tell the client why the slip was rejected.", field="reason", code="reason_required")
    with transaction.atomic():
        p.status, p.void_reason = "rejected", reason
        p.save(update_fields=["status", "void_reason", "updated_at"])
        audit(actor, f"rejected a client bank slip of {lkr(p.amount)} on the {inv.type} invoice: {reason}", f"project {inv.project_id}")
        what = "payment slip" if p.method == "bank_transfer" else "payment"
        notify_many(client_users(inv.project), f"Your {what} of {lkr(p.amount)} for {inv.project.title} was not accepted: {reason}",
                    title="Payment slip rejected" if p.method == "bank_transfer" else "Payment not accepted", kind="payment", link=f"/client/invoices/{inv.id}")
    return p
