"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, EmptyState, Field, Modal, Notice, PageHeader, StatusBadge, fmtDate, inputClass } from "@/components/portal/ui";
import { ErrorText, Loaded, useApi } from "@/components/portal/useApi";
import { getQuotations, money, respondToQuotation, type Quotation } from "@/lib/client";
import { todayISO } from "@/lib/dates";

const REJECT_REASONS = ["Price is too high", "Timeline does not work", "Scope is not what I need", "Chose another provider", "Other"];

export default function QuotationsPage() {
  const state = useApi(getQuotations);
  const [openId, setOpenId] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<Quotation | null>(null);
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function respond(q: Quotation, response: "accepted" | "rejected", why = "") {
    setBusy(true);
    setError("");
    try {
      const updated = await respondToQuotation(q.id, response, why);
      state.setData((all) => all && all.map((x) => (x.id === q.id ? updated : x)));
      setNotice(
        response === "accepted"
          ? "Quotation accepted. Our team has been told and will contact you to schedule the work."
          : "Quotation declined. Thanks for letting us know.",
      );
      setRejecting(null);
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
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
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}
      {error && !rejecting && <div className="mb-5"><ErrorText>{error}</ErrorText></div>}

      <Loaded state={state}>
        {(quotes) => {
          if (quotes.length === 0) return <EmptyState>No quotations yet. Send us a request and we will prepare one for you.</EmptyState>;
          const today = todayISO();
          const expanded = openId ?? quotes.find((q) => q.status === "sent")?.id ?? null;
          return (
            <ul className="space-y-4">
              {quotes.map((q) => {
                const open = expanded === q.id;
                const expired = q.status === "sent" && !!q.expiry && q.expiry < today;
                return (
                  <li key={q.id}>
                    <Card className="p-0">
                      <button onClick={() => setOpenId(open ? -1 : q.id)} aria-expanded={open} className="flex w-full flex-wrap items-center justify-between gap-3 p-5 text-left">
                        <span>
                          <span className="block font-semibold text-charcoal">{q.service_type} quotation</span>
                          <span className="text-sm text-muted">
                            #{q.id} · version {q.version}
                            {q.expiry && ` · valid until ${fmtDate(q.expiry)}`}
                          </span>
                        </span>
                        <span className="flex items-center gap-3">
                          <span className="font-display text-xl font-bold text-burgundy">{money(q.total)}</span>
                          <StatusBadge status={expired ? "expired" : q.status} />
                          <span aria-hidden="true" className={`text-muted transition ${open ? "rotate-180" : ""}`}>▾</span>
                        </span>
                      </button>

                      {open && (
                        <div className="border-t border-line p-5">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="text-left text-muted">
                                <th className="pb-2 font-medium">Item</th>
                                <th className="pb-2 text-right font-medium">Amount</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {q.items.map((i) => (
                                <tr key={i.id}>
                                  <td className="py-2">
                                    {i.name} {i.kind === "addon" && <span className="text-xs text-muted">(add-on)</span>}
                                  </td>
                                  <td className="py-2 text-right">{money(i.amount)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="font-semibold">
                                <td className="pt-3 text-right">Total</td>
                                <td className="pt-3 text-right text-burgundy">{money(q.total)}</td>
                              </tr>
                            </tfoot>
                          </table>
                          {expired && <p className="mt-4 text-sm text-muted">This quotation has expired. Send us a new request for an updated price.</p>}
                          {q.status === "sent" && !expired && (
                            <div className="mt-5 flex flex-wrap justify-end gap-2">
                              <Button variant="danger" disabled={busy} onClick={() => setRejecting(q)}>Decline</Button>
                              <Button disabled={busy} onClick={() => respond(q, "accepted")}>{busy ? "Saving…" : "Accept quotation"}</Button>
                            </div>
                          )}
                        </div>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          );
        }}
      </Loaded>

      <Modal open={!!rejecting} onClose={() => !busy && setRejecting(null)} title="Decline quotation">
        <div className="space-y-4">
          {error && <ErrorText>{error}</ErrorText>}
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
            <Button variant="ghost" disabled={busy} onClick={() => setRejecting(null)}>Cancel</Button>
            <Button variant="danger" disabled={busy} onClick={() => respond(rejecting!, "rejected", note.trim() ? `${reason}: ${note.trim()}` : reason)}>
              Decline quotation
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
