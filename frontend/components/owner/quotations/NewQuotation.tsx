"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { formatDay } from "@/components/owner/enquiries/format";
import StatusPill from "@/components/owner/enquiries/StatusPill";
import { formatLkr } from "@/components/owner/format";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { AddOn, Package } from "@/lib/types/catalogue";
import type { Enquiry, EnquiryDetail } from "@/lib/types/enquiry";
import { useApi } from "@/lib/useApi";
import QuotationBuilder from "./QuotationBuilder";

const backLink =
  "inline-flex items-center gap-1.5 text-sm font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy";

/** Statuses an enquiry can be quoted from: open ones, and quoted ones (for a new version). */
const QUOTABLE = "new,in_review,info_requested,quoted";

export default function NewQuotation() {
  const id = Number(useSearchParams().get("enquiry")) || null;
  return id ? <Build enquiryId={id} /> : <PickEnquiry />;
}

function PickEnquiry() {
  const router = useRouter();
  const { state, retry } = useApi<Enquiry[]>(`/enquiries/?status=${QUOTABLE}`);
  if (state.status === "loading") return <PageLoading label="Loading enquiries" />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/owner/quotations" className={backLink}><ArrowLeft size={16} aria-hidden="true" /> Quotations</Link>
      <div>
        <h1 className="font-display text-3xl text-burgundy">New quotation</h1>
        <p className="text-muted">Which enquiry is this quotation for?</p>
      </div>
      {state.data.length === 0 ? (
        <EmptyNote>No enquiries are open. New enquiries appear here once a client sends one.</EmptyNote>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {state.data.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => router.push(`/owner/quotations/new?enquiry=${e.id}`)}
                className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-burgundy"
              >
                <span>
                  <span className="block font-semibold">{e.client.name}</span>
                  <span className="text-sm text-muted">
                    #{e.id} · {e.service_type} · {formatDay(e.event_date)}
                    {e.budget && ` · budget ${formatLkr(Number(e.budget))}`}
                  </span>
                </span>
                <StatusPill status={e.status} label={e.status_label} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Build({ enquiryId }: { enquiryId: number }) {
  const router = useRouter();
  const enquiry = useApi<EnquiryDetail>(`/enquiries/${enquiryId}/`);
  const packages = useApi<Package[]>("/packages/");
  const addons = useApi<AddOn[]>("/addons/");

  for (const s of [enquiry, packages, addons]) {
    if (s.state.status === "loading") return <PageLoading label="Loading the quotation builder" />;
    if (s.state.status === "error") return <PageError error={s.state.error} onRetry={s.retry} />;
  }
  if (enquiry.state.status !== "ready" || packages.state.status !== "ready" || addons.state.status !== "ready") return null;
  const e = enquiry.state.data;
  const draft = e.quotations.find((q) => q.status === "draft" || q.status === "pending_approval");
  const nextVersion = (e.quotations[0]?.version ?? 0) + 1;
  const closed = e.status === "declined" || e.status === "accepted";

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link href={`/owner/enquiries`} className={backLink}><ArrowLeft size={16} aria-hidden="true" /> Enquiries</Link>
      <div>
        <h1 className="font-display text-3xl text-burgundy">
          {nextVersion === 1 ? "New quotation" : `Quotation version ${nextVersion}`}
        </h1>
        <p className="text-muted">
          For {e.client.name}, {e.service_type.toLowerCase()} on {formatDay(e.event_date)}.
        </p>
      </div>

      {draft ? (
        <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-4">
          Version {draft.version} of this quotation is still a draft.{" "}
          <Link href={`/owner/quotations/${draft.id}`} className="font-semibold text-burgundy underline">Continue that draft</Link>
        </p>
      ) : closed ? (
        <p className="rounded-md border border-line border-l-4 border-l-burgundy bg-white p-4">
          This enquiry is {e.status_label.toLowerCase()}, so it cannot get a new quotation.
        </p>
      ) : (
        <QuotationBuilder
          enquiry={{ id: e.id, client_name: e.client.name, service_type: e.service_type, event_date: e.event_date, budget: e.budget }}
          packages={packages.state.data}
          addons={addons.state.data}
          onSaved={(q) => router.push(`/owner/quotations/${q.id}`)}
        />
      )}
    </div>
  );
}
