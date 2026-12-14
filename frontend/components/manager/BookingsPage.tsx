"use client";
// Manager > Bookings: what clients sent from their portal (bookings, quotation requests, questions).
// A booking or quotation request can be quoted (the quotation stays linked to the request) or become a project straight away.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import QuoteForm from "@/components/manager/QuoteForm";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { apiPost } from "@/lib/apiClient";
import { fmtDate, money } from "@/lib/format";
import { SHOW_TEMPLATE_PICKER } from "@/lib/manager";
import { useAction, useApi } from "@/lib/useApiClient";

type RequestType = "booking" | "quotation" | "inquiry";
export type BookingRow = {
  id: number; request_type: RequestType; request_type_label: string; status: string; status_label: string;
  client: { id: number; name: string };
  contact: { name: string; email: string; phone: string } | null;
  service: string; event_date: string | null; budget: string | null; location: string;
  details: string; brief: string; references: string[]; quotations: number; created_at: string;
  can_make_project: boolean;
  /** An open booking or quotation request with no unsent quotation. */
  can_quote: boolean;
  /** The request's unsent quotation, if one is being prepared. */
  draft_quotation_id: number | null;
  /** The project made from this request, once there is one. */
  project_id: number | null;
};

/** The request's details, brief and reference links as project notes (the backend builds the same text). */
export const requestNotes = (b: Pick<BookingRow, "details" | "brief" | "references">) =>
  [b.details, b.brief, b.references.length ? `Reference links:\n${b.references.join("\n")}` : ""].filter(Boolean).join("\n\n");
type Data = { results: BookingRow[]; open: Record<RequestType, number>; templates: { id: number; name: string }[] };

const KINDS = ["booking", "quotation", "inquiry", ""] as const;
const KIND_LABEL: Record<(typeof KINDS)[number], string> = { booking: "Bookings", quotation: "Quotation requests", inquiry: "Questions", "": "All" };

/**
 * /manager/bookings?id=<id> (the link in request notifications) shows just that request, whatever its type or status.
 * The key resets the filters when another notification link is opened while the page is showing.
 */
export default function BookingsPage() {
  const linked = Number(useSearchParams().get("id")) || null;
  return <Bookings key={linked ?? "all"} linked={linked} />;
}

