"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, UserPlus } from "lucide-react";
import { formatDay } from "@/components/owner/enquiries/format";
import StatusPill from "@/components/owner/enquiries/StatusPill";
import { formatLkr } from "@/components/owner/format";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { AddOn, Package } from "@/lib/types/catalogue";
import type { Enquiry, EnquiryDetail } from "@/lib/types/enquiry";
import { useApi } from "@/lib/useApi";
import DirectQuoteForm, { type ClientOption } from "./DirectQuoteForm";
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
  const enquiries = useApi<Enquiry[]>(`/enquiries/?status=${QUOTABLE}`);
  const clients = useApi<ClientOption[]>("/enquiries/clients/");
  const services = useApi<{ value: string; label: string }[]>("/service-types/");

  for (const s of [enquiries, clients, services]) {
    if (s.state.status === "loading") return <PageLoading label="Loading" />;
    if (s.state.status === "error") return <PageError error={s.state.error} onRetry={s.retry} />;
  }
  if (enquiries.state.status !== "ready" || clients.state.status !== "ready" || services.state.status !== "ready") return null;
  const open = enquiries.state.data;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/owner/quotations" className={backLink}><ArrowLeft size={16} aria-hidden="true" /> Quotations</Link>
      <div>
        <h1 className="font-display text-3xl text-burgundy">New quotation</h1>
        <p className="text-muted">Quote an enquiry that came in, or a client who phoned or walked in.</p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_24rem]">
        <section className="rounded-lg border border-line bg-white p-5" aria-labelledby="direct-h">
          <div className="mb-4 flex items-start gap-3">
            <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-peach/60 text-burgundy">
              <UserPlus size={20} />
            </span>
            <div>
              <h2 id="direct-h" className="font-display text-xl text-burgundy">Quote a client directly</h2>
              <p className="text-sm text-muted">Their request is saved as an enquiry added by staff, then the quotation builder opens.</p>
            </div>
          </div>
          <DirectQuoteForm
            clients={clients.state.data}
            services={services.state.data}
            onCreated={(e) => router.push(`/owner/quotations/new?enquiry=${e.id}`)}
          />
        </section>

        <section className="rounded-lg border border-line bg-white" aria-labelledby="from-h">
          <div className="border-b border-line p-5">
            <h2 id="from-h" className="font-display text-xl text-burgundy">Or quote an enquiry</h2>
            <p className="text-sm text-muted">Open enquiries, and quoted ones that need a new version.</p>
          </div>
          {open.length === 0 ? (
            <div className="p-5"><EmptyNote>No enquiries are open right now.</EmptyNote></div>
          ) : (
            <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">
              {open.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => router.push(`/owner/quotations/new?enquiry=${e.id}`)}
                    className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-burgundy"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{e.client.name}</span>
                      <span className="block text-sm text-muted">
                        #{e.id} · {e.service_type} · {formatDay(e.event_date)}
                      </span>
                      {e.budget && <span className="block text-xs text-muted">Budget {formatLkr(Number(e.budget))}</span>}
                    </span>
                    <StatusPill status={e.status} label={e.status_label} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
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
      <Link href="/owner/quotations/new" className={backLink}><ArrowLeft size={16} aria-hidden="true" /> Choose another client or enquiry</Link>
      <div>
        <h1 className="font-display text-3xl text-burgundy">
          {nextVersion === 1 ? "New quotation" : `Quotation version ${nextVersion}`}
        </h1>
        <p className="text-muted">
          For {e.client.name}, {e.service_type.toLowerCase()}
          {e.event_date ? ` on ${formatDay(e.event_date)}.` : " (no event date yet)."}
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
