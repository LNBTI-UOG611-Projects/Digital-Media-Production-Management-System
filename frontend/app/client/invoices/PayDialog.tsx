"use client";

import { useState, type FormEvent } from "react";
import { Button, Field, Modal, inputClass, label } from "@/components/portal/ui";
import { ErrorText, fieldErrors } from "@/components/portal/useApi";
import { money, payByCard, sendSlip, type Invoice, type InvoiceDetail, type PaymentOptions } from "@/lib/client";
import { todayISO } from "@/lib/dates";

type Method = "card" | "bank";
type Errors = Record<string, string | undefined>;

const spaced = (digits: string) => digits.replace(/(\d{4})(?=\d)/g, "$1 ");

/**
 * Pay an invoice: by card (test mode; counts at once, except a deposit, which staff confirm first) or by sending a bank-transfer slip (staff check it first).
 * The card details are sent to the API once and kept nowhere in the browser after the dialog closes.
 */
export default function PayDialog({
  invoice,
  options,
  onClose,
  onDone,
}: {
  invoice: Invoice | null;
  options: PaymentOptions | null;
  onClose: () => void;
  onDone: (updated: InvoiceDetail, message: string) => void;
}) {
  return (
    <Modal open={!!invoice} onClose={onClose} title={invoice ? `Pay invoice #${invoice.id}` : "Pay invoice"}>
      {invoice && options && <PayForm key={invoice.id} invoice={invoice} options={options} onDone={onDone} />}
      {invoice && !options && <p className="text-sm text-muted">Loading payment options…</p>}
    </Modal>
  );
}

