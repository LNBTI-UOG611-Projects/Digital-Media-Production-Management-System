"use client";

import Link from "next/link";
import { useState } from "react";
import { InvoiceModal, PaymentModal } from "@/components/manager/BillingModals";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { Field, Textarea } from "@/components/ui/Form";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { apiPost } from "@/lib/apiClient";
import { fmtDateYear, moneyExact, titleCase } from "@/lib/format";
import type { InvoiceDetailData, PaymentRow } from "@/lib/managerTypes";
import { useAction, useApi } from "@/lib/useApiClient";

type Dialog = { kind: "edit" | "cancel" | "pay" } | { kind: "editPayment" | "voidPayment" | "approve" | "reject"; payment: PaymentRow };
const awaiting = (p: PaymentRow) => p.status === "recorded" && !p.verified;
const linkBtn = "text-burgundy hover:underline focus:outline-none focus-visible:underline";

export default function InvoiceDetail({ id }: { id: string }) {
  const { data, error, reload } = useApi<InvoiceDetailData>(`/manager/invoices/${id}/`);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const act = useAction();

  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Loading />;
  const inv = data;
  const open = (d: Dialog) => { act.clear(); setReason(""); setNotice(""); setDialog(d); };
  const close = () => setDialog(null);
  const done = (message: string) => { setDialog(null); setNotice(message); reload(); };
  const recorded = inv.payments.filter((p) => p.status === "recorded").length;
  const toCheck = inv.payments.filter(awaiting);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <p className="text-sm"><Link href="/manager/billing" className="text-burgundy hover:underline">← Billing</Link></p>
      <PageHead
        title={`${inv.number} · ${titleCase(inv.type)}`}
        subtitle={inv.client}
        actions={(
          <>
            <Badge tone={statusTone(inv.status)}>{titleCase(inv.status)}</Badge>
            {inv.can_edit && <Btn variant="outline" onClick={() => open({ kind: "edit" })}>Edit</Btn>}
            {inv.can_edit && <Btn variant="danger" onClick={() => open({ kind: "cancel" })}>Cancel invoice</Btn>}
            {inv.can_pay && <Btn onClick={() => open({ kind: "pay" })}>Record payment</Btn>}
          </>
        )}
      />
      <p className="-mt-3 text-sm"><Link href={`/manager/projects/${inv.project_id}`} className="text-burgundy hover:underline">{inv.project}</Link> <span className="text-muted">({titleCase(inv.project_stage)})</span></p>
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">{notice}</p>}
      {!inv.can_change_payments && inv.status !== "cancelled" && (
        <p className="rounded-xl border border-line bg-ivory px-4 py-2 text-sm text-muted">The project is {inv.project_stage}, so this invoice and its payments are read-only.</p>
      )}

      {toCheck.length > 0 && (
        <p className="rounded-xl border border-gold bg-gold/10 px-4 py-2 text-sm text-charcoal">
          <span className="font-semibold">{toCheck.length} client payment{toCheck.length === 1 ? "" : "s"} ({moneyExact(inv.awaiting)}) waiting for your check.</span>{" "}
          {inv.type === "deposit" ? "The deposit only counts, and the project can only be confirmed, once you approve it." : "It only counts once you approve it."}
          {" "}Check the money has reached the account first.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {[["Invoice total", inv.amount, ""], ["Paid", inv.paid, ""], ["Balance", inv.balance, Number(inv.balance) > 0 && inv.status !== "cancelled" ? "text-burgundy" : ""]].map(([label, value, tone]) => (
          <div key={label} className="rounded-xl border border-line bg-white p-4">
            <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
            <p className={`font-display text-2xl ${tone || "text-charcoal"}`}>{moneyExact(value)}</p>
          </div>
        ))}
      </div>

      <Card title="Lines">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-muted">
              <tr><th scope="col" className="py-2">Description</th><th scope="col" className="py-2 text-right">Qty</th><th scope="col" className="py-2 text-right">Unit price</th><th scope="col" className="py-2 text-right">Amount</th></tr>
            </thead>
            <tbody>
              {inv.items.length === 0 && <tr><td colSpan={4} className="py-3 text-muted">This invoice was created before line items existed: total only.</td></tr>}
              {inv.items.map((i) => (
                <tr key={i.id} className="border-t border-line">
                  <td className="py-2">{i.description}</td><td className="py-2 text-right">{Number(i.quantity)}</td>
                  <td className="py-2 text-right">{moneyExact(i.unit_price)}</td><td className="py-2 text-right font-semibold">{moneyExact(i.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">{inv.due_date ? `Due ${fmtDateYear(inv.due_date)}` : "No due date"}{inv.overdue && <span className="font-semibold text-burgundy"> · overdue</span>}</p>
      </Card>

      <Card title="Payments">
        {inv.payments.length === 0 && <Empty>No payments recorded yet.</Empty>}
        <ul className="divide-y divide-line">
          {inv.payments.map((p) => (
            <li key={p.id} className={`flex flex-wrap items-center justify-between gap-3 py-2 text-sm ${p.status === "void" ? "opacity-70" : ""}`}>
              <div className="min-w-0">
                <p className={`font-semibold ${p.status === "void" ? "text-muted line-through" : "text-charcoal"}`}>{moneyExact(p.amount)} <span className="font-normal text-muted">· {titleCase(p.method)} · {fmtDateYear(p.paid_on)}</span></p>
                <p className="text-xs text-muted">
                  {p.reference ? `Ref ${p.reference}` : "No reference"}
                  {p.slip_link && <> · <a href={p.slip_link} target="_blank" rel="noopener noreferrer" className="text-burgundy hover:underline">Slip</a></>}
                  {p.status === "void" && ` · Void: ${p.void_reason}`}
                  {p.status === "rejected" && ` · Rejected: ${p.void_reason}`}
                </p>
              </div>
              <div className="flex items-center gap-3">
                {p.status === "void" && <Badge tone="bad">Void</Badge>}
                {p.status === "rejected" && <Badge tone="bad">Rejected</Badge>}
                {awaiting(p) && <Badge tone="warn">Waiting for check</Badge>}
                {awaiting(p) && inv.can_change_payments && (
                  <>
                    <Btn small onClick={() => open({ kind: "approve", payment: p })}>Approve<span className="sr-only"> payment of {moneyExact(p.amount)}</span></Btn>
                    <Btn small variant="outline" onClick={() => open({ kind: "reject", payment: p })}>Reject<span className="sr-only"> payment of {moneyExact(p.amount)}</span></Btn>
                  </>
                )}
                {p.status === "recorded" && p.verified && inv.can_change_payments && (
                  <>
                    <button type="button" className={linkBtn} onClick={() => open({ kind: "editPayment", payment: p })}>Edit<span className="sr-only"> payment of {moneyExact(p.amount)}</span></button>
                    <button type="button" className={linkBtn} onClick={() => open({ kind: "voidPayment", payment: p })}>Void<span className="sr-only"> payment of {moneyExact(p.amount)}</span></button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {dialog?.kind === "edit" && <InvoiceModal projectId={inv.project_id} invoice={inv} onClose={close} onDone={() => done("Invoice saved.")} />}
      {dialog?.kind === "pay" && <PaymentModal invoice={inv} onClose={close} onDone={() => done("Payment recorded.")} />}
      {dialog?.kind === "editPayment" && <PaymentModal invoice={inv} payment={dialog.payment} onClose={close} onDone={() => done("Payment saved.")} />}
      {dialog?.kind === "cancel" && (
        <ConfirmModal title={`Cancel ${inv.number}?`} confirmLabel="Cancel invoice" busy={act.busy} error={act.error} confirmDisabled={reason.trim().length < 3 || recorded > 0} onClose={close}
          onConfirm={async () => { if (await act.run(() => apiPost(`/manager/invoices/${inv.id}/cancel/`, { reason }))) done("Invoice cancelled."); }}>
          {recorded > 0
            ? <p className="text-burgundy">{recorded} payment{recorded === 1 ? " is" : "s are"} recorded on this invoice. Void {recorded === 1 ? "it" : "them"} first.</p>
            : <p>The invoice is kept but no longer owed, and the client is told. A cancelled invoice does not block the project&apos;s Paid stage.</p>}
          <Field label="Reason (required)" htmlFor="inv-cancel-reason"><Textarea id="inv-cancel-reason" rule="text" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </ConfirmModal>
      )}
      {dialog?.kind === "approve" && (
        <ConfirmModal title={`Approve the ${moneyExact(dialog.payment.amount)} payment?`} confirmLabel="Approve" busy={act.busy} error={act.error} onClose={close}
          onConfirm={async () => { if (await act.run(() => apiPost(`/manager/payments/${dialog.payment.id}/approve/`, {}))) done("Payment approved. It now counts towards the invoice."); }}>
          <p>Only approve once you have seen {moneyExact(dialog.payment.amount)} arrive in the account{dialog.payment.reference ? ` (reference ${dialog.payment.reference})` : ""}.</p>
          {dialog.payment.slip_link && <p><a href={dialog.payment.slip_link} target="_blank" rel="noopener noreferrer" className="text-burgundy hover:underline">Open the slip</a></p>}
          {Number(dialog.payment.amount) >= Number(inv.balance) && (
            <p>The {inv.type} invoice becomes paid{inv.type === "deposit" ? ", so the project can move to Confirmed" : ""}, and the client is told.</p>
          )}
        </ConfirmModal>
      )}
      {dialog?.kind === "reject" && (
        <ConfirmModal title={`Reject the ${moneyExact(dialog.payment.amount)} payment?`} confirmLabel="Reject payment" busy={act.busy} error={act.error} confirmDisabled={reason.trim().length < 3} onClose={close}
          onConfirm={async () => { if (await act.run(() => apiPost(`/manager/payments/${dialog.payment.id}/reject/`, { reason }))) done("Payment rejected. The client has been told why."); }}>
          <p>It is kept on record but never counts, and the client can pay again.</p>
          <Field label="Reason for the client (required)" htmlFor="reject-reason" hint="For example: the transfer has not reached our account."><Textarea id="reject-reason" rule="text" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </ConfirmModal>
      )}
      {dialog?.kind === "voidPayment" && (
        <ConfirmModal title={`Void the ${moneyExact(dialog.payment.amount)} payment?`} confirmLabel="Void payment" busy={act.busy} error={act.error} confirmDisabled={reason.trim().length < 3} onClose={close}
          onConfirm={async () => { if (await act.run(() => apiPost(`/manager/payments/${dialog.payment.id}/void/`, { reason }))) done("Payment voided."); }}>
          <p>The payment stays on record, marked void, and the balance goes back up by {moneyExact(dialog.payment.amount)}.{inv.status === "paid" && " The invoice will no longer be paid, which can block the project's next stage."}</p>
          <Field label="Reason (required)" htmlFor="void-reason" hint="For example: cheque bounced, entered twice."><Textarea id="void-reason" rule="text" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </ConfirmModal>
      )}
    </div>
  );
}
