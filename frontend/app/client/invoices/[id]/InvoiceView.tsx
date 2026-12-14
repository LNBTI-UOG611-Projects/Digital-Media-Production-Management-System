"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Notice, StatusBadge, fmtDate, label } from "@/components/portal/ui";
import { Loaded, useApi } from "@/components/portal/useApi";
import { getInvoice, getPaymentOptions, money, type InvoiceDetail, type InvoicePayment } from "@/lib/client";
import { todayISO } from "@/lib/dates";
import PayDialog from "../PayDialog";

const METHOD: Record<string, string> = { online: "Card (online)", bank_transfer: "Bank transfer", cash: "Cash", card: "Card", cheque: "Cheque" };
const STATE: Record<InvoicePayment["state"], { tone: "good" | "warn" | "bad"; text: string }> = {
  confirmed: { tone: "good", text: "Confirmed" },
  awaiting_confirmation: { tone: "warn", text: "Awaiting confirmation" },
  rejected: { tone: "bad", text: "Not accepted" },
};

/** One invoice laid out as a document: view it, pay it, or print it (or save it as a PDF from the print dialog). */
export default function InvoiceView({ id }: { id: number }) {
  const state = useApi(async () => {
    const [invoice, options] = await Promise.all([getInvoice(id), getPaymentOptions()]);
    return { invoice, options };
  }, [id]);
  const [paying, setPaying] = useState(false);
  const [notice, setNotice] = useState("");

  function print() {
    // The browser suggests the page title as the PDF file name.
    const title = document.title;
    document.title = `Lova-Studio-Invoice-${id}`;
    window.print();
    document.title = title;
  }

  return (
    <>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link href="/client/invoices" className="text-sm font-semibold text-burgundy hover:underline">← All invoices</Link>
        {state.data && (
          <div className="flex gap-2">
            {state.data.invoice.can_pay && <Button onClick={() => setPaying(true)}>Pay now</Button>}
            <Button variant="secondary" onClick={print}>Print / Save as PDF</Button>
          </div>
        )}
      </div>
      {notice && <div className="no-print"><Notice onDismiss={() => setNotice("")}>{notice}</Notice></div>}

      <Loaded state={state}>
        {({ invoice, options }) => (
          <>
            <InvoiceDocument invoice={invoice} bank={invoice.status !== "paid" && invoice.status !== "cancelled" ? options.bank : null} />
            <PayDialog
              invoice={paying ? invoice : null}
              options={options}
              onClose={() => setPaying(false)}
              onDone={(updated, message) => {
                state.setData((d) => d && { ...d, invoice: updated });
                setPaying(false);
                setNotice(message);
              }}
            />
          </>
        )}
      </Loaded>
    </>
  );
}

