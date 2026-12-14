"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, EmptyState, Notice, PageHeader, StatCard, StatusBadge, fmtDate, label } from "@/components/portal/ui";
import { Loaded, useApi } from "@/components/portal/useApi";
import { getInvoices, getPaymentOptions, money, type Invoice } from "@/lib/client";
import { todayISO } from "@/lib/dates";
import PayDialog from "./PayDialog";

export default function InvoicesPage() {
  const state = useApi(async () => {
    const [invoices, options] = await Promise.all([getInvoices(), getPaymentOptions()]);
    return { invoices, options };
  });
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [notice, setNotice] = useState("");

  return (
    <>
      <PageHeader title="Invoices" subtitle="What you have been billed, what you have paid and what is still due. Open an invoice to print it." />
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}
      <Loaded state={state}>
        {({ invoices, options }) => {
          if (invoices.length === 0) return <EmptyState>No invoices yet.</EmptyState>;
          const today = todayISO();
          const live = invoices.filter((i) => i.status !== "cancelled");
          const due = live.reduce((s, i) => s + Number(i.balance), 0);
          const paid = live.reduce((s, i) => s + Number(i.paid), 0);
          const pending = live.reduce((s, i) => s + Number(i.pending), 0);
          return (
            <>
              <div className="mb-6 grid gap-4 sm:grid-cols-3">
                <StatCard label="Amount due" value={money(due)} />
                <StatCard label="Paid so far" value={money(paid)} hint="Confirmed payments" />
                <StatCard label="Awaiting confirmation" value={money(pending)} hint="Bank slips we are checking" />
              </div>

              <Card className="overflow-x-auto p-0">
                <table className="w-full min-w-[48rem] text-sm">
                  <thead className="bg-ivory text-left text-muted">
                    <tr>
                      <th className="px-5 py-3 font-medium">Invoice</th>
                      <th className="px-5 py-3 font-medium">Project</th>
                      <th className="px-5 py-3 font-medium">Due date</th>
                      <th className="px-5 py-3 text-right font-medium">Amount</th>
                      <th className="px-5 py-3 text-right font-medium">Still due</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {invoices.map((i) => {
                      const overdue = i.status !== "paid" && i.status !== "cancelled" && !!i.due_date && i.due_date < today && Number(i.balance) > 0;
                      return (
                        <tr key={i.id}>
                          <td className="px-5 py-3 font-medium text-charcoal">
                            <Link href={`/client/invoices/${i.id}`} className="hover:text-burgundy hover:underline">#{i.id}</Link>{" "}
                            <span className="font-normal text-muted">· {label(i.type)}</span>
                          </td>
                          <td className="px-5 py-3 text-muted">{i.project_title}</td>
                          <td className={`px-5 py-3 ${overdue ? "font-semibold text-red-700" : ""}`}>{i.due_date ? fmtDate(i.due_date) : "–"}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{money(i.amount)}</td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            {money(i.balance)}
                            {Number(i.pending) > 0 && <span className="block text-xs text-muted">{money(i.pending)} being checked</span>}
                          </td>
                          <td className="px-5 py-3">
                            <StatusBadge status={overdue ? "overdue" : i.status} />
                          </td>
                          <td className="px-5 py-3">
                            <div className="flex justify-end gap-2">
                              {i.can_pay && <Button onClick={() => setPaying(i)}>Pay</Button>}
                              <Link href={`/client/invoices/${i.id}`} className="inline-flex items-center rounded-lg px-3 py-2 text-sm font-semibold text-burgundy hover:bg-ivory">
                                View & print
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>

              <PayDialog
                invoice={paying}
                options={options}
                onClose={() => setPaying(null)}
                onDone={(updated, message) => {
                  // The detail carries every list field, so it can replace the row as it is.
                  state.setData((d) => d && { ...d, invoices: d.invoices.map((x) => (x.id === updated.id ? updated : x)) });
                  setPaying(null);
                  setNotice(message);
                }}
              />
            </>
          );
        }}
      </Loaded>
    </>
  );
}
