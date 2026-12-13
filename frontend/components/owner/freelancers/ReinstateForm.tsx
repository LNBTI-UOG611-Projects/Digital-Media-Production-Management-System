"use client";

import { useState } from "react";
import { Field, FormError, describe, inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPost } from "@/lib/api";
import type { FreelancerDetail, FreelancerTier, ManagedFreelancer } from "@/lib/types/freelancerAdmin";
import { TIER_NAME } from "./TierPill";

const TARGETS: FreelancerTier[] = ["applicant", "probation", "approved", "preferred"];

/** Lift a suspension or blacklisting. Used on the freelancer page and the blacklisted list. */
export default function ReinstateForm({ freelancer, onDone, onCancel }: {
  freelancer: ManagedFreelancer;
  onDone: (saved: FreelancerDetail) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [tier, setTier] = useState<FreelancerTier>(freelancer.block?.return_tier ?? "probation");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const reasonError = error?.fields.reason;
  const tierError = error?.fields.tier;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await apiPost<FreelancerDetail>(`/owner/freelancers/${freelancer.id}/reinstate/`, { reason, tier }));
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const reasonHint = "Saved in their history and the audit log.";
  const tierHint = freelancer.block
    ? `Before this they were ${TIER_NAME[freelancer.block.return_tier].toLowerCase()}.`
    : undefined;

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError message={error && !reasonError && !tierError ? error.message : undefined} />
      {freelancer.block && (
        <div className="rounded-md border border-line bg-ivory p-3 text-sm">
          <p className="font-semibold">Why they were {freelancer.tier}</p>
          <p className="mt-1 whitespace-pre-line">{freelancer.block.reason || "No reason was recorded."}</p>
        </div>
      )}
      <Field id="reinstate-tier" label="Reinstate as" error={tierError} hint={tierHint}>
        <select
          {...describe("reinstate-tier", tierError, tierHint)}
          value={tier}
          onChange={(e) => setTier(e.target.value as FreelancerTier)}
          className={inputClass}
        >
          {TARGETS.map((t) => <option key={t} value={t}>{TIER_NAME[t]}</option>)}
        </select>
      </Field>
      <Field id="reinstate-reason" label="Reason" error={reasonError} hint={reasonHint}>
        <textarea
          {...describe("reinstate-reason", reasonError, reasonHint)}
          rows={4}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="E.g. Spoke with them about the missed shoot; agreed to a second chance."
          maxLength={1000}
          required
          className={inputClass}
        />
      </Field>
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button>
        <Button type="submit" disabled={busy || !reason.trim()}>{busy ? "Reinstating…" : "Reinstate"}</Button>
      </div>
    </form>
  );
}