function InvoiceDocument({ invoice: inv, bank }: { invoice: InvoiceDetail; bank: { account_name: string; bank: string; branch: string; account_number: string } | null }) {
  const today = todayISO();
  const overdue = inv.status !== "paid" && inv.status !== "cancelled" && !!inv.due_date && inv.due_date < today && Number(inv.balance) > 0;
  const lines = inv.items.length
    ? inv.items
    : [{ id: 0, description: `${label(inv.type)} payment for ${inv.project_title}`, quantity: "1.00", unit_price: inv.amount, amount: inv.amount }];
  const qty = (q: string) => (Number(q) % 1 === 0 ? String(Number(q)) : Number(q).toFixed(2));

  return (
    <article className="print-plain relative overflow-hidden rounded-2xl border border-line bg-white p-6 text-sm text-charcoal shadow-sm sm:p-10">
      {inv.status === "cancelled" && (
        <p className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-center font-semibold uppercase tracking-widest text-red-800">
          Cancelled: nothing is due on this invoice
        </p>
      )}

      <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-burgundy pb-6">
        <div>
          <p className="font-display text-3xl font-bold text-burgundy">Lova Studio</p>
          <p className="mt-1 text-muted">Digital media production</p>
        </div>
        <div className="text-right">
          <h1 className="font-display text-2xl font-bold uppercase tracking-widest text-charcoal">Invoice</h1>
          <p className="mt-1 text-lg font-semibold">#{inv.id}</p>
          <div className="mt-2 flex justify-end">
            <StatusBadge status={overdue ? "overdue" : inv.status} />
          </div>
        </div>
      </header>

      <section className="grid gap-6 py-6 sm:grid-cols-2">
        <div>
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Billed to</h2>
          <p className="font-semibold">{inv.bill_to.name}</p>
          {inv.bill_to.address && <p className="whitespace-pre-line text-muted">{inv.bill_to.address}</p>}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 sm:justify-self-end">
          <dt className="text-muted">Issued</dt>
          <dd className="text-right">{fmtDate(inv.created_at)}</dd>
          <dt className="text-muted">Due</dt>
          <dd className={`text-right ${overdue ? "font-semibold text-red-700" : ""}`}>{inv.due_date ? fmtDate(inv.due_date) : "On receipt"}</dd>
          <dt className="text-muted">Project</dt>
          <dd className="text-right">{inv.project_title}</dd>
          <dt className="text-muted">Type</dt>
          <dd className="text-right">{label(inv.type)}</dd>
        </dl>
      </section>

      <table className="w-full">
        <thead>
          <tr className="border-y border-line bg-ivory text-left text-xs uppercase tracking-wide text-muted">
            <th className="px-3 py-2 font-semibold">Description</th>
            <th className="px-3 py-2 text-right font-semibold">Qty</th>
            <th className="px-3 py-2 text-right font-semibold">Unit price</th>
            <th className="px-3 py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {lines.map((l) => (
            <tr key={l.id}>
              <td className="px-3 py-2.5">{l.description}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{qty(l.quantity)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(l.unit_price)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 flex justify-end">
        <dl className="grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1.5">
          <dt className="text-muted">Total</dt>
          <dd className="text-right font-semibold tabular-nums">{money(inv.amount)}</dd>
          <dt className="text-muted">Paid</dt>
          <dd className="text-right tabular-nums">− {money(inv.paid)}</dd>
          <dt className="border-t-2 border-burgundy pt-2 font-semibold">Balance due</dt>
          <dd className="border-t-2 border-burgundy pt-2 text-right font-display text-xl font-bold text-burgundy tabular-nums">{money(inv.balance)}</dd>
          {Number(inv.pending) > 0 && (
            <dd className="col-span-2 text-right text-xs text-muted">{money(inv.pending)} sent by bank transfer, awaiting confirmation</dd>
          )}
        </dl>
      </div>

      {inv.payments.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Payments</h2>
          <table className="w-full">
            <thead>
              <tr className="border-y border-line text-left text-xs text-muted">
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Method</th>
                <th className="px-3 py-2 font-medium">Reference</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="no-print px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {inv.payments.map((p) => (
                // Only confirmed payments go on the printed invoice.
                <tr key={p.id} className={p.state === "confirmed" ? "" : "no-print"}>
                  <td className="px-3 py-2">{fmtDate(p.paid_on ?? p.created_at)}</td>
                  <td className="px-3 py-2">{METHOD[p.method] ?? label(p.method)}</td>
                  <td className="px-3 py-2 text-muted">
                    {p.reference || "–"}
                    {p.slip_link && (
                      <a href={p.slip_link} target="_blank" rel="noopener noreferrer" className="no-print ml-2 text-burgundy hover:underline">Slip</a>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {money(p.amount)}
                    {p.refunded && <span className="block text-xs text-muted">{money(p.refunded)} refunded</span>}
                  </td>
                  <td className="no-print px-3 py-2">
                    <Badge tone={STATE[p.state].tone}>{STATE[p.state].text}</Badge>
                    {p.note && <span className="mt-1 block text-xs text-muted">{p.note}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <footer className="mt-10 border-t border-line pt-5 text-xs text-muted">
        {bank && (
          <p className="mb-2">
            <span className="font-semibold text-charcoal">Pay by bank transfer:</span> {bank.account_name}, {bank.bank} ({bank.branch}), account{" "}
            <span className="tabular-nums">{bank.account_number}</span>. Please use <span className="font-semibold text-charcoal">INV-{inv.id}</span> as the reference.
          </p>
        )}
        <p>Thank you for working with Lova Studio. Questions about this invoice? Message us from Help &amp; chat in your client portal.</p>
      </footer>
    </article>
  );
}