function Bookings({ linked }: { linked: number | null }) {
  const router = useRouter();
  const [quoting, setQuoting] = useState<BookingRow | null>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number]>(linked ? "" : "booking");
  const [showAll, setShowAll] = useState(Boolean(linked));
  const [q, setQ] = useState(linked ? `#${linked}` : "");
  const [starting, setStarting] = useState<BookingRow | null>(null);
  const params = new URLSearchParams({ ...(kind ? { request_type: kind } : {}), show: showAll ? "all" : "open", ...(q.trim() ? { q: q.trim() } : {}) });
  const { data, error, loading, reload } = useApi<Data>(`/manager/bookings/?${params}`);

  const tabLabel = (k: (typeof KINDS)[number]) => {
    const n = k && data ? data.open[k] : 0;
    return n ? `${KIND_LABEL[k]} (${n})` : KIND_LABEL[k];
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHead title="Bookings" subtitle="Requests clients sent from their portal. Quote a request, or start a project from a booking without a quotation." />
      {linked && q === `#${linked}` && (
        <p role="status" className="rounded-xl border border-line border-l-4 border-l-gold bg-white px-4 py-2 text-sm">
          Showing request #{linked} from your notification.{" "}
          <Link href="/manager/bookings" className="font-semibold text-burgundy hover:underline">Show all requests</Link>
        </p>
      )}
      <Tabs label="Request type" value={kind} onChange={setKind} tabs={KINDS.map((k) => ({ value: k, label: tabLabel(k) }))} />
      <div className="flex flex-wrap items-center gap-4">
        <div className="w-full sm:w-80">
          <label htmlFor="booking-q" className="sr-only">Search requests</label>
          <Input id="booking-q" placeholder="Search by client, service or #id" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="h-4 w-4 accent-burgundy" />
          Include closed requests
        </label>
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (data.results.length === 0 ? <Empty>No requests here.</Empty> : (
        <ul className={`space-y-3 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          {data.results.map((b) => (
            <li key={b.id} className={`rounded-xl border bg-white p-4 ${b.id === linked ? "border-burgundy ring-2 ring-burgundy/30" : "border-line"}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-burgundy">
                    {b.service || b.request_type_label} <span className="text-xs font-normal text-muted">#{b.id} · {b.request_type_label}</span>
                  </p>
                  <p className="text-sm">
                    <Link href={`/manager/clients/${b.client.id}`} className="hover:underline">{b.client.name}</Link>
                    {b.contact && <span className="text-muted"> · {b.contact.name}{b.contact.email ? ` · ${b.contact.email}` : ""}{b.contact.phone ? ` · ${b.contact.phone}` : ""}</span>}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Sent {fmtDate(b.created_at)}
                    {b.event_date && <> · Date {fmtDate(b.event_date)}</>}
                    {b.budget && <> · Budget {money(b.budget)}</>}
                    {b.location && <> · {b.location}</>}
                    {b.quotations > 0 && <> · {b.quotations} quotation{b.quotations === 1 ? "" : "s"}</>}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(b.status)}>{b.status_label}</Badge>
                  {b.project_id && (
                    <Link href={`/manager/projects/${b.project_id}`} className="rounded-lg border border-burgundy px-3 py-2 text-sm font-semibold text-burgundy hover:bg-ivory">
                      Open project
                    </Link>
                  )}
                  {b.draft_quotation_id && (
                    <Link href={`/manager/quotations/${b.draft_quotation_id}`} className="rounded-lg border border-burgundy px-3 py-2 text-sm font-semibold text-burgundy hover:bg-ivory">
                      Open draft quotation
                    </Link>
                  )}
                  {b.can_quote && <Btn variant="outline" onClick={() => setQuoting(b)}>Make quotation</Btn>}
                  {b.can_make_project && <Btn onClick={() => setStarting(b)}>Start project</Btn>}
                </div>
              </div>
              {(b.details || b.brief) && <p className="mt-3 whitespace-pre-line text-sm">{[b.details, b.brief].filter(Boolean).join("\n\n")}</p>}
              {b.references.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs">
                  {b.references.map((r) => (
                    <li key={r}><a href={r} target="_blank" rel="noreferrer" className="break-all text-burgundy hover:underline">{r}</a></li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      ))}
      {quoting && (
        <QuoteForm request={quoting} onClose={() => setQuoting(null)}
          onDone={(id) => { setQuoting(null); router.push(`/manager/quotations/${id}`); }} />
      )}
      {starting && data && <StartProject booking={starting} templates={data.templates} onClose={() => setStarting(null)} />}
    </div>
  );
}

function StartProject({ booking, templates, onClose }: { booking: BookingRow; templates: Data["templates"]; onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState({
    title: `${booking.client.name}: ${booking.service}`, start_date: booking.event_date ?? "", end_date: "",
    location: booking.location, budget: booking.budget ?? "", notes: requestNotes(booking),
    template: "", is_large: false,
  });
  const act = useAction();
  const guard = useConfirmedSubmit();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const err = (k: string) => act.fields[k]?.[0];

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    guard.request(e.currentTarget, {
      title: "Create this project?",
      message: <p>&ldquo;{form.title}&rdquo; is created for {booking.client.name}, and {booking.request_type_label.toLowerCase()} #{booking.id} is marked accepted and linked to it.</p>,
      confirmLabel: "Create project",
    }, save);
  }

  async function save() {
    const out = await act.run(() => apiPost<{ id: number }>(`/manager/bookings/${booking.id}/project/`, { ...form, template: form.template || null }));
    if (out) { onClose(); router.push(`/manager/projects/${out.id}`); }
  }

  return (
    <Modal title={`Start a project for ${booking.client.name}`} onClose={onClose} wide>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <FormError message={act.error} />
        <p className="rounded-lg border border-line bg-ivory px-3 py-2 text-xs text-charcoal">
          There is no quotation, so the project starts at Quoted and you write the deposit invoice yourself. Set the budget to the agreed price: the deposit suggestion is half of it.
        </p>
        <Field label="Project title" htmlFor="bp-title" error={err("title")}><Input id="bp-title" rule="title" value={form.title} onChange={set("title")} required /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date" htmlFor="bp-start" error={err("start_date")}><Input id="bp-start" type="date" value={form.start_date} onChange={set("start_date")} /></Field>
          <Field label="End date" htmlFor="bp-end" error={err("end_date")}><Input id="bp-end" type="date" value={form.end_date} onChange={set("end_date")} /></Field>
          <Field label="Location" htmlFor="bp-loc"><Input id="bp-loc" rule="title" value={form.location} onChange={set("location")} /></Field>
          <Field label="Budget (LKR)" htmlFor="bp-budget" error={err("budget")}><Input id="bp-budget" rule="money" type="number" min="0" step="0.01" value={form.budget} onChange={set("budget")} /></Field>
        </div>
        {SHOW_TEMPLATE_PICKER && templates.length > 0 && (
          <Field label="Template (optional)" htmlFor="bp-t">
            <Select id="bp-t" value={form.template} onChange={set("template")}>
              <option value="">No template</option>
              {templates.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
            </Select>
          </Field>
        )}
        <Field label="Notes" htmlFor="bp-notes"><Textarea id="bp-notes" rule="text" value={form.notes} onChange={set("notes")} /></Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.is_large} onChange={(e) => setForm({ ...form, is_large: e.target.checked })} className="h-4 w-4 accent-burgundy" />
          Hire freelancers
        </label>
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn type="submit" disabled={!form.title.trim() || act.busy}>{act.busy ? "Creating…" : "Create project"}</Btn>
        </div>
      </form>
      {guard.modal}
    </Modal>
  );
}
