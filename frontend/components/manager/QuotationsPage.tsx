"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import QuoteForm from "@/components/manager/QuoteForm";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Input } from "@/components/ui/Form";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { fmtDateYear, moneyExact, titleCase } from "@/lib/format";
import type { QuotationRow } from "@/lib/managerTypes";
import { useApi } from "@/lib/useApiClient";

const TABS = ["", "draft", "sent", "accepted", "rejected"] as const;

export default function QuotationsPage() {
  const router = useRouter();
  const clientId = useSearchParams().get("client") ?? "";
  const [status, setStatus] = useState<(typeof TABS)[number]>("");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const params = new URLSearchParams({ ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(clientId ? { client: clientId } : {}) });
  const { data, error, loading, reload } = useApi<{ results: QuotationRow[] }>(`/manager/quotations/?${params}`);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHead title="Quotations" subtitle="Draft, send and record the client's answer. Accepted quotations can become projects."
        actions={<Btn onClick={() => setCreating(true)}>New quotation</Btn>} />
      {clientId && (
        <p className="text-sm text-muted">Showing one client&apos;s quotations. <Link href="/manager/quotations" className="text-burgundy hover:underline">Show all</Link></p>
      )}
      <Tabs label="Quotation status" value={status} onChange={setStatus} tabs={TABS.map((t) => ({ value: t, label: t ? titleCase(t) : "All" }))} />
      <div className="w-full sm:w-80">
        <label htmlFor="quote-q" className="sr-only">Search quotations</label>
        <Input id="quote-q" placeholder="Search by client or service" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (data.results.length === 0 ? <Empty>No quotations here.</Empty> : (
        <div className={`overflow-x-auto rounded-xl border border-line bg-white ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wider text-muted">
              <tr><th scope="col" className="px-4 py-3">Quotation</th><th scope="col" className="px-4 py-3">Client</th><th scope="col" className="px-4 py-3 text-right">Total</th><th scope="col" className="px-4 py-3">Valid until</th><th scope="col" className="px-4 py-3">Status</th></tr>
            </thead>
            <tbody>
              {data.results.map((x) => (
                <tr key={x.id} className="border-t border-line hover:bg-ivory">
                  <td className="px-4 py-3"><Link href={`/manager/quotations/${x.id}`} className="font-semibold text-burgundy hover:underline">{x.service}</Link><span className="block text-xs text-muted">Q-{String(x.id).padStart(5, "0")}</span></td>
                  <td className="px-4 py-3">{x.client}</td>
                  <td className="px-4 py-3 text-right font-semibold">{moneyExact(x.total)}</td>
                  <td className={`px-4 py-3 ${x.expired && x.status === "sent" ? "font-semibold text-burgundy" : "text-muted"}`}>{fmtDateYear(x.expiry)}{x.expired && x.status === "sent" ? " (expired)" : ""}</td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(x.status)}>{titleCase(x.status)}</Badge>
                    {x.project_id && <Link href={`/manager/projects/${x.project_id}`} className="ml-2 text-xs text-burgundy hover:underline">Project →</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {creating && <QuoteForm clientId={clientId || undefined} onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); router.push(`/manager/quotations/${id}`); }} />}
    </div>
  );
}
