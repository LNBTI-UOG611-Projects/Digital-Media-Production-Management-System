"use client";

import { Card, EmptyState, PageHeader, StatCard, StatusBadge, fmtDate, label } from "@/components/portal/ui";
import { Loaded, useApi } from "@/components/portal/useApi";
import { getInvoices, money } from "@/lib/client";
import { todayISO } from "@/lib/dates";

export default function InvoicesPage() {
  const state = useApi(getInvoices);
  return (
    <>
      <PageHeader title="Invoices" subtitle="What you have been billed, what you have paid and what is still due." />
      <Loaded state={state}>
        {(invoices) => {
          if (invoices.length === 0) return <EmptyState>No invoices yet.</EmptyState>;
          const today = todayISO();
          const due = invoices.reduce((s, i) => s + Number(i.balance), 0);
          const paid = invoices.reduce((s, i) => s + Number(i.paid), 0);
          return (
            <>
              <div className="mb-6 grid gap-4 sm:grid-cols-3">
                <StatCard label="Amount due" value={money(due)} />
                <StatCard label="Paid so far" value={money(paid)} hint="Confirmed payments" />
                <StatCard label="Invoices" value={invoices.length} />
              </div>

              <p className="mb-4 rounded-lg bg-peach/30 px-3 py-2 text-sm text-wine">
                Online payment is coming soon. For now, please pay by bank transfer using the invoice number as the reference, and we will confirm it here.
              </p>

              <Card className="overflow-x-auto p-0">
                <table className="w-full min-w-[44rem] text-sm">
                  <thead className="bg-ivory text-left text-muted">
                    <tr>
                      <th className="px-5 py-3 font-medium">Invoice</th>
                      <th className="px-5 py-3 font-medium">Project</th>
                      <th className="px-5 py-3 font-medium">Due date</th>
                      <th className="px-5 py-3 text-right font-medium">Amount</th>
                      <th className="px-5 py-3 text-right font-medium">Still due</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {invoices.map((i) => {
                      const overdue = i.status !== "paid" && !!i.due_date && i.due_date < today && Number(i.balance) > 0;
                      return (
                        <tr key={i.id}>
                          <td className="px-5 py-3 font-medium text-charcoal">
                            #{i.id} <span className="font-normal text-muted">· {label(i.type)}</span>
                          </td>
                          <td className="px-5 py-3 text-muted">{i.project_title}</td>
                          <td className={`px-5 py-3 ${overdue ? "font-semibold text-red-700" : ""}`}>{i.due_date ? fmtDate(i.due_date) : "–"}</td>
                          <td className="px-5 py-3 text-right">{money(i.amount)}</td>
                          <td className="px-5 py-3 text-right">{money(i.balance)}</td>
                          <td className="px-5 py-3">
                            <StatusBadge status={overdue ? "overdue" : i.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
