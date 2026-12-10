"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, DemoBanner, Field, Modal, Notice, PageHeader, StatusBadge, fmtDate, inputClass, lkr } from "@/components/portal/ui";
import { quotations as initial, type Quotation } from "@/lib/mock/client";

const REJECT_REASONS = ["Price is too high", "Timeline does not work", "Scope is not what I need", "Chose another provider", "Other"];

const total = (q: Quotation) => q.lines.reduce((s, l) => s + l.qty * l.unit_price, 0) - q.discount;

export default function QuotationsPage() {
  const [quotes, setQuotes] = useState(initial);
  const [openId, setOpenId] = useState<number | null>(initial.find((q) => q.status === "sent")?.id ?? null);
  const [rejecting, setRejecting] = useState<Quotation | null>(null);
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState("");

  function setStatus(id: number, status: Quotation["status"], message: string) {
    setQuotes((all) => all.map((q) => (q.id === id ? { ...q, status } : q)));
    setNotice(message);
  }

  return (
    <>
      <PageHeader
        title="Quotations"
        subtitle="Review the price for your project and accept it to get started."
        action={
          <Link href="/client/requests/new" className="rounded-lg bg-burgundy px-4 py-2 text-sm font-semibold text-white hover:bg-wine">
            Request a quotation
          </Link>
        }
      />
      <DemoBanner />
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}

      <ul className="space-y-4">
        {quotes.map((q) => {
          const open = openId === q.id;
          return (
            <li key={q.id}>
              <Card className="p-0">
                <button
                  onClick={() => setOpenId(open ? null : q.id)}
                  aria-expanded={open}
                  className="flex w-full flex-wrap items-center justify-between gap-3 p-5 text-left"
                >
                  <span>
                    <span className="block font-semibold text-charcoal">{q.title}</span>
                    <span className="text-sm text-muted">
                      {q.number} · version {q.version} · valid until {fmtDate(q.expiry)}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-display text-xl font-bold text-burgundy">{lkr(total(q))}</span>
                    <StatusBadge status={q.status} />
                    <span aria-hidden="true" className={`text-muted transition ${open ? "rotate-180" : ""}`}>▾</span>
                  </span>
                </button>

                {open && (
                  <div className="border-t border-line p-5">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-muted">
                            <th className="pb-2 font-medium">Item</th>
                            <th className="pb-2 text-right font-medium">Qty</th>
                            <th className="pb-2 text-right font-medium">Unit price</th>
                            <th className="pb-2 text-right font-medium">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {q.lines.map((l) => (
                            <tr key={l.description}>
                              <td className="py-2">{l.description}</td>
                              <td className="py-2 text-right">{l.qty}</td>
                              <td className="py-2 text-right">{lkr(l.unit_price)}</td>
                              <td className="py-2 text-right">{lkr(l.qty * l.unit_price)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          {q.discount > 0 && (
                            <tr>
                              <td colSpan={3} className="pt-3 text-right text-muted">Discount</td>
                              <td className="pt-3 text-right text-emerald-700">−{lkr(q.discount)}</td>
                            </tr>
                          )}
                          <tr className="font-semibold">
                            <td colSpan={3} className="pt-2 text-right">Total</td>
                            <td className="pt-2 text-right text-burgundy">{lkr(total(q))}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    {q.notes && <p className="mt-4 rounded-lg bg-ivory px-3 py-2 text-sm text-charcoal">{q.notes}</p>}
                    {q.status === "sent" && (
                      <div className="mt-5 flex flex-wrap justify-end gap-2">
                        <Button variant="danger" onClick={() => setRejecting(q)}>Decline</Button>
                        <Button onClick={() => setStatus(q.id, "accepted", `You accepted ${q.number}. Your project manager will contact you to schedule the work.`)}>
                          Accept quotation
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            </li>
          );
        })}
      </ul>

      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title={`Decline ${rejecting?.number ?? ""}`}>
        <div className="space-y-4">
          <Field label="Reason" htmlFor="reason">
            <select id="reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}>
              {REJECT_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </Field>
          <Field label="Anything we could change? (optional)" htmlFor="note" hint="We can often send a revised quotation.">
            <textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRejecting(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setStatus(rejecting!.id, "rejected", `You declined ${rejecting!.number}. Thanks for letting us know.`);
                setRejecting(null);
                setNote("");
              }}
            >
              Decline quotation
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
