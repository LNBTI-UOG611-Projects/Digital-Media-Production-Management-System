"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import QuoteForm from "@/components/manager/QuoteForm";
import {
  ArrowLeft, Ban, CalendarDays, Check, FilePlus2, Mail, MessageCircleQuestion, Phone, RotateCcw, Wallet,
} from "lucide-react";
import { FormError, inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { formatLkr } from "@/components/owner/format";
import Modal from "@/components/shared/Modal";
import { EmptyNote, PageError } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiGet, apiPatch, apiPost } from "@/lib/api";
import type { Enquiry, EnquiryDetail as Detail, EnquiryStatus } from "@/lib/types/enquiry";
import { useApi } from "@/lib/useApi";
import { SOURCE_LABEL, daysUntil, formatDateTime, formatDay } from "./format";
import MessageForm from "./MessageForm";
import StatusPill from "./StatusPill";

type Props = {
  id: number;
  /** The manager may accept or decline; questions to the client, notes and quotations stay with the owner. */
  role?: "owner" | "manager";
  /** Called with the saved enquiry after every change, so the list can update. */
  onChanged: (enquiry: Enquiry, notice: string) => void;
  /** Small screens: go back to the list. */
  onBack: () => void;
};

type Dialog = "ask" | "decline" | "quote" | null;

const card = "rounded-lg border border-line bg-white p-5";
const h2 = "mb-3 font-display text-lg text-burgundy";

function eventNote(date: string | null): string | null {
  if (!date) return null;
  const n = daysUntil(date);
  if (n < 0) return `${-n} day${n === -1 ? "" : "s"} ago`;
  if (n === 0) return "today";
  return `in ${n} day${n === 1 ? "" : "s"}`;
}

