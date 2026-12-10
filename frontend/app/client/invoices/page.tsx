"use client";

import { useState } from "react";
import { Button, Card, DemoBanner, Modal, Notice, PageHeader, StatCard, StatusBadge, fmtDate, lkr } from "@/components/portal/ui";
import { invoices as initial, type Invoice } from "@/lib/mock/client";

const METHODS = [
  { value: "card", title: "Card payment", text: "Visa or Mastercard via our secure payment page." },
  { value: "bank", title: "Bank transfer", text: "Transfer to our account and upload the slip." },
] as const;

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState(initial);
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [method, setMethod] = useState<(typeof METHODS)[number]["value"]>("card");
  const [slip, setSlip] = useState("");
  const [processing, setProcessing] = useState(false);
  const [notice, setNotice] = useState("");

  const due = invoices.filter((i) => i.status !== "paid").reduce((s, i) => s + i.amount - i.paid, 0);
  const paid = invoices.reduce((s, i) => s + i.paid, 0);

  function confirm() {
    const inv = paying!;
    setProcessing(true);
    // Stand-in for the payment gateway call.
    setTimeout(() => {
      setInvoices((all) => all.map((i) => (i.id === inv.id ? { ...i, paid: i.amount, status: "paid" } : i)));
      setNotice(
        method === "card"
          ? `Payment of ${lkr(inv.amount - inv.paid)} for ${inv.number} received. A receipt has been emailed to you.`
          : `Thanks! Your bank slip for ${inv.number} was sent. We will confirm the payment within one working day.`,
      );
      setProcessing(false);
      setPaying(null);
      setSlip("");
    }, 900);
  }

  return (
    <>
      <PageHeader title="Invoices" subtitle="See what you owe and pay online." />
      <DemoBanner />
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Amount due" value={lkr(due)} />
        <StatCard label="Paid so far" value={lkr(paid)} />
        <StatCard label="Invoices" value={invoices.length} />
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="bg-ivory text-left text-muted">
            <tr>
              <th className="px-5 py-3 font-medium">Invoice</th>
              <th className="px-5 py-3 font-medium">Project</th>
              <th className="px-5 py-3 font-medium">Due date</th>
              <th className="px-5 py-3 text-right font-medium">Amount</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {invoices.map((i) => (
              <tr key={i.id}>
                <td className="px-5 py-3 font-medium text-charcoal">{i.number}</td>
                <td className="px-5 py-3 text-muted">{i.project}</td>
                <td className="px-5 py-3">{fmtDate(i.due)}</td>
                <td className="px-5 py-3 text-right">{lkr(i.amount)}</td>
                <td className="px-5 py-3"><StatusBadge status={i.status} /></td>
                <td className="px-5 py-3 text-right">
                  {i.status === "paid" ? (
                    <button className="text-burgundy hover:underline" onClick={() => setNotice(`Receipt for ${i.number} will download once billing is connected.`)}>
                      Receipt
                    </button>
                  ) : (
                    <Button onClick={() => setPaying(i)}>Pay now</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Modal open={!!paying} onClose={() => !processing && setPaying(null)} title={`Pay ${paying?.number ?? ""}`}>
        {paying && (
          <div className="space-y-4">
            <p className="flex justify-between rounded-lg bg-ivory px-4 py-3">
              <span className="text-muted">Amount to pay</span>
              <span className="font-display text-xl font-bold text-burgundy">{lkr(paying.amount - paying.paid)}</span>
            </p>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium text-charcoal">Payment method</legend>
              {METHODS.map((m) => (
                <label key={m.value} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${method === m.value ? "border-burgundy bg-ivory" : "border-line"}`}>
                  <input type="radio" name="method" checked={method === m.value} onChange={() => setMethod(m.value)} className="mt-1 accent-burgundy" />
                  <span>
                    <span className="block text-sm font-semibold">{m.title}</span>
                    <span className="block text-xs text-muted">{m.text}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {method === "bank" && (
              <div className="space-y-2 text-sm">
                <p className="rounded-lg border border-line p-3 text-muted">
                  Bank: Sample Bank PLC · Account: 000-000-0000 · Reference: <b className="text-charcoal">{paying.number}</b>
                </p>
                <label className="block">
                  <span className="mb-1 block font-medium">Upload bank slip</span>
                  <input type="file" accept="image/*,.pdf" onChange={(e) => setSlip(e.target.files?.[0]?.name ?? "")} className="text-sm" />
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={processing} onClick={() => setPaying(null)}>Cancel</Button>
              <Button disabled={processing || (method === "bank" && !slip)} onClick={confirm}>
                {processing ? "Processing…" : method === "card" ? "Continue to payment" : "Send slip"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
