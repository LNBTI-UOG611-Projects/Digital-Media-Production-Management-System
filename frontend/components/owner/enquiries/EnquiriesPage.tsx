"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";
import { inputClass } from "@/components/owner/catalogue/ui";
import EnquiryDetail from "@/components/owner/enquiries/EnquiryDetail";
import EnquiryList from "@/components/owner/enquiries/EnquiryList";
import { OPEN_STATUSES, ago } from "@/components/owner/enquiries/format";
import KpiCard from "@/components/owner/KpiCard";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { Enquiry, EnquiryStatus } from "@/lib/types/enquiry";
import { useApi } from "@/lib/useApi";

type Filter = "open" | EnquiryStatus | "all";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "open", label: "Needs action" },
  { id: "new", label: "New" },
  { id: "in_review", label: "In review" },
  { id: "info_requested", label: "Waiting for client" },
  { id: "quoted", label: "Quoted" },
  { id: "accepted", label: "Accepted" },
  { id: "declined", label: "Declined" },
  { id: "all", label: "All" },
];

const inFilter = (e: Enquiry, f: Filter) => f === "all" || (f === "open" ? OPEN_STATUSES.includes(e.status) : e.status === f);

/**
 * Enquiry review for the owner and the manager. Both accept or decline requests, ask the client questions
 * and quote (the manager with the manager quotation form); only the owner keeps the team note. ?id=<enquiry> (from a notification) opens that enquiry.
 * Reads the URL, so render it inside <Suspense>.
 */
export default function EnquiriesPage({ role }: { role: "owner" | "manager" }) {
  const { state, retry, setData } = useApi<Enquiry[]>("/enquiries/");
  const linked = Number(useSearchParams().get("id")) || null;
  const [filter, setFilter] = useState<Filter>(linked ? "all" : "open");
  const [service, setService] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(linked);
  const [notice, setNotice] = useState<string | null>(null);
  // A notification clicked while this page is open changes ?id= without remounting: open that enquiry.
  const [shownLink, setShownLink] = useState(linked);
  if (linked !== shownLink) {
    setShownLink(linked);
    if (linked) {
      setSelectedId(linked);
      setFilter("all");
    }
  }

  if (state.status === "loading") return <PageLoading label="Loading enquiries" />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;
  const all = state.data;

  const term = search.trim().toLowerCase().replace(/^#/, "");
  const visible = all.filter(
    (e) =>
      inFilter(e, filter) &&
      (service === "all" || e.service_type === service) &&
      (!term ||
        String(e.id) === term ||
        e.client.name.toLowerCase().includes(term) ||
        e.details.toLowerCase().includes(term) ||
        (e.contact?.email.toLowerCase().includes(term) ?? false)),
  );
  // Keep showing the selected enquiry even if a change moves it out of the current filter.
  const current = selectedId ?? visible[0]?.id ?? null;
  const services = [...new Set(all.map((e) => e.service_type))].sort();

  const count = (f: Filter) => all.filter((e) => inFilter(e, f)).length;
  const oldestNew = all.filter((e) => e.status === "new").sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  const won = count("quoted") + count("accepted");

  function changed(saved: Enquiry, message: string) {
    setData((list) => list.map((e) => (e.id === saved.id ? saved : e)));
    setNotice(message);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="font-display text-3xl text-burgundy">{role === "owner" ? "Enquiry review" : "Booking requests"}</h1>
        <p className="text-muted">
          {role === "owner"
            ? "Accept or decline each request, ask the client if anything is missing, then quote."
            : "Accept or decline the bookings and requests clients send, ask the client if anything is missing, then quote."}
        </p>
      </div>

      <section aria-label="Enquiry summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="New"
          value={`${count("new")}`}
          note={oldestNew ? `Oldest received ${ago(oldestNew.created_at)}` : "Nothing waiting"}
        />
        <KpiCard label="In review" value={`${count("in_review")}`} note="Ready to quote or decline" />
        <KpiCard label="Waiting for client" value={`${count("info_requested")}`} note="You asked for more information" />
        <KpiCard
          label="Quoted or accepted"
          value={`${won}`}
          note={all.length ? `${Math.round((won / all.length) * 100)}% of all enquiries` : "No enquiries yet"}
        />
      </section>

      <div aria-live="polite">
        {notice && <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm">{notice}</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className={`rounded-lg border border-line bg-white lg:self-start ${selectedId !== null ? "hidden lg:block" : ""}`}>
          <div className="space-y-3 border-b border-line p-4">
            <label className="relative block">
              <span className="sr-only">Search enquiries</span>
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={search}
                onChange={(ev) => setSearch(ev.target.value)}
                placeholder="Client, email, details or #number"
                className={`${inputClass} pl-9`}
              />
            </label>
            <div className="flex gap-2">
              <label className="flex-1">
                <span className="sr-only">Status</span>
                <select
                  value={filter}
                  onChange={(ev) => setFilter(ev.target.value as Filter)}
                  className={inputClass}
                >
                  {FILTERS.map((f) => (
                    <option key={f.id} value={f.id}>{f.label} ({count(f.id)})</option>
                  ))}
                </select>
              </label>
              <label className="flex-1">
                <span className="sr-only">Service</span>
                <select value={service} onChange={(ev) => setService(ev.target.value)} className={inputClass}>
                  <option value="all">All services</option>
                  {services.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            </div>
          </div>
          <p className="sr-only" role="status">{visible.length} enquiries shown</p>
          {visible.length === 0 ? (
            <div className="p-4">
              <EmptyNote>
                {filter === "open" && !term && service === "all"
                  ? "You are all caught up. No enquiries need action."
                  : "No enquiries match your filters."}
              </EmptyNote>
            </div>
          ) : (
            <div className="max-h-[70vh] overflow-y-auto">
              <EnquiryList
                enquiries={visible}
                selectedId={current}
                onSelect={(id) => {
                  setSelectedId(id);
                  setNotice(null);
                }}
              />
            </div>
          )}
        </div>

        <div className={selectedId === null ? "hidden lg:block" : ""}>
          {current === null ? (
            <div className="rounded-lg border border-dashed border-line bg-white p-8 text-center text-muted">
              Choose an enquiry to review it.
            </div>
          ) : (
            <EnquiryDetail
              key={current}
              id={current}
              role={role}
              onChanged={changed}
              onBack={() => setSelectedId(null)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
