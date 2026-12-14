"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Form";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { fmtDateYear, moneyExact, titleCase } from "@/lib/format";
import type { InvoiceRow } from "@/lib/managerTypes";
import { useApi } from "@/lib/useApiClient";

type Data = { results: InvoiceRow[]; summary: { outstanding: string; open: number; overdue: number } };
const TABS = [{ value: "open", label: "Open" }, { value: "paid", label: "Paid" }, { value: "cancelled", label: "Cancelled" }, { value: "", label: "All" }];

export default function BillingPage() {
  const [status, setStatus] = useState("open");
  const [q, setQ] = useState("");
  const { data, error, loading, reload } = useApi<Data>(`/manager/invoices/?${new URLSearchParams({ ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}) })}`);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHead title="Billing" subtitle="Invoices and payments. Create invoices from a project's page." />
      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-white p-4"><p className="text-xs uppercase tracking-wider text-muted">Owed on open invoices</p><p className="font-display text-2xl text-charcoal">{moneyExact(data.summary.outstanding)}</p></div>
          <div className="rounded-xl border border-line bg-white p-4"><p className="text-xs uppercase tracking-wider text-muted">Open invoices</p><p className="font-display text-2xl text-charcoal">{data.summary.open}</p></div>
          <div className="rounded-xl border border-line bg-white p-4"><p className="text-xs uppercase tracking-wider text-muted">Overdue</p><p className={`font-display text-2xl ${data.summary.overdue ? "text-burgundy" : "text-charcoal"}`}>{data.summary.overdue}</p></div>
        </div>
      )}
      <Tabs label="Invoice status" value={status} onChange={setStatus} tabs={TABS} />
      <div className="w-full sm:w-80">
        <label htmlFor="inv-q" className="sr-only">Search invoices</label>
        <Input id="inv-q" placeholder="Search by project or client" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (data.results.length === 0 ? <Empty>No invoices here.</Empty> : (
        <div className={`overflow-x-auto rounded-xl border border-line bg-white ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wider text-muted">
              <tr>
                <th scope="col" className="px-4 py-3">Invoice</th><th scope="col" className="px-4 py-3">Project</th><th scope="col" className="px-4 py-3 text-right">Amount</th>
                <th scope="col" className="px-4 py-3 text-right">Paid</th><th scope="col" className="px-4 py-3 text-right">Balance</th><th scope="col" className="px-4 py-3">Due</th><th scope="col" className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((i) => (
                <tr key={i.id} className="border-t border-line hover:bg-ivory">
                  <td className="px-4 py-3"><Link href={`/manager/billing/${i.id}`} className="font-semibold text-burgundy hover:underline">{i.number}</Link><span className="block text-xs text-muted">{titleCase(i.type)}</span></td>
                  <td className="px-4 py-3"><Link href={`/manager/projects/${i.project_id}`} className="hover:underline">{i.project}</Link><span className="block text-xs text-muted">{i.client}</span></td>
                  <td className="px-4 py-3 text-right">{moneyExact(i.amount)}</td>
                  <td className="px-4 py-3 text-right text-muted">{moneyExact(i.paid)}</td>
                  <td className="px-4 py-3 text-right font-semibold">{moneyExact(i.balance)}</td>
                  <td className={`px-4 py-3 ${i.overdue ? "font-semibold text-burgundy" : "text-muted"}`}>{i.due_date ? fmtDateYear(i.due_date) : "No due date"}{i.overdue && " (overdue)"}</td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(i.status)}>{titleCase(i.status)}</Badge>
                    {Number(i.awaiting) > 0 && <span className="ml-2"><Badge tone="warn">{moneyExact(i.awaiting)} to check</Badge></span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
