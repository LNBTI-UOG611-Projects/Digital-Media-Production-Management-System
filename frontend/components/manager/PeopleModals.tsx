"use client";
// Shared by Manager > Employees, Leave and Freelancers: profile edit (rate, notes, skills), licences with expiry warnings,
// deactivate/reactivate, and recording or changing leave with a live clash warning.

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/Form";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { FormModal } from "@/components/ui/FormModal";
import { Modal } from "@/components/ui/Modal";
import { apiDelete, apiPatch, apiPost } from "@/lib/apiClient";
import { fmtDateYear, fmtRange } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";

export type Skill = { name: string; level: number; verified: boolean };
export type Licence = { id: number; name: string; expiry_date: string | null; expired: boolean; expiring: boolean; state: string; days_left: number | null };
export type Clash = { project: string; role: string; from_time: string; to_time: string };
export type LeaveRow = { id: number; from_date: string; to_date: string; status: string; reason?: string };
type PeopleKind = "employees" | "freelancers";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" });

/** Edit day rate, notes and skills (levels 1-5, verified or not). `id` is the employee's user id or the freelancer's profile id. */
export function ProfileModal({ kind, id, name, initial, onClose, onDone }: {
  kind: PeopleKind; id: number; name: string; initial: { day_rate: string | null; notes: string; skills: Skill[] }; onClose: () => void; onDone: () => void;
}) {
  const [rate, setRate] = useState(initial.day_rate ?? "");
  const [notes, setNotes] = useState(initial.notes);
  const [skills, setSkills] = useState<Skill[]>(initial.skills);
  const act = useAction();
  const guard = useConfirmedSubmit();
  const set = (i: number, patch: Partial<Skill>) => setSkills((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const err = (k: string) => act.fields[k]?.join(" ");
  const general = Object.keys(act.fields).length ? act.fields.detail?.join(" ") : act.error;

  async function save() {
    const body = { day_rate: rate, notes, skills: skills.filter((s) => s.name.trim()) };
    if (await act.run(() => apiPatch(`/manager/${kind}/${id}/`, body))) onDone();
  }

  return (
    <Modal title={`Edit ${name}`} onClose={onClose} wide>
      <div className="space-y-4">
        <FormError message={general} />
        <Field label="Day rate (LKR)" htmlFor="pf-rate" error={err("day_rate")}><Input id="pf-rate" type="number" rule="money" min={0} value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-charcoal">Skills</legend>
          {err("skills") && <p className="text-sm text-burgundy" role="alert">{err("skills")}</p>}
          {skills.length === 0 && <p className="text-sm text-muted">No skills yet.</p>}
          {skills.map((s, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor={`sk-${i}`}>Skill {i + 1}</label>
              <Input id={`sk-${i}`} rule="title" className="!w-56" placeholder="e.g. Photography" value={s.name} onChange={(e) => set(i, { name: e.target.value })} />
              <label className="sr-only" htmlFor={`sk-lv-${i}`}>Level of skill {i + 1}</label>
              <Select id={`sk-lv-${i}`} className="!w-28" value={s.level} onChange={(e) => set(i, { level: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((n) => (<option key={n} value={n}>Level {n}</option>))}
              </Select>
              <label className="flex items-center gap-1 text-sm"><input type="checkbox" className="h-4 w-4 accent-burgundy" checked={s.verified} onChange={(e) => set(i, { verified: e.target.checked })} /> Verified</label>
              <Btn small variant="ghost" onClick={() => setSkills((x) => x.filter((_, j) => j !== i))} aria-label={`Remove skill ${s.name || i + 1}`}>Remove</Btn>
            </div>
          ))}
          <Btn small variant="outline" onClick={() => setSkills((s) => [...s, { name: "", level: 3, verified: false }])}>Add skill</Btn>
        </fieldset>
        <Field label="Notes (only managers and the owner see these)" htmlFor="pf-notes" error={err("notes")}><Textarea id="pf-notes" rule="text" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn onClick={(e) => guard.request(e.currentTarget, null, save)} disabled={act.busy}>{act.busy ? "Saving…" : "Save"}</Btn></div>
      </div>
      {guard.modal}
    </Modal>
  );
}

const stateBadge = (l: Licence) =>
  l.state === "expired" ? <Badge tone="bad">Expired</Badge>
    : l.state === "expiring" ? <Badge tone="warn">Expires in {l.days_left} day{l.days_left === 1 ? "" : "s"}</Badge>
      : l.state === "no_expiry" ? <Badge>No expiry</Badge> : <Badge tone="good">Valid</Badge>;

/** Licences (drone and so on): add, renew, remove, with expiry warnings. `userId` is the person's user id. */
export function LicencesSection({ userId, licences, warnings, onChange }: { userId: number; licences: Licence[]; warnings: string[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [renewing, setRenewing] = useState<Licence | null>(null);
  const [removing, setRemoving] = useState<Licence | null>(null);
  const act = useAction();
  async function remove() {
    if (removing && (await act.run(() => apiDelete(`/manager/licences/${removing.id}/`)))) { setRemoving(null); onChange(); }
  }
  return (
    <section aria-label="Licences" className="space-y-2">
      <div className="flex items-center justify-between gap-2"><h3 className="font-display text-lg">Licences</h3><Btn small variant="outline" onClick={() => setAdding(true)}>Add licence</Btn></div>
      {warnings.length > 0 && (
        <ul className="rounded-lg bg-peach/40 px-3 py-2 text-sm text-burgundy" role="status">{warnings.map((w, i) => (<li key={i}>{w}</li>))}</ul>
      )}
      {licences.length === 0 ? <p className="text-sm text-muted">None.</p> : (
        <ul className="space-y-1 text-sm">
          {licences.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{l.name}: {l.expiry_date ? fmtDateYear(l.expiry_date) : "no expiry"} {stateBadge(l)}</span>
              <span className="flex gap-1">
                <Btn small variant="ghost" onClick={() => setRenewing(l)}>Renew</Btn>
                <Btn small variant="ghost" onClick={() => { act.clear(); setRemoving(l); }}>Remove</Btn>
              </span>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <FormModal title="Add licence" submitLabel="Add" confirm={{ title: "Add this licence?", message: <p>You are reminded before it expires.</p>, confirmLabel: "Add licence" }} fields={[
          { name: "name", label: "Licence", required: true, placeholder: "e.g. Drone Pilot Licence" },
          { name: "expiry_date", label: "Expires on", type: "date", required: true, min: today() },
        ]} onSubmit={(v) => apiPost("/manager/licences/", { ...v, user: userId })} onDone={() => { setAdding(false); onChange(); }} onClose={() => setAdding(false)} />
      )}
      {renewing && (
        <FormModal title={`Renew ${renewing.name}`} submitLabel="Save" initial={{ name: renewing.name, expiry_date: renewing.expiry_date ?? "" }} fields={[
          { name: "name", label: "Licence", required: true },
          { name: "expiry_date", label: "New expiry date", type: "date", required: true, min: today() },
        ]} onSubmit={(v) => apiPatch(`/manager/licences/${renewing.id}/`, v)} onDone={() => { setRenewing(null); onChange(); }} onClose={() => setRenewing(null)} />
      )}
      {removing && (
        <ConfirmModal title={`Remove ${removing.name}?`} confirmLabel="Remove" busy={act.busy} error={act.error} onConfirm={remove} onClose={() => setRemoving(null)}>
          Refused if this person is booked on drone work that needs it.
        </ConfirmModal>
      )}
    </section>
  );
}

/** Deactivate (with a reason; refused while they have upcoming jobs) or reactivate. */
export function ActiveToggle({ kind, id, name, status, onDone }: { kind: PeopleKind; id: number; name: string; status: string; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const act = useAction();
  async function run(reason: string) {
    const verb = status === "active" ? "deactivate" : "reactivate";
    if (await act.run(() => apiPost(`/manager/${kind}/${id}/${verb}/`, verb === "deactivate" ? { reason } : {}))) { setAsking(false); onDone(); }
  }
  if (status !== "active" && status !== "inactive") return null; // suspended / blacklisted: handled by the tier controls
  return (<>
    <Btn variant={status === "active" ? "ghost" : "outline"} onClick={() => { act.clear(); setAsking(true); }}>{status === "active" ? "Deactivate" : "Reactivate"}</Btn>
    {asking && (status === "active" ? (
      <ConfirmModal title={`Deactivate ${name}?`} confirmLabel="Deactivate" busy={act.busy} error={act.error} reason={{ label: "Reason (kept in the activity log)" }} onConfirm={run} onClose={() => setAsking(false)}>
        They will not be able to sign in or be booked. Anyone with upcoming jobs must be replaced on them first.
      </ConfirmModal>
    ) : (
      <ConfirmModal title={`Reactivate ${name}?`} confirmLabel="Reactivate" busy={act.busy} error={act.error} onConfirm={() => run("")} onClose={() => setAsking(false)}>
        They can sign in and be booked again.
      </ConfirmModal>
    ))}
  </>);
}

/** Record leave for an employee (it is approved straight away) or change approved leave. Warns about jobs on those days. */
export function LeaveModal({ employees, employeeId, leave, onClose, onDone }: {
  employees?: { id: number; name: string }[]; employeeId?: number; leave?: LeaveRow; onClose: () => void; onDone: (conflicts: Clash[], id: number) => void;
}) {
  const [f, setF] = useState({ employee: employeeId ? String(employeeId) : "", from_date: leave?.from_date ?? "", to_date: leave?.to_date ?? "", reason: leave?.reason ?? "" });
  const act = useAction();
  const guard = useConfirmedSubmit();
  const ready = f.employee && f.from_date && f.to_date && f.to_date >= f.from_date;
  const clash = useApi<{ conflicts: Clash[] }>(ready ? `/manager/leave/clashes/?employee=${f.employee}&from_date=${f.from_date}&to_date=${f.to_date}` : null);
  const err = (k: string) => act.fields[k]?.join(" ");
  const general = Object.keys(act.fields).length ? [...(act.fields.detail ?? []), ...(act.fields.employee ?? [])].join(" ") || undefined : act.error;

  async function save() {
    const body = leave ? { from_date: f.from_date, to_date: f.to_date, reason: f.reason } : f;
    const out = await act.run(() => (leave ? apiPatch<{ id: number; conflicts: Clash[] }>(`/manager/leave/${leave.id}/`, body) : apiPost<{ id: number; conflicts: Clash[] }>("/manager/leave/", body)));
    if (out) onDone(out.conflicts ?? [], out.id);
  }

  const conflicts = clash.data?.conflicts ?? [];
  return (
    <Modal title={leave ? "Change leave" : "Record leave"} onClose={onClose}>
      <div className="space-y-3">
        <FormError message={general} />
        {!leave && !employeeId && (
          <Field label="Employee" htmlFor="lv-emp">
            <Select id="lv-emp" value={f.employee} onChange={(e) => setF({ ...f, employee: e.target.value })}>
              <option value="">Choose…</option>
              {(employees ?? []).map((e) => (<option key={e.id} value={e.id}>{e.name}</option>))}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="First day" htmlFor="lv-from" error={err("from_date")}><Input id="lv-from" type="date" value={f.from_date} onChange={(e) => setF({ ...f, from_date: e.target.value })} /></Field>
          <Field label="Last day" htmlFor="lv-to" error={err("to_date")}><Input id="lv-to" type="date" min={f.from_date || undefined} value={f.to_date} onChange={(e) => setF({ ...f, to_date: e.target.value })} /></Field>
        </div>
        <Field label="Reason (optional)" htmlFor="lv-why" error={err("reason")}><Input id="lv-why" rule="text" placeholder="e.g. Annual leave" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        {conflicts.length > 0 && (
          <div className="rounded-lg bg-peach/40 px-3 py-2 text-sm text-burgundy" role="alert">
            <p className="font-semibold">Booked on work during these dates. You can still save, but replace them on these jobs:</p>
            <ul>{conflicts.map((c, i) => (<li key={i}>{c.project} · {c.role} · {fmtRange(c.from_time, c.to_time)}</li>))}</ul>
          </div>
        )}
        {!leave && <p className="text-xs text-muted">Leave you record is approved straight away, and the employee is told.</p>}
        <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn onClick={(e) => guard.request(e.currentTarget, leave ? null : {
          title: "Record this leave?",
          message: <p>{employees?.find((x) => String(x.id) === f.employee)?.name ?? "The employee"} is on leave from {f.from_date} to {f.to_date}. It is approved straight away and they are told.{conflicts.length ? ` They are still booked on ${conflicts.length} job${conflicts.length === 1 ? "" : "s"} in these dates.` : ""}</p>,
          confirmLabel: "Record leave",
        }, save)} disabled={act.busy || !ready}>{act.busy ? "Saving…" : conflicts.length ? "Save anyway" : "Save"}</Btn></div>
      </div>
      {guard.modal}
    </Modal>
  );
}

/** Cancel approved leave, with a reason the employee sees. */
export function CancelLeaveModal({ leave, onClose, onDone }: { leave: LeaveRow; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  return (
    <ConfirmModal title="Cancel this leave?" confirmLabel="Cancel leave" busy={act.busy} error={act.error} reason={{ label: "Reason (sent to the employee)" }}
      onConfirm={async (reason) => { if (await act.run(() => apiPost(`/manager/leave/${leave.id}/cancel/`, { reason }))) onDone(); }} onClose={onClose}>
      {fmtDateYear(leave.from_date)} to {fmtDateYear(leave.to_date)}.
    </ConfirmModal>
  );
}
