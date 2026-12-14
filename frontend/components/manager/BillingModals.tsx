"use client";
// Invoice and payment dialogs (Manager > Billing and a project's Invoices card).

import { useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Field, FormError, Input, Select } from "@/components/ui/Form";
import { blankLine, LineItems, toLines, toPayload, type Line } from "@/components/ui/LineItems";
import { Modal } from "@/components/ui/Modal";
import { apiPatch, apiPost } from "@/lib/apiClient";
import { moneyExact, titleCase } from "@/lib/format";
import type { InvoiceDetailData, PaymentRow } from "@/lib/managerTypes";
import { useAction } from "@/lib/useApiClient";

type Done = { onClose: () => void; onDone: (id: number) => void };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date());

/**
 * Create an invoice for a project (invoice omitted) or edit an open one.
 * For a new invoice, `suggest` fills the first line (for example 50% of the budget as the deposit).
 */
export function InvoiceModal({ projectId, invoice, takenTypes = [], budget, onClose, onDone }: Done & {
  projectId: number; invoice?: InvoiceDetailData; takenTypes?: string[]; budget?: string | null;
}) {
  const firstType = (["deposit", "final"] as const).find((t) => !takenTypes.includes(t)) ?? "deposit";
  const [type, setType] = useState<"deposit" | "final">(invoice?.type ?? firstType);
  const [due, setDue] = useState(invoice?.due_date ?? "");
  const suggest = (t: string) => (budget && Number(budget) > 0
    ? [blankLine({ description: t === "deposit" ? "Deposit (50% of the agreed budget)" : "Final balance", unit_price: String(t === "deposit" ? Math.round(Number(budget) * 50) / 100 : "") })]
    : [blankLine({ description: t === "deposit" ? "Deposit" : "Final balance" })]);
  const [lines, setLines] = useState<Line[]>(() => (invoice ? toLines(invoice.items) : suggest(firstType)));
  const act = useAction();
  const guard = useConfirmedSubmit();
  const total = lines.reduce((n, l) => n + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0), 0);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    guard.request(e.currentTarget, invoice ? null : {
      title: `Create the ${type} invoice?`,
      message: <p>The invoice for {moneyExact(String(total))} is created and the client&apos;s contacts are notified.</p>,
      confirmLabel: "Create invoice",
    }, save);
  }

  async function save() {
    const body = { due_date: due, items: toPayload(lines) };
    const out = await act.run(() => (invoice
      ? apiPatch<{ id: number }>(`/manager/invoices/${invoice.id}/`, body)
      : apiPost<{ id: number }>(`/manager/projects/${projectId}/invoices/`, { ...body, type })));
    if (out) onDone(out.id);
  }

  return (
    <Modal title={invoice ? `Edit ${invoice.number}` : "New invoice"} onClose={onClose} wide>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <FormError message={act.error} />
        {invoice && Number(invoice.paid) > 0 && (
          <p className="rounded-lg bg-ivory px-3 py-2 text-sm text-muted">{moneyExact(invoice.paid)} has been paid. The new total cannot be lower than that.</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type" htmlFor="inv-type" error={act.fields.type?.[0]} hint={invoice ? undefined : "A deposit must be paid before the project can be confirmed."}>
            <Select id="inv-type" value={type} disabled={Boolean(invoice)} onChange={(e) => { const t = e.target.value as "deposit" | "final"; setType(t); setLines(suggest(t)); }}>
              <option value="deposit" disabled={!invoice && takenTypes.includes("deposit")}>Deposit</option>
              <option value="final" disabled={!invoice && takenTypes.includes("final")}>Final</option>
            </Select>
          </Field>
          <Field label="Due date (optional)" htmlFor="inv-due" error={act.fields.due_date?.[0]}><Input id="inv-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
        <LineItems lines={lines} onChange={setLines} errors={act.fields.items} />
        <p className="text-xs text-muted">The client&apos;s contacts are notified{invoice ? " of the change" : ""}.</p>
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn type="submit" disabled={act.busy}>{act.busy ? "Saving…" : invoice ? "Save invoice" : "Create invoice"}</Btn>
        </div>
      </form>
      {guard.modal}
    </Modal>
  );
}

/** Record a payment (payment omitted) or edit one. The amount cannot be more than what is still owed. */
export function PaymentModal({ invoice, payment, onClose, onDone }: Done & { invoice: InvoiceDetailData; payment?: PaymentRow }) {
  const room = Number(invoice.balance) + (payment ? Number(payment.amount) : 0);
  const [form, setForm] = useState({
    amount: payment ? String(Number(payment.amount)) : String(Number(invoice.balance)), method: payment?.method ?? "bank_transfer",
    paid_on: payment?.paid_on ?? today(), reference: payment?.reference ?? "", slip_link: payment?.slip_link ?? "",
  });
  const act = useAction();
  const guard = useConfirmedSubmit();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const after = Math.max(room - (Number(form.amount) || 0), 0);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    guard.request(e.currentTarget, payment ? null : {
      title: `Record ${moneyExact(form.amount)}?`,
      message: <p>The payment counts towards {invoice.number} straight away.{after === 0 ? " The invoice will be marked paid and the client thanked." : ""}</p>,
      confirmLabel: "Record payment",
    }, save);
  }

  async function save() {
    const out = await act.run(() => (payment
      ? apiPatch<{ id: number }>(`/manager/payments/${payment.id}/`, form)
      : apiPost<{ id: number }>(`/manager/invoices/${invoice.id}/payments/`, form)));
    if (out) onDone(out.id);
  }

  return (
    <Modal title={payment ? "Edit payment" : `Record a payment on ${invoice.number}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <FormError message={act.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (LKR)" htmlFor="pay-amount" error={act.fields.amount?.[0]} hint={`At most ${moneyExact(room)}`}>
            <Input id="pay-amount" type="number" rule="money" min="0.01" step="0.01" max={room} value={form.amount} onChange={set("amount")} required />
          </Field>
          <Field label="Method" htmlFor="pay-method" error={act.fields.method?.[0]}>
            <Select id="pay-method" value={form.method} onChange={set("method")}>
              {invoice.methods.map((m) => (<option key={m} value={m}>{titleCase(m)}</option>))}
            </Select>
          </Field>
          <Field label="Date received" htmlFor="pay-date" error={act.fields.paid_on?.[0]}><Input id="pay-date" type="date" max={today()} value={form.paid_on} onChange={set("paid_on")} required /></Field>
          <Field label="Reference (optional)" htmlFor="pay-ref" error={act.fields.reference?.[0]}><Input id="pay-ref" rule="code" placeholder="Bank ref, cheque no…" value={form.reference} onChange={set("reference")} /></Field>
        </div>
        <Field label="Slip link (optional)" htmlFor="pay-slip"><Input id="pay-slip" type="url" rule="url" placeholder="https://…" value={form.slip_link} onChange={set("slip_link")} /></Field>
        <p className="rounded-lg bg-ivory px-3 py-2 text-sm">Balance after this payment: <span className="font-semibold">{moneyExact(after)}</span>{after === 0 && " · the invoice will be marked paid"}</p>
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn type="submit" disabled={act.busy || !(Number(form.amount) > 0)}>{act.busy ? "Saving…" : payment ? "Save payment" : "Record payment"}</Btn>
        </div>
      </form>
      {guard.modal}
    </Modal>
  );
}
