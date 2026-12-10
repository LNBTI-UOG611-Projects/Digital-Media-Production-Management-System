"use client";

import Link from "next/link";
import { useState } from "react";
import { FilePlus2, Search } from "lucide-react";
import { inputClass } from "@/components/owner/catalogue/ui";
import { formatDay } from "@/components/owner/enquiries/format";
import { formatLkr } from "@/components/owner/format";
import KpiCard from "@/components/owner/KpiCard";
import QuotePill from "@/components/owner/quotations/QuotePill";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { Quotation, QuotationStatus } from "@/lib/types/quotation";
import { useApi } from "@/lib/useApi";

type Filter = "current" | QuotationStatus | "expired" | "all";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "current", label: "Current versions" },
  { id: "draft", label: "Drafts" },
  { id: "pending_approval", label: "Awaiting approval" },
  { id: "sent", label: "Sent, waiting for reply" },
  { id: "expired", label: "Sent, expired" },
  { id: "accepted", label: "Accepted" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "Every version" },
];

function inFilter(q: Quotation, f: Filter) {
  if (f === "all") return true;
  if (f === "current") return q.status !== "superseded";
  if (f === "expired") return q.is_expired;
  if (f === "sent") return q.status === "sent" && !q.is_expired;
  return q.status === f;
}

const sum = (list: Quotation[]) => list.reduce((s, q) => s + Number(q.total), 0);

export default function QuotationsPage() {
  const { state, retry } = useApi<Quotation[]>("/quotations/");
  const [filter, setFilter] = useState<Filter>("current");
  const [search, setSearch] = useState("");

  if (state.status === "loading") return <PageLoading label="Loading quotations" />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;
  const all = state.data;

  const term = search.trim().toLowerCase().replace(/^#/, "");
  const visible = all
    .filter((q) => inFilter(q, filter))
    .filter((q) => !term || String(q.enquiry.id) === term || q.enquiry.client_name.toLowerCase().includes(term));

  const drafts = all.filter((q) => q.status === "draft" || q.status === "pending_approval");
  const waiting = all.filter((q) => q.status === "sent" && !q.is_expired);
  const accepted = all.filter((q) => q.status === "accepted");
  const decided = accepted.length + all.filter((q) => q.status === "rejected").length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-burgundy">Quotations</h1>
          <p className="text-muted">Build, send and track quotations. Every change after sending becomes a new version.</p>
        </div>
        <Link
          href="/owner/quotations/new"
          className="inline-flex items-center gap-2 rounded-md bg-burgundy px-4 py-2.5 font-semibold text-white hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2"
        >
          <FilePlus2 size={18} aria-hidden="true" /> New quotation
        </Link>
      </div>

      <section aria-label="Quotation summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Drafts"
          value={`${drafts.length}`}
          note={drafts.some((q) => q.status === "pending_approval") ? "Some are waiting for your approval" : "Not sent yet"}
        />
        <KpiCard label="Waiting for the client" value={formatLkr(sum(waiting))} note={`${waiting.length} quotation${waiting.length === 1 ? "" : "s"} sent`} />
        <KpiCard label="Accepted" value={formatLkr(sum(accepted))} note={`${accepted.length} quotation${accepted.length === 1 ? "" : "s"} won`} />
        <KpiCard
          label="Win rate"
          value={decided ? `${Math.round((accepted.length / decided) * 100)}%` : "No replies yet"}
          note="Accepted out of accepted and rejected"
        />
      </section>

      <div className="rounded-lg border border-line bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <label className="relative min-w-56 flex-1">
            <span className="sr-only">Search quotations</span>
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Client or enquiry #number"
              className={`${inputClass} pl-9`}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="font-semibold">Show</span>
            <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className={`${inputClass} w-auto`}>
              {FILTERS.map((f) => (
                <option key={f.id} value={f.id}>{f.label} ({all.filter((q) => inFilter(q, f.id)).length})</option>
              ))}
            </select>
          </label>
        </div>

        <p className="sr-only" role="status">{visible.length} quotations shown</p>
        {visible.length === 0 ? (
          <div className="p-5">
            <EmptyNote>
              {all.length === 0 ? "No quotations yet. Start one from an enquiry in review." : "No quotations match your filters."}
            </EmptyNote>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-sm">
              <caption className="sr-only">Quotations</caption>
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th scope="col" className="px-5 py-3 font-semibold">Client</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Service</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Version</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Total</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Valid until</th>
                  <th scope="col" className="px-5 py-3"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((q) => (
                  <tr key={q.id} className="border-b border-line last:border-0 hover:bg-ivory/60">
                    <td className="px-5 py-3">
                      <p className="font-semibold">{q.enquiry.client_name}</p>
                      <p className="text-xs text-muted">Enquiry #{q.enquiry.id}</p>
                    </td>
                    <td className="px-3 py-3">{q.enquiry.service_type}</td>
                    <td className="px-3 py-3">v{q.version}</td>
                    <td className="px-3 py-3"><QuotePill status={q.status} label={q.status_label} expired={q.is_expired} /></td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">
                      {formatLkr(Number(q.total))}
                      {Number(q.discount) > 0 && <span className="block text-xs font-normal text-muted">{q.discount_percent}% off</span>}
                    </td>
                    <td className="px-3 py-3">{formatDay(q.expiry)}</td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        href={`/owner/quotations/${q.id}`}
                        className="font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
                      >
                        {q.can_edit ? "Edit" : "View"}
                        <span className="sr-only"> version {q.version} for {q.enquiry.client_name}</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
