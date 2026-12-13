"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeft, Ban, CalendarDays, Check, FilePlus2, FileText, Mail, MessageCircleQuestion, Package, Phone, PlayCircle, RotateCcw,
  Wallet,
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
  /** Called with the saved enquiry after every change, so the list can update. */
  onChanged: (enquiry: Enquiry, notice: string) => void;
  /** Small screens: go back to the list. */
  onBack: () => void;
};

type Dialog = "ask" | "decline" | null;

const card = "rounded-lg border border-line bg-white p-5";
const h2 = "mb-3 font-display text-lg text-burgundy";

function eventNote(date: string | null): string | null {
  if (!date) return null;
  const n = daysUntil(date);
  if (n < 0) return `${-n} day${n === -1 ? "" : "s"} ago`;
  if (n === 0) return "today";
  return `in ${n} day${n === 1 ? "" : "s"}`;
}

export default function EnquiryDetail({ id, onChanged, onBack }: Props) {
  const path = `/enquiries/${id}/`;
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
  const when = eventNote(e.event_date);
  const eventPassed = e.event_date !== null && daysUntil(e.event_date) < 0;
  const fitting = e.packages.filter((p) => p.within_budget).length;
  const noteValue = note ?? e.internal_note;

  const fact = "rounded-md bg-ivory/70 px-3 py-2.5";
  const factLabel = "flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted";

  return (
    <article aria-labelledby="enquiry-title" className="space-y-5">
      <button type="button" onClick={onBack} className={`${secondaryButton} lg:hidden`}>
        <ArrowLeft size={16} aria-hidden="true" /> All enquiries
      </button>

      {/* Header: who, what, the key facts and the next step */}
      <header className="overflow-hidden rounded-lg border border-line bg-white">
        <div className="border-b border-line bg-gradient-to-r from-peach/40 to-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-muted">
                Enquiry #{e.id} · {SOURCE_LABEL[e.source] ?? e.source} · received {formatDay(e.created_at)}
              </p>
              <h2 id="enquiry-title" className="mt-0.5 font-display text-2xl text-burgundy">
                {e.service_type} for {e.client.name}
              </h2>
            </div>
            <StatusPill status={e.status} label={e.status_label} />
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-2 xl:grid-cols-4">
            <div className={fact}>
              <dt className={factLabel}><CalendarDays size={13} aria-hidden="true" /> Event date</dt>
              <dd className="mt-0.5 font-semibold">{formatDay(e.event_date, { weekday: true })}</dd>
              {when && <dd className={`text-xs ${eventPassed ? "font-semibold text-burgundy" : "text-muted"}`}>{when}</dd>}
            </div>
            <div className={fact}>
              <dt className={factLabel}><Wallet size={13} aria-hidden="true" /> Budget</dt>
              <dd className="mt-0.5 font-semibold">{e.budget ? formatLkr(Number(e.budget)) : "Not given"}</dd>
              {e.budget && e.packages.length > 0 && (
                <dd className="text-xs text-muted">{fitting === 0 ? "No package fits" : `${fitting} package${fitting === 1 ? "" : "s"} fit`}</dd>
              )}
            </div>
            <div className={fact}>
              <dt className={factLabel}><Package size={13} aria-hidden="true" /> Service</dt>
              <dd className="mt-0.5 font-semibold">{e.service_type}</dd>
              <dd className="text-xs text-muted">{e.packages.length} active package{e.packages.length === 1 ? "" : "s"}</dd>
            </div>
            <div className={fact}>
              <dt className={factLabel}><FileText size={13} aria-hidden="true" /> Quotations</dt>
              <dd className="mt-0.5 font-semibold">{e.quotations.length === 0 ? "None yet" : `${e.quotations.length} version${e.quotations.length === 1 ? "" : "s"}`}</dd>
              {e.quotations[0] && <dd className="text-xs capitalize text-muted">Latest: {e.quotations[0].status.replace(/_/g, " ")}</dd>}
            </div>
          </dl>
        </div>

        <div className="space-y-3 p-5">
          {e.status === "info_requested" && e.info_request && (
            <div className="rounded-md border border-line border-l-4 border-l-gold bg-ivory/50 p-3 text-sm" role="note">
              <p className="font-semibold">Waiting for the client{e.reviewed_at && ` since ${formatDateTime(e.reviewed_at)}`}. You asked:</p>
              <p className="mt-1 whitespace-pre-line">{e.info_request}</p>
            </div>
          )}
          {e.status === "declined" && e.decline_reason && (
            <div className="rounded-md border border-line border-l-4 border-l-burgundy bg-ivory/50 p-3 text-sm" role="note">
              <p className="font-semibold">Declined. The client was told:</p>
              <p className="mt-1 whitespace-pre-line">{e.decline_reason}</p>
            </div>
          )}
          {open && eventPassed && (
            <p role="note" className="rounded-md border border-line border-l-4 border-l-burgundy bg-ivory/50 p-3 text-sm font-semibold">
              The event date has already passed. Check with the client or decline the enquiry.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {e.status === "new" && (
              <Button className="inline-flex items-center gap-2" disabled={busy} onClick={() => move("in_review", "Review started.")}>
                <PlayCircle size={18} aria-hidden="true" /> Start review
              </Button>
            )}
            {e.status === "in_review" && (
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
              <button type="button" className={`${secondaryButton} sm:ml-auto`} disabled={busy} onClick={() => setDialog("decline")}>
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
                  <Link href={`/owner/quotations/${e.quotations[0].id}`} className="font-semibold text-burgundy underline">
                    Open the latest version
                  </Link>
                )}
              </p>
            )}
          </div>
          {e.reviewed_by && e.reviewed_at && (
            <p className="text-xs text-muted">Last handled by {e.reviewed_by}, {formatDateTime(e.reviewed_at)}</p>
          )}
          {error && <FormError message={error} />}
        </div>
      </header>

      <div className="grid items-start gap-5 2xl:grid-cols-[1fr_18rem]">
        {/* Main column */}
        <div className="min-w-0 space-y-5">
          <section className={card} aria-labelledby="req-h">
            <h2 id="req-h" className={h2}>What the client asked for</h2>
            {e.details ? (
              <blockquote className="whitespace-pre-line rounded-md border-l-4 border-gold bg-ivory/60 px-4 py-3 text-charcoal">
                {e.details}
              </blockquote>
            ) : (
              <EmptyNote>The client did not add any details.</EmptyNote>
            )}
          </section>

          <section className={card} aria-labelledby="pkg-h">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="pkg-h" className="font-display text-lg text-burgundy">{e.service_type} packages</h2>
              {e.budget && e.packages.length > 0 && (
                <p className="text-sm text-muted">
                  {fitting === 0 ? "None fit" : `${fitting} of ${e.packages.length} fit`} the budget of {formatLkr(Number(e.budget))}
                </p>
              )}
            </div>
            {e.packages.length === 0 ? (
              <EmptyNote>
                No active packages for this service.{" "}
                <Link href="/owner/packages" className="font-semibold text-burgundy underline">Add one</Link>
              </EmptyNote>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {e.packages.map((p) => (
                  <li
                    key={p.id}
                    className={`rounded-md border p-3 ${e.budget && p.within_budget ? "border-gold bg-gold/10" : "border-line"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold">{p.name}</p>
                      {e.budget && (p.within_budget
                        ? <span className="shrink-0 rounded-full bg-peach px-2 py-0.5 text-xs font-semibold">In budget</span>
                        : <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-muted">Over budget</span>)}
                    </div>
                    <p className="mt-1 text-sm">
                      <span className="font-display text-lg">{formatLkr(Number(p.base_price))}</span>
                      <span className="text-muted"> · {p.revision_limit} revision{p.revision_limit === 1 ? "" : "s"}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {e.quotations.length > 0 && (
            <section className={card} aria-labelledby="quote-h">
              <h2 id="quote-h" className={h2}>Quotations</h2>
              <ul className="divide-y divide-line">
                {e.quotations.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                    <Link href={`/owner/quotations/${q.id}`} className="font-semibold text-burgundy underline-offset-2 hover:underline">
                      Version {q.version}
                    </Link>
                    <span className="capitalize text-muted">{q.status.replace(/_/g, " ")}</span>
                    <span className="ml-auto">
                      <span className="font-semibold">{formatLkr(Number(q.total))}</span>
                      {q.expiry && <span className="text-muted"> · valid until {formatDay(q.expiry)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={card} aria-labelledby="note-h">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 id="note-h" className="font-display text-lg text-burgundy">Team note</h2>
              <p id="internal-note-hint" className="text-xs text-muted">Only the Lova team sees this</p>
            </div>
            <label htmlFor="internal-note" className="sr-only">Team note</label>
            <textarea
              id="internal-note"
              aria-describedby="internal-note-hint"
              rows={3}
              value={noteValue}
              onChange={(ev) => setNote(ev.target.value)}
              placeholder="E.g. Called on Monday, they may raise the budget."
              className={inputClass}
            />
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                className={secondaryButton}
                disabled={busy || note === null || note.trim() === e.internal_note}
                onClick={saveNote}
              >
                Save note
              </button>
            </div>
          </section>
        </div>

        {/* Side column (below the main column on smaller screens) */}
        <div className="grid min-w-0 gap-5 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 2xl:grid-cols-1">
          <section className={card} aria-labelledby="client-h">
            <h2 id="client-h" className={h2}>Client</h2>
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-burgundy font-display text-lg text-white">
                {e.client.name.charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold">{e.client.name}</p>
                <p className="text-xs capitalize text-muted">{e.client.type} · {e.client.loyalty_tier} tier</p>
              </div>
            </div>
            <p className="mt-3 text-sm">
              {e.other_enquiries === 0
                ? "First enquiry from this client."
                : `${e.other_enquiries} earlier enquir${e.other_enquiries === 1 ? "y" : "ies"} from this client.`}
            </p>
            {e.contact ? (
              <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm">
                {e.client.type === "company" && (
                  <li>{e.contact.name}{e.contact.position && <span className="text-muted">, {e.contact.position}</span>}</li>
                )}
                <li>
                  <a href={`mailto:${e.contact.email}`} className="inline-flex max-w-full items-center gap-1.5 text-burgundy underline-offset-2 hover:underline">
                    <Mail size={15} aria-hidden="true" className="shrink-0" /> <span className="truncate">{e.contact.email}</span>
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

          <section className={card} aria-labelledby="day-h">
            <h2 id="day-h" className={h2}>Other work that day</h2>
            {!e.event_date ? (
              <p className="text-sm text-muted">The client has not given a date yet.</p>
            ) : e.same_day_projects.length === 0 ? (
              <p className="flex items-start gap-2 text-sm">
                <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-gold" />
                Nothing else is running on {formatDay(e.event_date)}.
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {e.same_day_projects.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate">{p.title}</span>
                    <span className="shrink-0 capitalize text-muted">{p.stage}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${card} md:col-span-2 lg:col-span-1 xl:col-span-2 2xl:col-span-1`} aria-labelledby="hist-h">
            <h2 id="hist-h" className={h2}>History</h2>
            {e.history.length === 0 ? (
              <p className="text-sm text-muted">Nobody has acted on this enquiry yet.</p>
            ) : (
              <ol className="space-y-3 text-sm">
                {e.history.map((h, i) => (
                  <li key={i} className="relative border-l-2 border-gold pl-3">
                    <span className="font-semibold">{h.by}</span> {h.action.replace(/(?: (?:for|of|on))? enquiry #\d+:.*$/, "")}
                    <span className="block text-xs text-muted">{formatDateTime(h.at)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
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
