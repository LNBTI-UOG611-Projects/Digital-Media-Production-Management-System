"""Client invoice payments (Member 1).

Two ways to pay:
* Card, in test mode only (settings.PAYMENTS_TEST_MODE). Test card numbers stand in for a gateway; the payment is
  recorded through the Manager billing service, so balances and stage gates follow it. On a final invoice it counts at
  once; on a deposit invoice it waits for the manager's check (billing.approve_payment), because the deposit is what
  confirms the project.
* Bank-transfer slip: the client sends a link to the slip. It is saved as an unverified payment that does not count
  until staff approve it (billing.approve_payment) or reject it (billing.reject_payment).

The card number is checked and then dropped: only its last four digits go into the payment reference.
"""
import re
import secrets
from datetime import date
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.finance.models import Invoice, Payment
from apps.manager.common import audit
from apps.manager.services import billing
from apps.manager.services.money import CENT, balance_of, pending_on_invoice
from core.notify import notify

TEST_CARD_OK = "4242424242424242"
TEST_CARD_DECLINED = "4000000000000002"
URL = re.compile(r"^https?://\S+\.\S+$", re.IGNORECASE)


def payable_amount(inv: Invoice) -> Decimal:
    """What the client can still send: the balance less slips already waiting to be checked."""
    return max(balance_of(inv) - pending_on_invoice(inv), Decimal("0.00"))


def can_client_pay(inv: Invoice) -> bool:
    return billing.can_pay(inv) and payable_amount(inv) > 0


def _amount(raw, inv: Invoice) -> Decimal:
    try:
        amount = Decimal(str(raw)).quantize(CENT)
    except (InvalidOperation, ValueError, TypeError):
        raise ValidationError({"amount": "Enter the amount, e.g. 25000."})
    if not amount.is_finite() or amount <= 0:
        raise ValidationError({"amount": "The amount must be more than zero."})
    most = payable_amount(inv)
    if amount > most:
        raise ValidationError({"amount": f"You can pay at most {billing.lkr(most)} on this invoice now."})
    return amount


def _ensure_payable(inv: Invoice):
    if not billing.can_pay(inv):
        raise ValidationError({"detail": "This invoice cannot be paid online. Please contact us."})
    if payable_amount(inv) <= 0:
        raise ValidationError({"detail": "Nothing is left to pay on this invoice (some slips may still be waiting to be checked)."})


def _luhn_ok(digits: str) -> bool:
    total = 0
    for i, d in enumerate(reversed(digits)):
        n = int(d) * (2 if i % 2 else 1)
        total += n - 9 if n > 9 else n
    return total % 10 == 0


def _check_card(data) -> str:
    """Validate the test card form. Returns the last four digits."""
    errors = {}
    number = re.sub(r"[\s-]", "", str(data.get("card_number") or ""))
    if not str(data.get("card_name") or "").strip():
        errors["card_name"] = "Enter the name on the card."
    if not re.fullmatch(r"\d{12,19}", number) or not _luhn_ok(number):
        errors["card_number"] = "Enter a valid card number."
    elif number not in (TEST_CARD_OK, TEST_CARD_DECLINED):
        errors["card_number"] = "Test mode: use the test card 4242 4242 4242 4242."
    m = re.fullmatch(r"(\d{2})\s*/\s*(\d{2})", str(data.get("expiry") or "").strip())
    if not m or not 1 <= int(m.group(1)) <= 12:
        errors["expiry"] = "Enter the expiry date as MM/YY."
    else:
        today = timezone.localdate()
        if (2000 + int(m.group(2)), int(m.group(1))) < (today.year, today.month):
            errors["expiry"] = "This card has expired."
    if not re.fullmatch(r"\d{3,4}", str(data.get("cvc") or "").strip()):
        errors["cvc"] = "Enter the 3 or 4 digit security code."
    if errors:
        raise ValidationError(errors)
    if number == TEST_CARD_DECLINED:
        raise ValidationError({"card_number": "Your card was declined (test card). No money was taken."})
    return number[-4:]


def _tell_team(inv: Invoice, message: str, title: str):
    team = User.objects.filter(role__in=("owner", "manager"), is_active=True)
    notify(list(team), message, title=title, kind="payment", link=f"/manager/billing/{inv.id}")


def pay_by_card(inv: Invoice, data, user) -> tuple[Payment, str]:
    """Take a test-mode card payment. Returns (payment, the invoice's new status). A deposit waits for the manager's check."""
    if not settings.PAYMENTS_TEST_MODE:
        raise ValidationError({"detail": "Card payments are not available yet. Please pay by bank transfer."})
    with transaction.atomic():
        inv = Invoice.objects.select_for_update().select_related("project").get(pk=inv.pk)
        _ensure_payable(inv)
        amount = _amount(data.get("amount"), inv)
        last4 = _check_card(data)
        reference = f"TEST-{last4}-{secrets.token_hex(3).upper()}"
        check = inv.type == "deposit"
        payment, status = billing.record_payment(
            inv, {"amount": amount, "method": "online", "paid_on": str(timezone.localdate()), "reference": reference}, user,
            verified=not check,
        )
        if check:
            _tell_team(inv, f"{inv.project.title}: the client paid a deposit of {billing.lkr(amount)} by card (test mode). Please check it.",
                       "Deposit payment to check")
        else:
            _tell_team(inv, f"{inv.project.title}: the client paid {billing.lkr(amount)} by card (test mode) on the {inv.type} invoice.",
                       "Online payment received")
    return payment, status


def submit_slip(inv: Invoice, data, user) -> Payment:
    """Save a bank-transfer slip for staff to check: {amount, paid_on, reference, slip_link}."""
    errors = {}
    slip_link = str(data.get("slip_link") or "").strip()
    if not URL.match(slip_link):
        errors["slip_link"] = "Paste a link to the slip (for example a Google Drive link), starting with https://."
    reference = str(data.get("reference") or "").strip()[:100]
    paid_on = None
    try:
        paid_on = date.fromisoformat(str(data.get("paid_on") or ""))
        if paid_on > timezone.localdate():
            errors["paid_on"] = "The transfer date cannot be in the future."
    except ValueError:
        errors["paid_on"] = "Give the date you made the transfer."
    with transaction.atomic():
        inv = Invoice.objects.select_for_update().select_related("project").get(pk=inv.pk)
        _ensure_payable(inv)
        try:
            amount = _amount(data.get("amount"), inv)
        except ValidationError as e:
            errors.update(e.detail)
        if errors:
            raise ValidationError(errors)
        payment = Payment.objects.create(invoice=inv, amount=amount, method="bank_transfer", paid_on=paid_on,
                                         reference=reference, slip_link=slip_link, verified=False, status="recorded")
        audit(user, f"sent a bank slip of {billing.lkr(amount)} for the {inv.type} invoice", f"project {inv.project_id}")
        _tell_team(inv, f"{inv.project.title}: the client sent a bank slip of {billing.lkr(amount)} for the {inv.type} invoice. Please check it.",
                       "Payment slip to check")
    return payment
