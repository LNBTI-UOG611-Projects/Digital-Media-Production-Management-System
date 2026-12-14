"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Ban, PauseCircle, Star, UserCheck } from "lucide-react";
import { Field, FormError, describe, inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { formatDateTime, formatDay } from "@/components/owner/enquiries/format";
import MessageForm from "@/components/owner/enquiries/MessageForm";
import Modal from "@/components/shared/Modal";
import { PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPost } from "@/lib/api";
import type { FreelancerDetail as Detail, FreelancerTier } from "@/lib/types/freelancerAdmin";
import { useApi } from "@/lib/useApi";
import ReinstateForm from "./ReinstateForm";
import { TIER_NAME, TierPill } from "./TierPill";

type Dialog = "suspend" | "blacklist" | "reinstate" | null;

const WORKING: FreelancerTier[] = ["probation", "approved", "preferred"];
const card = "rounded-lg border border-line bg-white p-5";
const linkClass =
  "font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy";

export default function FreelancerDetail() {
  const { id } = useParams<{ id: string }>();
  const path = `/owner/freelancers/${id}/`;
  const data = useApi<Detail>(path);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (data.state.status === "loading") return <PageLoading label="Loading freelancer" />;
  if (data.state.status === "error") return <PageError error={data.state.error} onRetry={data.retry} />;
  const f = data.state.data;
  const blocked = f.tier === "suspended" || f.tier === "blacklisted";

  function applied(saved: Detail, message: string) {
    data.setData(() => saved);
    setDialog(null);
    setNotice(message);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/owner/freelancers" className={`inline-flex items-center gap-1.5 text-sm ${linkClass}`}>
        <ArrowLeft size={16} aria-hidden="true" /> Freelancers
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          {f.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={f.photo} alt="" className="h-16 w-16 rounded-full border border-line object-cover" />
          ) : (
            <span aria-hidden="true" className="flex h-16 w-16 items-center justify-center rounded-full bg-peach font-display text-2xl text-burgundy">
              {f.name.charAt(0).toUpperCase()}
            </span>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-3xl text-burgundy">{f.name}</h1>
              <TierPill tier={f.tier} />
            </div>
            <p className="text-muted">
              @{f.username} · {f.email}{f.phone && ` · ${f.phone}`} · joined {formatDay(f.joined)}
            </p>
          </div>
        </div>
        <Link href={`/owner/users/${f.user_id}`} className={`text-sm ${linkClass}`}>Account and sign-in</Link>
      </header>

      <div aria-live="polite">
        {notice && <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm">{notice}</p>}
      </div>

      {f.block && (
        <section className="rounded-lg border border-line border-l-4 border-l-burgundy bg-white p-5" aria-labelledby="block-h">
          <h2 id="block-h" className="font-display text-lg text-burgundy">
            {f.tier === "blacklisted" ? "Blacklisted" : "Suspended"} {formatDay(f.block.at)}{f.block.by && ` by ${f.block.by}`}
          </h2>
          <p className="mt-2 whitespace-pre-line text-sm">{f.block.reason || "No reason was recorded."}</p>
          <p className="mt-2 text-sm text-muted">
            {f.tier === "blacklisted"
              ? "They cannot apply for jobs, accept invitations or be booked. Their profile is read-only."
              : "They cannot apply for jobs or be booked until they are reinstated."}
          </p>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <section className={card} aria-labelledby="work-h">
            <h2 id="work-h" className="mb-4 font-display text-xl text-burgundy">Work</h2>
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <Stat label="Day rate" value={f.day_rate === null ? "Not set" : `LKR ${f.day_rate.toLocaleString("en-LK")}`} />
              <Stat label="Location" value={f.location || "Not given"} />
              <Stat label="Jobs done" value={`${f.jobs_done}`} />
              <Stat
                label="Average rating"
                value={f.rating === null ? "No ratings yet" : (
                  <span className="inline-flex items-center gap-1"><Star size={14} className="text-gold" aria-hidden="true" /> {f.rating.toFixed(1)} of 5</span>
                )}
              />
              <Stat label="Open applications" value={`${f.open_applications}`} />
              <Stat label="Pending invitations" value={`${f.pending_invitations}`} />
              <Stat label="Portfolio items" value={`${f.portfolio_items}`} />
            </dl>
            {f.skills.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2" aria-label="Skills">
                {f.skills.map((s) => (
                  <li key={s.name} className={`rounded-full border px-3 py-1 text-xs ${s.verified ? "border-burgundy bg-peach" : "border-line text-muted"}`}>
                    {s.name}{s.verified ? " (verified)" : ""}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={card} aria-labelledby="upcoming-h">
            <h2 id="upcoming-h" className="mb-3 font-display text-xl text-burgundy">Upcoming jobs</h2>
            {f.upcoming.length === 0 ? (
              <p className="text-sm text-muted">Not booked for anything coming up.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {f.upcoming.map((a) => (
                  <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span><span className="font-semibold">{a.project}</span> · {a.role}</span>
                    <span className="text-muted">{formatDateTime(a.from_time)}</span>
                  </li>
                ))}
                {f.upcoming_jobs > f.upcoming.length && (
                  <li className="py-2 text-muted">and {f.upcoming_jobs - f.upcoming.length} more</li>
                )}
              </ul>
            )}
          </section>

          <section className={card} aria-labelledby="history-h">
            <h2 id="history-h" className="mb-3 font-display text-xl text-burgundy">Tier history</h2>
            {f.history.length === 0 ? (
              <p className="text-sm text-muted">No changes yet.</p>
            ) : (
              <ol className="space-y-3 text-sm">
                {f.history.map((h) => (
                  <li key={h.id} className="border-l-2 border-gold pl-3">
                    <p>
                      <span className="font-semibold">{TIER_NAME[h.from_tier]} → {TIER_NAME[h.to_tier]}</span>
                      <span className="text-muted"> · {formatDateTime(h.at)}{h.changed_by && ` · ${h.changed_by}`}</span>
                    </p>
                    {h.reason && <p className="mt-0.5 whitespace-pre-line">{h.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="space-y-4" aria-label="Freelancer actions">
          {!blocked && (
            <section className={card} aria-labelledby="tier-h">
              <h2 id="tier-h" className="mb-2 font-display text-lg text-burgundy">
                {f.tier === "applicant" ? "Approve" : "Change tier"}
              </h2>
              <TierForm detail={f} onDone={(saved) => applied(saved, `${saved.name} is now ${TIER_NAME[saved.tier].toLowerCase()}.`)} />
            </section>
          )}

          <section className={card} aria-labelledby="standing-h">
            <h2 id="standing-h" className="mb-2 font-display text-lg text-burgundy">Standing</h2>
            {blocked ? (
              <>
                <p className="text-sm text-muted">Reinstating lets them apply for and take jobs again.</p>
                <Button className="mt-4 inline-flex w-full items-center justify-center gap-2" onClick={() => setDialog("reinstate")}>
                  <UserCheck size={18} aria-hidden="true" /> Reinstate
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm text-muted">
                  Suspend for a pause. Blacklist to bar them from working with Lova. Both can be undone.
                </p>
                {f.upcoming_jobs > 0 && (
                  <p className="mt-2 text-sm">They have {f.upcoming_jobs} upcoming job{f.upcoming_jobs === 1 ? "" : "s"}. Replace them on those first.</p>
                )}
              </>
            )}
            <div className="mt-4 flex flex-col gap-2">
              {f.tier !== "suspended" && f.tier !== "blacklisted" && (
                <button type="button" className={`${secondaryButton} justify-center`} onClick={() => setDialog("suspend")}>
                  <PauseCircle size={16} aria-hidden="true" /> Suspend
                </button>
              )}
              {f.tier !== "blacklisted" && (
                <button type="button" className={`${secondaryButton} justify-center`} onClick={() => setDialog("blacklist")}>
                  <Ban size={16} aria-hidden="true" /> Blacklist
                </button>
              )}
            </div>
          </section>
        </aside>
      </div>

      <Modal open={dialog === "suspend"} onClose={() => setDialog(null)} title={`Suspend ${f.name}?`}>
        {dialog === "suspend" && (
          <MessageForm<Detail>
            id="suspend-reason"
            field="reason"
            label="Reason"
            hint="Saved in their history and the audit log. They are told they are suspended, but not the reason."
            placeholder="E.g. Deliverables for the last two shoots were over a week late."
            submitLabel="Suspend"
            send={(reason) => apiPost<Detail>(`${path}suspend/`, { reason })}
            onDone={(saved) => applied(saved, `${saved.name} is suspended.`)}
            onCancel={() => setDialog(null)}
          />
        )}
      </Modal>

      <Modal open={dialog === "blacklist"} onClose={() => setDialog(null)} title={`Blacklist ${f.name}?`}>
        {dialog === "blacklist" && (
          <MessageForm<Detail>
            id="blacklist-reason"
            field="reason"
            label="Reason"
            hint={`Their open applications (${f.open_applications}) are turned down and pending invitations (${f.pending_invitations}) cancelled. Managers are told not to book them. You can reinstate them later.`}
            placeholder="E.g. Did not turn up to the Perera wedding and did not answer calls."
            submitLabel="Blacklist"
            send={(reason) => apiPost<Detail>(`${path}blacklist/`, { reason })}
            onDone={(saved) => applied(saved, `${saved.name} is blacklisted.`)}
            onCancel={() => setDialog(null)}
          />
        )}
      </Modal>

      <Modal open={dialog === "reinstate"} onClose={() => setDialog(null)} title={`Reinstate ${f.name}?`}>
        {dialog === "reinstate" && (
          <ReinstateForm
            freelancer={f}
            onCancel={() => setDialog(null)}
            onDone={(saved) => applied(saved, `${saved.name} is reinstated as ${TIER_NAME[saved.tier].toLowerCase()}.`)}
          />
        )}
      </Modal>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

function TierForm({ detail, onDone }: { detail: Detail; onDone: (saved: Detail) => void }) {
  const choices = WORKING.filter((t) => t !== detail.tier);
  const [tier, setTier] = useState<FreelancerTier>(detail.tier === "applicant" ? "probation" : choices[0]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await apiPost<Detail>(`/owner/freelancers/${detail.id}/tier/`, { tier, reason }));
      setReason("");
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const tierError = error?.fields.tier;
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <FormError message={error && !tierError ? error.message : undefined} />
      <Field id="new-tier" label="New tier" error={tierError}>
        <select {...describe("new-tier", tierError)} value={tier} onChange={(e) => setTier(e.target.value as FreelancerTier)} className={inputClass}>
          {choices.map((t) => <option key={t} value={t}>{TIER_NAME[t]}</option>)}
        </select>
      </Field>
      <Field id="tier-note" label="Note (optional)">
        <input id="tier-note" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} className={inputClass} />
      </Field>
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? "Saving…" : detail.tier === "applicant" ? "Approve" : "Change tier"}
      </Button>
    </form>
  );
}