export default function EnquiryDetail({ id, role = "owner", onChanged, onBack }: Props) {
  const path = `/enquiries/${id}/`;
  const isOwner = role === "owner";
  const router = useRouter();
  const { state, retry, setData } = useApi<Detail>(path);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null); // null: unchanged from the server

  if (state.status === "loading") {
    return (
      <div className="space-y-4" aria-busy="true">
        <p className="sr-only" role="status">Loading enquiry…</p>
        <div className="h-24 animate-pulse rounded-lg border border-line bg-white" />
        <div className="h-64 animate-pulse rounded-lg border border-line bg-white" />
      </div>
    );
  }
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;
  const e = state.data;

  /** Apply a saved enquiry, tell the page, then fetch the history and checks again in the background. */
  async function applied(saved: Enquiry, message: string) {
    setData((d) => ({ ...d, ...saved }));
    onChanged(saved, message);
    setDialog(null);
    const fresh = await apiGet<Detail>(path).catch(() => null);
    if (fresh) setData(() => fresh);
  }

  async function move(status: EnquiryStatus, message: string) {
    setBusy(true);
    setError(null);
    try {
      await applied(await apiPatch<Enquiry>(`${path}status/`, { status }), message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNote() {
    if (note === null) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await apiPatch<Enquiry>(path, { internal_note: note });
      setNote(null);
      await applied(saved, "Saved your note.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const open = e.status === "new" || e.status === "in_review" || e.status === "info_requested";
  const draft = e.quotations.find((q) => q.status === "draft" || q.status === "pending_approval");
  const when = eventNote(e.event_date);
  const eventPassed = e.event_date !== null && daysUntil(e.event_date) < 0;
  const fitting = e.packages.filter((p) => p.within_budget).length;
  const noteValue = note ?? e.internal_note;

  return (
    <article aria-labelledby="enquiry-title" className="space-y-5">
      <button type="button" onClick={onBack} className={`${secondaryButton} lg:hidden`}>
        <ArrowLeft size={16} aria-hidden="true" /> All enquiries
      </button>

      {/* Header and actions */}
      <header className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted">
              {e.request_type !== "quotation" && (
                <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-semibold ${e.request_type === "booking" ? "bg-burgundy text-white" : "bg-peach"}`}>
                  {e.request_type_label}
                </span>
              )}
              Enquiry #{e.id} · {SOURCE_LABEL[e.source] ?? e.source} · received {formatDay(e.created_at)}
            </p>
            <h2 id="enquiry-title" className="font-display text-2xl text-burgundy">
              {e.service_type} for {e.client.name}
            </h2>
          </div>
          <StatusPill status={e.status} label={e.status_label} />
        </div>

        {e.reviewed_by && e.reviewed_at && (
          <p className="mt-2 text-xs text-muted">Last handled by {e.reviewed_by}, {formatDateTime(e.reviewed_at)}</p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {e.status === "new" && (
            <Button className="inline-flex items-center gap-2" disabled={busy} onClick={() => move("in_review", "Accepted. The client has been told.")}>
              <Check size={18} aria-hidden="true" /> Accept
            </Button>
          )}
          {e.status === "in_review" && !isOwner && (draft ? (
            <Link href={`/manager/quotations/${draft.id}`}
              className="inline-flex items-center gap-2 rounded-md bg-burgundy px-4 py-2.5 font-semibold text-white hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2">
              <FilePlus2 size={18} aria-hidden="true" /> Open draft quotation
            </Link>
          ) : (
            // The manager quotes straight away with the manager quotation form (no discounts, so no owner approval).
            <Button className="inline-flex items-center gap-2" disabled={busy} onClick={() => setDialog("quote")}>
              <FilePlus2 size={18} aria-hidden="true" /> Create quotation
            </Button>
          ))}
          {e.status === "in_review" && isOwner && (
            <Link
              href={`/owner/quotations/new?enquiry=${e.id}`}
              className="inline-flex items-center gap-2 rounded-md bg-burgundy px-4 py-2.5 font-semibold text-white hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2"
            >
              <FilePlus2 size={18} aria-hidden="true" /> Create quotation
            </Link>
          )}
          {e.status === "info_requested" && (
            <Button className="inline-flex items-center gap-2" disabled={busy} onClick={() => move("in_review", "Back in review.")}>
              <Check size={18} aria-hidden="true" /> Client replied, resume review
            </Button>
          )}
          {open && (
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => setDialog("ask")}>
              <MessageCircleQuestion size={16} aria-hidden="true" />
              {e.status === "info_requested" ? "Ask again" : "Ask the client"}
            </button>
          )}
          {open && (
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => setDialog("decline")}>
              <Ban size={16} aria-hidden="true" /> Decline
            </button>
          )}
          {e.status === "declined" && (
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => move("in_review", "Enquiry reopened.")}>
              <RotateCcw size={16} aria-hidden="true" /> Reopen
            </button>
          )}
          {(e.status === "quoted" || e.status === "accepted") && (
            <p className="text-sm text-muted">
              This enquiry has a quotation, so its status now follows the quotation.{" "}
              {e.quotations[0] && (
                <Link href={`/${role}/quotations/${e.quotations[0].id}`} className="font-semibold text-burgundy underline">
                  Open the latest version
                </Link>
              )}
            </p>
          )}
        </div>
        {error && <div className="mt-3"><FormError message={error} /></div>}
      </header>

      {e.status === "info_requested" && e.info_request && (
        <section className="rounded-lg border border-line border-l-4 border-l-gold bg-white p-4" aria-label="Waiting for the client">
          <p className="text-sm font-semibold">Waiting for the client{e.reviewed_at && ` since ${formatDateTime(e.reviewed_at)}`}. You asked:</p>
          <p className="mt-1 whitespace-pre-line text-sm">{e.info_request}</p>
        </section>
      )}
      {e.status === "declined" && e.decline_reason && (
        <section className="rounded-lg border border-line border-l-4 border-l-burgundy bg-white p-4" aria-label="Why it was declined">
          <p className="text-sm font-semibold">Declined. The client was told:</p>
          <p className="mt-1 whitespace-pre-line text-sm">{e.decline_reason}</p>
        </section>
      )}
      {open && eventPassed && (
        <p role="note" className="rounded-md border border-line border-l-4 border-l-burgundy bg-white p-3 text-sm font-semibold">
          The event date has already passed. Check with the client or decline the enquiry.
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-5">
        {/* The request */}
        <section className={`${card} xl:col-span-3`} aria-labelledby="req-h">
          <h2 id="req-h" className={h2}>What the client asked for</h2>
          {e.details ? (
            <blockquote className="whitespace-pre-line border-l-2 border-peach pl-3 text-charcoal">{e.details}</blockquote>
          ) : (
            <EmptyNote>The client did not add any details.</EmptyNote>
          )}
          {(e.package || e.addons.length > 0) && (
            <div className="mt-4 rounded-md bg-ivory p-3 text-sm">
              <p className="font-semibold">Chosen by the client</p>
              <ul className="mt-1 space-y-0.5">
                {e.package && <li>{e.package.name} <span className="text-muted">· {formatLkr(Number(e.package.base_price))}</span></li>}
                {e.addons.map((a) => <li key={a.id}>+ {a.name} <span className="text-muted">· {formatLkr(Number(a.price))}</span></li>)}
              </ul>
            </div>
          )}
          {e.reference_links && (
            <div className="mt-3 text-sm">
              <p className="text-muted">References</p>
              <ul>
                {e.reference_links.split("\n").map((link) => (
                  <li key={link} className="truncate">
                    <a href={link} target="_blank" rel="noopener noreferrer" className="text-burgundy underline-offset-2 hover:underline">{link}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="flex items-center gap-1.5 text-sm text-muted"><CalendarDays size={15} aria-hidden="true" /> Event date</dt>
              <dd className="font-semibold">
                {formatDay(e.event_date, { weekday: true })}
                {when && <span className="font-normal text-muted"> ({when})</span>}
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-1.5 text-sm text-muted"><Wallet size={15} aria-hidden="true" /> Budget</dt>
              <dd className="font-semibold">{e.budget ? formatLkr(Number(e.budget)) : "Not given"}</dd>
            </div>
          </dl>
        </section>

        {/* The client */}
        <section className={`${card} xl:col-span-2`} aria-labelledby="client-h">
          <h2 id="client-h" className={h2}>Client</h2>
          <p className="font-semibold">{e.client.name}</p>
          <p className="text-sm capitalize text-muted">
            {e.client.type} · {e.client.loyalty_tier} tier ·{" "}
            {e.other_enquiries === 0 ? "first enquiry" : `${e.other_enquiries} earlier enquir${e.other_enquiries === 1 ? "y" : "ies"}`}
          </p>
          {e.contact ? (
            <ul className="mt-3 space-y-1.5 text-sm">
              {e.client.type === "company" && (
                <li>{e.contact.name}{e.contact.position && <span className="text-muted">, {e.contact.position}</span>}</li>
              )}
              <li>
                <a href={`mailto:${e.contact.email}`} className="inline-flex items-center gap-1.5 text-burgundy underline-offset-2 hover:underline">
                  <Mail size={15} aria-hidden="true" /> {e.contact.email}
                </a>
              </li>
              {e.contact.phone && (
                <li>
                  <a href={`tel:${e.contact.phone}`} className="inline-flex items-center gap-1.5 text-burgundy underline-offset-2 hover:underline">
                    <Phone size={15} aria-hidden="true" /> {e.contact.phone}
                  </a>
                </li>
              )}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted">No contact person is linked to this client.</p>
          )}
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Packages that could be quoted */}
        <section className={card} aria-labelledby="pkg-h">
          <h2 id="pkg-h" className={h2}>{e.service_type} packages</h2>
          {e.packages.length === 0 ? (
            <EmptyNote>
              No active packages for this service.{" "}
              {isOwner && <Link href="/owner/packages" className="font-semibold text-burgundy underline">Add one</Link>}
            </EmptyNote>
          ) : (
            <>
              {e.budget && (
                <p className="mb-2 text-sm text-muted">
                  {fitting === 0 ? "None fit" : `${fitting} of ${e.packages.length} fit`} the client&rsquo;s budget.
                </p>
              )}
              <ul className="divide-y divide-line">
                {e.packages.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span>
                      {p.name}
                      <span className="text-muted"> · {p.revision_limit} revision{p.revision_limit === 1 ? "" : "s"}</span>
                    </span>
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      {formatLkr(Number(p.base_price))}
                      {e.budget && (p.within_budget
                        ? <span className="rounded-full bg-peach px-2 py-0.5 text-xs font-semibold">In budget</span>
                        : <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">Over budget</span>)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {/* Other work on that day */}
        <section className={card} aria-labelledby="day-h">
          <h2 id="day-h" className={h2}>Other work on the event date</h2>
          {!e.event_date ? (
            <EmptyNote>The client has not given a date yet.</EmptyNote>
          ) : e.same_day_projects.length === 0 ? (
            <EmptyNote>No other projects are running on {formatDay(e.event_date)}.</EmptyNote>
          ) : (
            <ul className="divide-y divide-line">
              {e.same_day_projects.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span>{p.title}</span>
                  <span className="text-muted">{p.stage}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {e.quotations.length > 0 && (
        <section className={card} aria-labelledby="quote-h">
          <h2 id="quote-h" className={h2}>Quotations</h2>
          <ul className="divide-y divide-line">
            {e.quotations.map((q) => (
              <li key={q.id} className="flex flex-wrap justify-between gap-3 py-2 text-sm">
                <Link href={`/${role}/quotations/${q.id}`} className="text-burgundy underline-offset-2 hover:underline">
                  Version {q.version} · <span className="capitalize">{q.status.replace(/_/g, " ")}</span>
                </Link>
                <span>
                  {formatLkr(Number(q.total))}
                  {q.expiry && <span className="text-muted"> · valid until {formatDay(q.expiry)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Team note */}
        <section className={card} aria-labelledby="note-h">
          <h2 id="note-h" className={h2}>Team note</h2>
          {!isOwner ? (
            e.internal_note ? <p className="whitespace-pre-line text-sm">{e.internal_note}</p> : <EmptyNote>No note yet. The owner keeps the team note.</EmptyNote>
          ) : (
          <>
          <label htmlFor="internal-note" className="sr-only">Team note</label>
          <textarea
            id="internal-note"
            aria-describedby="internal-note-hint"
            rows={4}
            value={noteValue}
            onChange={(ev) => setNote(ev.target.value)}
            placeholder="E.g. Called on Monday, they may raise the budget."
            className={inputClass}
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <p id="internal-note-hint" className="text-xs text-muted">Only the Lova team sees this.</p>
            <button
              type="button"
              className={secondaryButton}
              disabled={busy || note === null || note.trim() === e.internal_note}
              onClick={saveNote}
            >
              Save note
            </button>
          </div>
          </>
          )}
        </section>

        {/* History */}
        <section className={card} aria-labelledby="hist-h">
          <h2 id="hist-h" className={h2}>History</h2>
          {e.history.length === 0 ? (
            <EmptyNote>Nobody has acted on this enquiry yet.</EmptyNote>
          ) : (
            <ol className="space-y-2 text-sm">
              {e.history.map((h, i) => (
                <li key={i}>
                  <span className="font-semibold">{h.by}</span> {h.action.replace(/(?: (?:for|of|on))? enquiry #\d+:.*$/, "")}
                  <span className="block text-xs text-muted">{formatDateTime(h.at)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <Modal open={dialog === "ask"} onClose={() => setDialog(null)} title="Ask the client for more information">
        {dialog === "ask" && (
          <MessageForm
            id="ask-message"
            field="message"
            label="Your question"
            hint="The client gets this as a notification. The enquiry waits for their reply."
            placeholder="E.g. Will the event be indoors or outdoors, and roughly how many guests?"
            submitLabel="Send question"
            send={(message) => apiPost<Enquiry>(`${path}request-info/`, { message })}
            onDone={(saved) => applied(saved, `Question sent to ${e.client.name}.`)}
            onCancel={() => setDialog(null)}
          />
        )}
      </Modal>

      {dialog === "quote" && (
        <QuoteForm
          request={{ id: e.id, request_type_label: e.request_type_label, client: { id: e.client.id, name: e.client.name }, service: e.service_type, event_date: e.event_date }}
          onClose={() => setDialog(null)}
          onDone={(quoteId) => { setDialog(null); router.push(`/manager/quotations/${quoteId}`); }}
        />
      )}

      <Modal open={dialog === "decline"} onClose={() => setDialog(null)} title="Decline this enquiry">
        {dialog === "decline" && (
          <MessageForm
            id="decline-reason"
            field="reason"
            label="Reason for the client"
            hint="The client gets this as a notification. You can reopen the enquiry later."
            placeholder="E.g. We are fully booked on that date."
            submitLabel="Decline enquiry"
            send={(reason) => apiPatch<Enquiry>(`${path}status/`, { status: "declined", reason })}
            onDone={(saved) => applied(saved, "Enquiry declined. The client has been told.")}
            onCancel={() => setDialog(null)}
          />
        )}
      </Modal>
    </article>
  );
}
