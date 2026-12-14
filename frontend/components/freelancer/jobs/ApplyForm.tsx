"use client";

import { useState } from "react";
import { BadgeCheck, ExternalLink } from "lucide-react";
import { Field, FormError, describe, inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { Button } from "@/components/ui/Button";
import { formatLkr } from "@/components/freelancer/format";
import { ApiError, apiPost } from "@/lib/api";
import type { Job, PortfolioOption } from "@/lib/types/jobs";
import { jobDates, rateRange } from "./format";

type Props = {
  job: Job;
  portfolio: PortfolioOption[];
  dayRate: number | null;
  maxCited: number;
  onApplied: (job: Job) => void;
  onCancel: () => void;
};

export default function ApplyForm({ job, portfolio, dayRate, maxCited, onApplied, onCancel }: Props) {
  const [rate, setRate] = useState(String(Math.round(dayRate ?? job.rate_max ?? job.rate)));
  const [cited, setCited] = useState<number[]>(() => portfolio.filter((p) => p.verified).slice(0, 2).map((p) => p.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const value = Number(rate);
  const overTop = job.rate_max != null && value > job.rate_max;
  const rateHint = overTop
    ? `Above the posted range (${rateRange(job)}). You can still apply, but a lower rate is more likely to be picked.`
    : `Posted range: ${rateRange(job)} a day.`;

  function toggle(id: number) {
    setCited((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < maxCited ? [...c, id] : c));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onApplied(await apiPost<Job>(`/freelancer/jobs/${job.open_role_id}/apply/`, { proposed_rate: rate, portfolio_items: cited }));
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const f = error?.fields ?? {};
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="rounded-md bg-ivory p-4 text-sm">
        <p className="font-semibold">{job.project_type ?? "Lova production"}</p>
        <p>{jobDates(job)}</p>
        {job.requirements && (
          <>
            <p className="mt-3 font-semibold">What you need</p>
            <p className="whitespace-pre-line">{job.requirements}</p>
          </>
        )}
        <p className="mt-3 text-muted">The client and project name are shared once you are booked.</p>
      </div>

      <FormError message={error && !f.proposed_rate && !f.portfolio_items ? error.message : undefined} />

      <Field id="apply-rate" label="Your day rate (LKR)" error={f.proposed_rate} hint={rateHint}>
        <input
          {...describe("apply-rate", f.proposed_rate, rateHint)}
          type="number"
          inputMode="numeric"
          min={1}
          step={500}
          value={rate}
          onChange={(e) => setRate(e.target.value)}
          className={`${inputClass} max-w-56`}
        />
      </Field>
      {value > 0 && job.days && job.days > 1 && (
        <p className="-mt-3 text-sm text-muted">About {formatLkr(value * job.days)} for {job.days} days.</p>
      )}

      <fieldset aria-describedby="cite-hint">
        <legend className="text-sm font-semibold">Work to show (up to {maxCited})</legend>
        <p id="cite-hint" className="mb-2 text-sm text-muted">
          Verified work helps the studio choose you. {cited.length} of {maxCited} chosen.
        </p>
        {f.portfolio_items && <p className="mb-2 text-sm font-semibold text-burgundy">{f.portfolio_items}</p>}
        {portfolio.length === 0 ? (
          <p className="text-sm text-muted">Your portfolio is empty. You can still apply, but adding work first helps.</p>
        ) : (
          <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {portfolio.map((p) => {
              const checked = cited.includes(p.id);
              const full = !checked && cited.length >= maxCited;
              return (
                <li key={p.id} className={`flex items-start gap-3 rounded-md border p-3 ${checked ? "border-burgundy bg-peach/10" : "border-line"}`}>
                  <input
                    id={`cite-${p.id}`}
                    type="checkbox"
                    checked={checked}
                    disabled={full}
                    onChange={() => toggle(p.id)}
                    className="mt-1 h-4 w-4 accent-burgundy"
                  />
                  <label htmlFor={`cite-${p.id}`} className="min-w-0 flex-1 text-sm">
                    <span className="flex items-center gap-1.5 font-semibold">
                      {p.role_on_item || "Portfolio item"}
                      {p.verified && <BadgeCheck size={15} className="text-gold" aria-label="Verified" />}
                    </span>
                    {p.tags && <span className="block text-muted">{p.tags.split(",").map((t) => t.trim()).join(" · ")}</span>}
                  </label>
                  <a
                    href={p.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded p-1 text-muted hover:text-burgundy focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
                    aria-label={`Open ${p.role_on_item || "portfolio item"} in a new tab`}
                  >
                    <ExternalLink size={16} aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>

      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button>
        <Button type="submit" disabled={busy || !(value > 0)}>{busy ? "Sending…" : "Send application"}</Button>
      </div>
    </form>
  );
}
