"""Money rules shared by quotations, invoices and payments: line items, totals, balances and invoice status."""
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from ..common import to_money
from ..exceptions import RuleViolation

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
METHODS = ("cash", "bank_transfer", "card", "cheque", "online")
OPEN_INVOICE = ("unpaid", "partially_paid")  # an invoice that can still be edited and paid


def line_amount(quantity: Decimal, unit_price: Decimal) -> Decimal:
    return (quantity * unit_price).quantize(CENT, rounding=ROUND_HALF_UP)


def parse_items(raw, catalog=None) -> list[dict]:
    """Read [{description, quantity, unit_price}] into clean line items with amounts.

    catalog: optional (packages, addons) dicts {id: obj}. A line may then name a package or add-on instead of a
    description and price; their name and price are used unless the line gives its own.
    Errors come back per line, e.g. {"items": ["Line 2: enter a price."]}.
    """
    if not isinstance(raw, list) or not raw:
        raise RuleViolation(errors={"items": ["Add at least one line."]}, code="bad_lines")
    if len(raw) > 100:
        raise RuleViolation(errors={"items": ["Use at most 100 lines."]}, code="bad_lines")
    packages, addons = catalog or ({}, {})
    out, errors = [], []
    for n, line in enumerate(raw, start=1):
        if not isinstance(line, dict):
            errors.append(f"Line {n}: not a line item.")
            continue
        package = packages.get(_int(line.get("package"))) if line.get("package") else None
        addon = addons.get(_int(line.get("addon"))) if line.get("addon") else None
        if (line.get("package") and package is None) or (line.get("addon") and addon is None):
            errors.append(f"Line {n}: that package or add-on does not exist.")
            continue
        source = package or addon
        description = str(line.get("description") or (source.name if source else "")).strip()[:255]
        try:
            quantity = Decimal(str(line.get("quantity") if line.get("quantity") not in (None, "") else 1))
        except (InvalidOperation, ValueError):
            quantity = None
        try:
            price = to_money(line.get("unit_price"), "unit_price")
        except RuleViolation:
            price = "bad"
        if price is None and source is not None:
            price = getattr(source, "base_price", None) or getattr(source, "price", None)
        if not description:
            errors.append(f"Line {n}: describe the line.")
        elif quantity is None or not quantity.is_finite() or quantity <= 0 or quantity > 10000:
            errors.append(f"Line {n}: the quantity must be more than 0.")
        elif price is None or price == "bad":
            errors.append(f"Line {n}: enter a price that is 0 or more.")
        else:
            quantity = quantity.quantize(CENT)
            out.append({"description": description, "quantity": quantity, "unit_price": price,
                        "amount": line_amount(quantity, price), "package": package, "addon": addon})
    if errors:
        raise RuleViolation(errors={"items": errors}, code="bad_lines")
    if total_of(out) <= 0:
        raise RuleViolation(errors={"items": ["The total must be more than zero."]}, code="zero_total")
    return out


def total_of(items) -> Decimal:
    return sum((i["amount"] if isinstance(i, dict) else i.amount for i in items), ZERO)


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


# ---- invoices and payments

def counts_as_paid(payment) -> bool:
    """A payment counts once it is recorded and verified. A client's bank slip is saved unverified until staff approve it;
    a rejected slip (status 'rejected') or a voided payment never counts."""
    return payment.status == "recorded" and payment.verified


def awaiting_check(payment) -> bool:
    """A client's payment (bank slip, or card payment on a deposit) that the manager has not approved or rejected yet."""
    return payment.status == "recorded" and not payment.verified


def paid_on_invoice(invoice) -> Decimal:
    """What the client has paid: recorded, verified payments, less any refunds."""
    total = ZERO
    for p in invoice.payments.all():
        if not counts_as_paid(p):
            continue
        refund = getattr(p, "refund", None)  # None when there is no refund
        total += p.amount - (refund.amount if refund else ZERO)
    return total


def pending_on_invoice(invoice) -> Decimal:
    """Client payments still waiting for the manager's check."""
    return sum((p.amount for p in invoice.payments.all() if awaiting_check(p)), ZERO)


def balance_of(invoice) -> Decimal:
    return max(invoice.amount - paid_on_invoice(invoice), ZERO) if invoice.status != "cancelled" else ZERO


def status_for(invoice) -> str:
    """unpaid, partially_paid or paid, from the payments. A cancelled invoice stays cancelled."""
    if invoice.status == "cancelled":
        return "cancelled"
    paid = paid_on_invoice(invoice)
    if invoice.amount > 0 and paid >= invoice.amount:
        return "paid"
    return "partially_paid" if paid > 0 else "unpaid"


def refresh_status(invoice) -> tuple[str, str]:
    """Save the invoice's status from its payments. Returns (old, new)."""
    old = invoice.status
    new = status_for(invoice)
    if new != old:
        invoice.status = new
        invoice.save(update_fields=["status", "updated_at"])
    return old, new