function PayForm({ invoice, options, onDone }: { invoice: Invoice; options: PaymentOptions; onDone: (updated: InvoiceDetail, message: string) => void }) {
  const [method, setMethod] = useState<Method>(options.card.available ? "card" : "bank");
  const [amount, setAmount] = useState(Number(invoice.payable).toFixed(2));
  const [card, setCard] = useState({ card_name: "", card_number: "", expiry: "", cvc: "" });
  const [slip, setSlip] = useState({ paid_on: todayISO(), reference: `INV-${invoice.id}`, slip_link: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const most = Number(invoice.payable);

  const clear = (k: string) => setErrors((e) => ({ ...e, [k]: undefined, form: undefined }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Errors = {};
    const n = Number(amount);
    if (!(n > 0)) found.amount = "Enter an amount more than zero.";
    else if (n > most) found.amount = `You can pay at most ${money(most)} now.`;
    if (method === "card") {
      if (!card.card_name.trim()) found.card_name = "Enter the name on the card.";
      if (card.card_number.replace(/\D/g, "").length < 12) found.card_number = "Enter the card number.";
      if (!/^\d{2}\/\d{2}$/.test(card.expiry)) found.expiry = "Use MM/YY.";
      if (!/^\d{3,4}$/.test(card.cvc)) found.cvc = "3 or 4 digits.";
    } else {
      if (!/^https?:\/\/\S+\.\S+$/i.test(slip.slip_link.trim())) found.slip_link = "Paste a link to the slip, starting with https://.";
      if (!slip.paid_on) found.paid_on = "Give the transfer date.";
      else if (slip.paid_on > todayISO()) found.paid_on = "The transfer date cannot be in the future.";
    }
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    setSending(true);
    try {
      const body = { amount: n.toFixed(2) };
      if (method === "card") {
        const res = await payByCard(invoice.id, { ...body, ...card, card_number: card.card_number.replace(/\D/g, "") });
        setCard({ card_name: "", card_number: "", expiry: "", cvc: "" });
        onDone(res.invoice, res.confirmed
          ? `Payment of ${money(n)} received. Reference ${res.reference}.`
          : `Payment of ${money(n)} received. Reference ${res.reference}. We will confirm your deposit shortly.`);
      } else {
        const res = await sendSlip(invoice.id, { ...body, ...slip, slip_link: slip.slip_link.trim() });
        onDone(res.invoice, `Slip for ${money(n)} sent. We will confirm it once the transfer reaches our account.`);
      }
    } catch (err) {
      setErrors(fieldErrors(err, "The payment could not be completed. Please try again."));
    } finally {
      setSending(false);
    }
  }

  const tab = (m: Method, text: string, disabled = false) => (
    <button
      type="button"
      role="tab"
      aria-selected={method === m}
      disabled={disabled}
      onClick={() => { setMethod(m); setErrors({}); }}
      className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition disabled:opacity-40 ${method === m ? "bg-white text-burgundy shadow-sm" : "text-muted hover:text-burgundy"}`}
    >
      {text}
    </button>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="rounded-lg bg-ivory px-3 py-2 text-sm">
        <p className="text-charcoal">
          {label(invoice.type)} invoice · {invoice.project_title}
        </p>
        <p className="text-muted">
          Balance {money(invoice.balance)}
          {Number(invoice.pending) > 0 && <> · {money(invoice.pending)} awaiting confirmation</>}
        </p>
      </div>

      <div role="tablist" aria-label="Payment method" className="flex gap-1 rounded-xl bg-ivory p-1">
        {tab("card", "Card", !options.card.available)}
        {tab("bank", "Bank transfer")}
      </div>

      {errors.form && <ErrorText>{errors.form}</ErrorText>}

      <Field label="Amount (LKR)" htmlFor="pay-amount" hint={`Up to ${money(most)}. You can pay part now and the rest later.`} error={errors.amount}>
        <input id="pay-amount" type="number" inputMode="decimal" min="1" max={most} step="0.01" value={amount}
          onChange={(e) => { setAmount(e.target.value); clear("amount"); }} className={inputClass} />
      </Field>

      {method === "card" ? (
        <>
          {options.card.test_mode && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <strong>Test mode:</strong> no real money is taken. Use card {spaced(options.card.test_cards.success)} with any future expiry
              and any 3-digit code. {spaced(options.card.test_cards.declined)} shows a declined card.
            </p>
          )}
          <Field label="Name on card" htmlFor="card-name" error={errors.card_name}>
            <input id="card-name" autoComplete="cc-name" value={card.card_name}
              onChange={(e) => { setCard((c) => ({ ...c, card_name: e.target.value })); clear("card_name"); }} className={inputClass} />
          </Field>
          <Field label="Card number" htmlFor="card-number" error={errors.card_number}>
            <input id="card-number" inputMode="numeric" autoComplete="cc-number" placeholder="1234 1234 1234 1234" maxLength={23}
              value={card.card_number}
              onChange={(e) => { setCard((c) => ({ ...c, card_number: spaced(e.target.value.replace(/\D/g, "").slice(0, 19)) })); clear("card_number"); }}
              className={inputClass} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Expiry" htmlFor="card-expiry" error={errors.expiry}>
              <input id="card-expiry" inputMode="numeric" autoComplete="cc-exp" placeholder="MM/YY" maxLength={5} value={card.expiry}
                onChange={(e) => {
                  const d = e.target.value.replace(/\D/g, "").slice(0, 4);
                  setCard((c) => ({ ...c, expiry: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }));
                  clear("expiry");
                }}
                className={inputClass} />
            </Field>
            <Field label="Security code" htmlFor="card-cvc" error={errors.cvc}>
              <input id="card-cvc" inputMode="numeric" autoComplete="cc-csc" placeholder="123" maxLength={4} value={card.cvc}
                onChange={(e) => { setCard((c) => ({ ...c, cvc: e.target.value.replace(/\D/g, "") })); clear("cvc"); }} className={inputClass} />
            </Field>
          </div>
          <Button type="submit" disabled={sending} className="w-full">
            {sending ? "Processing…" : `Pay ${money(Number(amount) || 0)}`}
          </Button>
        </>
      ) : (
        <>
          <div className="rounded-lg border border-line p-3 text-sm">
            <p className="mb-2 text-muted">Transfer to this account, using <strong className="text-charcoal">INV-{invoice.id}</strong> as the reference:</p>
            <dl className="grid grid-cols-[8rem_1fr] gap-y-1">
              <dt className="text-muted">Account name</dt><dd>{options.bank.account_name}</dd>
              <dt className="text-muted">Bank</dt><dd>{options.bank.bank}</dd>
              <dt className="text-muted">Branch</dt><dd>{options.bank.branch}</dd>
              <dt className="text-muted">Account number</dt><dd className="font-semibold tabular-nums">{options.bank.account_number}</dd>
            </dl>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Transfer date" htmlFor="slip-date" error={errors.paid_on}>
              <input id="slip-date" type="date" max={todayISO()} value={slip.paid_on}
                onChange={(e) => { setSlip((s) => ({ ...s, paid_on: e.target.value })); clear("paid_on"); }} className={inputClass} />
            </Field>
            <Field label="Reference (optional)" htmlFor="slip-ref" error={errors.reference}>
              <input id="slip-ref" maxLength={100} value={slip.reference}
                onChange={(e) => { setSlip((s) => ({ ...s, reference: e.target.value })); clear("reference"); }} className={inputClass} />
            </Field>
          </div>
          <Field label="Link to the slip" htmlFor="slip-link" hint="Upload a photo or PDF of the slip to Google Drive (or similar), share it, and paste the link." error={errors.slip_link}>
            <input id="slip-link" type="url" placeholder="https://drive.google.com/…" value={slip.slip_link}
              onChange={(e) => { setSlip((s) => ({ ...s, slip_link: e.target.value })); clear("slip_link"); }} className={inputClass} />
          </Field>
          <Button type="submit" disabled={sending} className="w-full">
            {sending ? "Sending…" : "Send slip for confirmation"}
          </Button>
        </>
      )}
    </form>
  );
}
