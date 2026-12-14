"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Field, FormError, Input } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { apiPost } from "@/lib/apiClient";
import { fmtRange, money, titleCase } from "@/lib/format";
import type { CandidatesData } from "@/lib/managerTypes";
import { useAction, useApi } from "@/lib/useApiClient";

/**
 * Pick a person for one project role. Shows who is free, who is booked and who is on leave.
 * With `replace`, the chosen person takes over that booking in one step (the current person is unassigned and told).
 */
export default function AssignModal({ roleId, replace, onClose, onDone }: {
  roleId: number; replace?: { assignmentId: number; userId: number; name: string }; onClose: () => void; onDone: () => void;
}) {
  const { data, error, loading } = useApi<CandidatesData>(`/manager/roles/${roleId}/candidates/`);
  const [overrideFor, setOverrideFor] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [why, setWhy] = useState("");
  const act = useAction();
  const guard = useConfirmedSubmit();
  const people = data?.results.filter((c) => c.user_id !== replace?.userId) ?? [];

  async function assign(userId: number, withReason: boolean) {
    const extra = withReason ? { override_reason: reason } : {};
    const out = await act.run(() => replace
      ? apiPost(`/manager/assignments/${replace.assignmentId}/replace/`, { user: userId, reason: why, ...extra })
      : apiPost("/manager/assignments/", { project_role: roleId, user: userId, ...extra }));
    if (out) onDone();
  }

  const verb = replace ? "Choose" : "Assign";
  /** Check the reason fields, then ask before booking the person. */
  const ask = (from: Element, userId: number, name: string, withReason: boolean) => guard.request(from, {
    title: replace ? `Replace ${replace.name} with ${name}?` : `Assign ${name}?`,
    message: <p>{name} is booked for {data?.role.role_type} on {data?.role.project}{data ? ` (${fmtRange(data.from_time, data.to_time)})` : ""} and is told straight away.{withReason ? " They are already booked at this time, so this is a double booking." : ""}</p>,
    confirmLabel: replace ? "Replace" : "Assign",
  }, () => assign(userId, withReason));
  return (
    <Modal title={data ? `${replace ? `Replace ${replace.name}` : "Assign"}: ${data.role.role_type}` : "Assign crew"} onClose={onClose} wide>
      {loading && <Loading label="Finding people…" />}
      {error && <ErrorBox message={error} />}
      {data && (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            {data.role.project} · {fmtRange(data.from_time, data.to_time)}
            {!data.freelancers_allowed && " · Freelancers are not allowed for this role"}
          </p>
          {replace && (
            <Field label={`Why is ${replace.name} being replaced? (optional, sent to them)`} htmlFor="replace-why">
              <Input id="replace-why" rule="text" value={why} onChange={(e) => setWhy(e.target.value)} />
            </Field>
          )}
          <FormError message={act.error} />
          {people.length === 0 && <Empty>Nobody {replace ? "else " : ""}is eligible for this role.</Empty>}
          <ul className="max-h-[55vh] space-y-2 overflow-y-auto">
            {people.map((c) => (
              <li key={c.user_id} className={`rounded-xl border p-3 ${c.blocked ? "border-line bg-ivory opacity-70" : "border-line"}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-charcoal">
                      {c.name} <span className="font-normal text-muted">· {titleCase(c.kind)}{c.tier ? ` (${c.tier})` : ""}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {c.skill ? `${c.skill}: ${c.skill_level ? `level ${c.skill_level}${c.skill_verified ? " verified" : ""}` : "not listed"}` : "No specific skill needed"}
                      {c.rating !== null && ` · Rating ${c.rating}/5`}
                      {c.day_rate && ` · ${money(c.day_rate)} a day`}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {c.available && <Badge tone="good">Available</Badge>}
                      {c.issues.map((i) => (<Badge key={i} tone={c.blocked && !i.startsWith("Already") ? "bad" : "warn"}>{i}</Badge>))}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-bold text-burgundy" title="Match score">{c.score}%</span>
                    {c.available && <Btn small onClick={(e) => ask(e.currentTarget, c.user_id, c.name, false)} disabled={act.busy}>{verb}</Btn>}
                    {!c.available && !c.blocked && <Btn small variant="outline" onClick={() => { setOverrideFor(c.user_id); act.clear(); }}>Book anyway</Btn>}
                  </div>
                </div>
                {overrideFor === c.user_id && (
                  <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
                    <div className="min-w-[14rem] flex-1">
                      <Field label="Why book this person twice?" htmlFor={`why-${c.user_id}`} hint="This reason is saved in the activity log.">
                        <Input id={`why-${c.user_id}`} rule="text" value={reason} onChange={(e) => setReason(e.target.value)} />
                      </Field>
                    </div>
                    <Btn small onClick={(e) => ask(e.currentTarget, c.user_id, c.name, true)} disabled={act.busy || reason.trim().length < 3}>Confirm double booking</Btn>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {guard.modal}
    </Modal>
  );
}
