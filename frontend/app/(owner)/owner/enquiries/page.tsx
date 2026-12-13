"use client";

import { useState } from "react";
import { Clock, Inbox, MessageCircleQuestion, Search, Sparkles, Trophy } from "lucide-react";
import { inputClass } from "@/components/owner/catalogue/ui";
import EnquiryDetail from "@/components/owner/enquiries/EnquiryDetail";
import EnquiryList from "@/components/owner/enquiries/EnquiryList";
import { OPEN_STATUSES, ago } from "@/components/owner/enquiries/format";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { Enquiry, EnquiryStatus } from "@/lib/types/enquiry";
import { useApi } from "@/lib/useApi";

type Filter = "open" | "won" | EnquiryStatus | "all";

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

const WON: EnquiryStatus[] = ["quoted", "accepted"];

function inFilter(e: Enquiry, f: Filter) {
  if (f === "all") return true;
  if (f === "open") return OPEN_STATUSES.includes(e.status);
  if (f === "won") return WON.includes(e.status); // the "Quoted or accepted" tile
  return e.status === f;
}

export default function EnquiriesPage() {
  const { state, retry, setData } = useApi<Enquiry[]>("/enquiries/");
  const [filter, setFilter] = useState<Filter>("open");
  const [service, setService] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
  const won = count("won");

  function changed(saved: Enquiry, message: string) {
    setData((list) => list.map((e) => (e.id === saved.id ? saved : e)));
    setNotice(message);
  }

  function pick(f: Filter) {
    setFilter(f);
    setSelectedId(null);
  }

  const stats: { filter: Filter; label: string; value: number; note: string; icon: typeof Inbox }[] = [
    { filter: "new", label: "New", value: count("new"), icon: Sparkles,
      note: oldestNew ? `Oldest received ${ago(oldestNew.created_at)}` : "Nothing waiting" },
    { filter: "in_review", label: "In review", value: count("in_review"), icon: Clock, note: "Ready to quote or decline" },
    { filter: "info_requested", label: "Waiting for client", value: count("info_requested"), icon: MessageCircleQuestion,
      note: "You asked for more information" },
    { filter: "won", label: "Quoted or accepted", value: won, icon: Trophy,
      note: all.length ? `${Math.round((won / all.length) * 100)}% of all enquiries` : "No enquiries yet" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="font-display text-3xl text-burgundy">Enquiry review</h1>
        <p className="text-muted">Check each request, ask the client if anything is missing, then quote or decline.</p>
      </div>

      {/* Summary: each tile also filters the list */}
      <section aria-label="Enquiry summary" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map((s) => {
          const on = filter === s.filter;
          const Icon = s.icon;
          return (
            <button
              key={s.label}
              type="button"
              aria-pressed={on}
              onClick={() => pick(s.filter)}
              className={`flex items-center gap-4 rounded-lg border bg-white p-3 sm:p-4 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                on ? "border-burgundy ring-1 ring-burgundy" : "border-line hover:border-gold"
              }`}
            >
              <span aria-hidden="true" className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-full sm:flex ${on ? "bg-burgundy text-white" : "bg-peach/60 text-burgundy"}`}>
                <Icon size={20} />
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-display text-2xl leading-none text-charcoal">{s.value}</span>
                  <span className="text-sm font-semibold leading-tight">{s.label}</span>
                </span>
                <span className="mt-1 block truncate text-xs text-muted">{s.note}</span>
              </span>
            </button>
          );
        })}
      </section>

      <div aria-live="polite">
        {notice && <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm">{notice}</p>}
      </div>

      {/* Status filter */}
      <nav aria-label="Filter by status" className="-mx-1 overflow-x-auto">
        <ul className="flex min-w-max gap-1 border-b border-line px-1">
          {FILTERS.map((f) => {
            const on = filter === f.id;
            return (
              <li key={f.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => pick(f.id)}
                  className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                    on ? "border-burgundy text-burgundy" : "border-transparent text-muted hover:text-charcoal"
                  }`}
                >
                  {f.label}
                  <span className={`rounded-full px-2 py-0.5 text-xs ${on ? "bg-burgundy text-white" : "bg-white text-muted ring-1 ring-line"}`}>
                    {count(f.id)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="grid items-start gap-6 lg:grid-cols-[20rem_1fr]">
        {/* The list */}
        <div
          className={`overflow-hidden rounded-lg border border-line bg-white lg:sticky lg:top-6 ${selectedId !== null ? "hidden lg:block" : ""}`}
        >
          <div className="space-y-3 border-b border-line bg-ivory/50 p-4">
            <label className="relative block">
              <span className="sr-only">Search enquiries</span>
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={search}
                onChange={(ev) => setSearch(ev.target.value)}
                placeholder="Client, email or #number"
                className={`${inputClass} pl-9`}
              />
            </label>
            <label className="block">
              <span className="sr-only">Service</span>
              <select value={service} onChange={(ev) => setService(ev.target.value)} className={`${inputClass} text-sm`}>
                <option value="all">All services</option>
                {services.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>

          <p className="flex items-center justify-between px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted" role="status">
            <span>{filter === "won" ? "Quoted or accepted" : FILTERS.find((f) => f.id === filter)?.label}</span>
            <span>{visible.length} shown</span>
          </p>
          {visible.length === 0 ? (
            <div className="p-4 pt-1">
              <EmptyNote>
                {filter === "open" && !term && service === "all"
                  ? "You are all caught up. No enquiries need action."
                  : "No enquiries match your filters."}
              </EmptyNote>
            </div>
          ) : (
            <div className="max-h-[calc(100vh-12rem)] overflow-y-auto">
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

        {/* The selected enquiry */}
        <div className={`min-w-0 ${selectedId === null ? "hidden lg:block" : ""}`}>
          {current === null ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line bg-white p-12 text-center text-muted">
              <Inbox size={28} aria-hidden="true" />
              Choose an enquiry to review it.
            </div>
          ) : (
            <EnquiryDetail key={current} id={current} onChanged={changed} onBack={() => setSelectedId(null)} />
          )}
        </div>
      </div>
    </div>
  );
}
