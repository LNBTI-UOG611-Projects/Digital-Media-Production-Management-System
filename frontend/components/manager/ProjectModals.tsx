"use client";
// Edit / cancel dialogs for a project and its roles, crew, tasks and call sheets (Manager > Projects > a project).
// Each dialog calls the API itself and then calls onDone() so the page can reload.

import { useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/Form";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Modal } from "@/components/ui/Modal";
import { apiDelete, apiPatch, apiPost } from "@/lib/apiClient";
import { fmtRange, toInputDateTime } from "@/lib/format";
import type { ProjectDetailData, ProjectRoleRow, ProjectTask, RoleAssignment } from "@/lib/managerTypes";
import { useAction } from "@/lib/useApiClient";

type Done = { onClose: () => void; onDone: () => void };
const first = (fields: Record<string, string[]>, name: string) => fields[name]?.[0];

function Actions({ onClose, busy, disabled, label }: { onClose: () => void; busy: boolean; disabled?: boolean; label: string }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
      <Btn type="submit" disabled={busy || disabled}>{busy ? "Saving…" : label}</Btn>
    </div>
  );
}

/** Shown when the server says a change would book someone twice. The reason is saved in the activity log. */
function OverrideReason({ show, value, onChange }: { show: boolean; value: string; onChange: (v: string) => void }) {
  if (!show) return null;
  return (
    <div className="rounded-xl border border-peach bg-peach/20 p-3">
      <Field label="Why book them twice?" htmlFor="override" hint="Only a double booking can be overridden. The reason is saved in the activity log.">
        <Input id="override" rule="text" value={value} onChange={(e) => onChange(e.target.value)} />
      </Field>
    </div>
  );
}

// ------------------------------------------------------------------ project

export function EditProjectModal({ project, onClose, onDone }: Done & { project: ProjectDetailData }) {
  const [form, setForm] = useState({
    title: project.title, start_date: project.start_date ?? "", end_date: project.end_date ?? "", location: project.location,
    budget: project.budget ?? "", is_large: project.is_large, notes: project.notes,
  });
  const act = useAction();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (await act.run(() => apiPatch(`/manager/projects/${project.id}/`, form))) onDone();
  }

  return (
    <Modal title="Edit project details" onClose={onClose} wide>
      <form className="space-y-4" onSubmit={save}>
        <FormError message={act.error} />
        <Field label="Title" htmlFor="p-title" error={first(act.fields, "title")}><Input id="p-title" rule="title" value={form.title} onChange={set("title")} required /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date" htmlFor="p-start" error={first(act.fields, "start_date")}><Input id="p-start" type="date" value={form.start_date} onChange={set("start_date")} /></Field>
          <Field label="End date" htmlFor="p-end" error={first(act.fields, "end_date")}><Input id="p-end" type="date" value={form.end_date} onChange={set("end_date")} /></Field>
          <Field label="Location" htmlFor="p-loc" error={first(act.fields, "location")}><Input id="p-loc" rule="title" value={form.location} onChange={set("location")} /></Field>
          <Field label="Budget (LKR)" htmlFor="p-budget" error={first(act.fields, "budget")}><Input id="p-budget" rule="money" type="number" min="0" step="0.01" value={form.budget} onChange={set("budget")} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.is_large} onChange={(e) => setForm({ ...form, is_large: e.target.checked })} className="h-4 w-4 accent-burgundy" />
          Large project (freelancers can be hired for photo and video roles)
        </label>
        {first(act.fields, "is_large") && <p role="alert" className="text-sm text-burgundy">{first(act.fields, "is_large")}</p>}
        <Field label="Notes" htmlFor="p-notes"><Textarea id="p-notes" rule="text" value={form.notes} onChange={set("notes")} /></Field>
        <p className="text-xs text-muted">Crew are told when the dates, location or title change.</p>
        <Actions onClose={onClose} busy={act.busy} disabled={!form.title.trim()} label="Save changes" />
      </form>
    </Modal>
  );
}

export function CancelProjectModal({ project, onClose, onDone }: Done & { project: ProjectDetailData }) {
  const [reason, setReason] = useState("");
  const act = useAction();
  const crew = project.crew.length;  // bookings, not people
  return (
    <ConfirmModal title={`Cancel ${project.title}?`} confirmLabel="Cancel project" busy={act.busy} error={act.error}
      confirmDisabled={reason.trim().length < 3} onClose={onClose}
      onConfirm={async () => { if (await act.run(() => apiPost(`/manager/projects/${project.id}/cancel/`, { reason }))) onDone(); }}>
      <p>The project is archived and can no longer be changed.</p>
      <ul className="list-disc space-y-1 pl-5 text-muted">
        <li>{crew === 0 ? "Nobody is booked yet." : `${crew} crew booking${crew === 1 ? "" : "s"} will be cancelled and the people told.`}</li>
        <li>Reserved equipment and future studio time are released.</li>
        <li>The client&apos;s contacts are told. Invoices are not changed.</li>
      </ul>
      <Field label="Reason (required)" htmlFor="cancel-reason" hint="Sent to the crew and client, and saved in the activity log.">
        <Textarea id="cancel-reason" rule="text" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ConfirmModal>
  );
}

// ------------------------------------------------------------------ roles

/** Add a role (role omitted) or edit one. */
export function RoleModal({ projectId, role, onClose, onDone }: Done & { projectId: number; role?: ProjectRoleRow }) {
  const [form, setForm] = useState({
    role_type: role?.role_type ?? "", count: String(role?.count ?? 1), rate: role?.rate ?? "",
    date: role?.date ?? "", start_time: role?.start_time ?? "", end_time: role?.end_time ?? "",
  });
  const [reason, setReason] = useState("");
  const act = useAction();
  const guard = useConfirmedSubmit();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const crew = role?.assignments.length ?? 0;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    guard.request(e.currentTarget, role ? null : {
      title: `Add ${form.count} × ${form.role_type.trim()}?`,
      message: <p>The role is added to the project with nobody assigned yet.</p>,
      confirmLabel: "Add role",
    }, save);
  }

  async function save() {
    const body = { ...form, count: Number(form.count), ...(reason.trim() ? { override_reason: reason.trim() } : {}) };
    const ok = await act.run(() => (role ? apiPatch(`/manager/roles/${role.id}/`, body) : apiPost(`/manager/projects/${projectId}/roles/`, body)));
    if (ok !== null) onDone();
  }

  return (
    <Modal title={role ? `Edit role: ${role.role_type}` : "Add a role"} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <FormError message={act.error} />
        <Field label="Role" htmlFor="r-type" error={first(act.fields, "role_type")} hint="Voice-over and presenting roles are for employees only.">
          <Input id="r-type" rule="title" placeholder="e.g. Videographer" value={form.role_type} onChange={set("role_type")} required />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="People needed" htmlFor="r-count" error={first(act.fields, "count")}><Input id="r-count" rule="wholeNumber" type="number" min="1" max="50" value={form.count} onChange={set("count")} /></Field>
          <Field label="Rate (LKR)" htmlFor="r-rate" error={first(act.fields, "rate")}><Input id="r-rate" rule="money" type="number" min="0" step="0.01" value={form.rate} onChange={set("rate")} /></Field>
        </div>
        <Field label="Date" htmlFor="r-date" error={first(act.fields, "date")} hint="Leave empty to cover all the project's dates.">
          <Input id="r-date" type="date" value={form.date} onChange={set("date")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start time" htmlFor="r-start" hint="Default 9:00 am" error={first(act.fields, "start_time")}><Input id="r-start" type="time" value={form.start_time} onChange={set("start_time")} /></Field>
          <Field label="End time" htmlFor="r-end" hint="Default 5:00 pm" error={first(act.fields, "end_time")}><Input id="r-end" type="time" value={form.end_time} onChange={set("end_time")} /></Field>
        </div>
        {crew > 0 && <p className="text-xs text-muted">Changing the type, date or times checks the rules again for the {crew} person{crew === 1 ? "" : "s"} on this role, moves their booking to the new time and tells them.</p>}
        <OverrideReason show={Boolean(act.fields.override_reason)} value={reason} onChange={setReason} />
        <Actions onClose={onClose} busy={act.busy} disabled={!form.role_type.trim()} label={role ? "Save role" : "Add role"} />
      </form>
      {guard.modal}
    </Modal>
  );
}

export function RemoveRoleModal({ role, onClose, onDone }: Done & { role: ProjectRoleRow }) {
  const act = useAction();
  const names = role.assignments.map((a) => a.name);
  const [unassign, setUnassign] = useState(false);
  return (
    <ConfirmModal title={`Remove ${role.role_type}?`} confirmLabel={names.length ? "Unassign and remove" : "Remove role"} busy={act.busy} error={act.error}
      confirmDisabled={names.length > 0 && !unassign} onClose={onClose}
      onConfirm={async () => { if (await act.run(() => apiDelete(`/manager/roles/${role.id}/${names.length ? "?unassign=true" : ""}`)) !== null) onDone(); }}>
      {names.length === 0 ? (
        <p>This role has nobody on it.</p>
      ) : (
        <>
          <p><span className="font-semibold">{names.join(", ")}</span> {names.length === 1 ? "is" : "are"} assigned to this role.</p>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={unassign} onChange={(e) => setUnassign(e.target.checked)} className="mt-0.5 h-4 w-4 accent-burgundy" />
            Unassign {names.length === 1 ? "them" : "all of them"} and tell them the role was removed
          </label>
        </>
      )}
      <p className="text-xs text-muted">A role with booking history is kept in the records but hidden from the project.</p>
    </ConfirmModal>
  );
}

// ------------------------------------------------------------------ crew

export function EditAssignmentModal({ assignment, roleType, onClose, onDone }: Done & { assignment: RoleAssignment; roleType: string }) {
  const [form, setForm] = useState({
    from_time: toInputDateTime(assignment.from_time), to_time: toInputDateTime(assignment.to_time), rate: assignment.rate ?? "", notes: assignment.notes,
  });
  const [reason, setReason] = useState("");
  const act = useAction();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { ...form, ...(reason.trim() ? { override_reason: reason.trim() } : {}) };
    if (await act.run(() => apiPatch(`/manager/assignments/${assignment.id}/`, body))) onDone();
  }

  return (
    <Modal title={`Edit booking: ${assignment.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={save}>
        <p className="text-sm text-muted">{roleType} · now {fmtRange(assignment.from_time, assignment.to_time)}</p>
        <FormError message={act.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From" htmlFor="a-from" error={first(act.fields, "from_time")}><Input id="a-from" type="datetime-local" value={form.from_time} onChange={set("from_time")} /></Field>
          <Field label="To" htmlFor="a-to" error={first(act.fields, "to_time")}><Input id="a-to" type="datetime-local" value={form.to_time} onChange={set("to_time")} /></Field>
        </div>
        <Field label="Agreed rate (LKR)" htmlFor="a-rate" error={first(act.fields, "rate")}><Input id="a-rate" rule="money" type="number" min="0" step="0.01" value={form.rate} onChange={set("rate")} /></Field>
        <Field label="Notes for this person" htmlFor="a-notes"><Textarea id="a-notes" rule="text" value={form.notes} onChange={set("notes")} /></Field>
        <p className="text-xs text-muted">Leave, suspension, role type and freelancer rules are checked again. {assignment.name} is told about the change.</p>
        <OverrideReason show={Boolean(act.fields.override_reason)} value={reason} onChange={setReason} />
        <Actions onClose={onClose} busy={act.busy} label="Save booking" />
      </form>
    </Modal>
  );
}

export function UnassignModal({ assignment, roleType, onClose, onDone }: Done & { assignment: RoleAssignment; roleType: string }) {
  const [reason, setReason] = useState("");
  const act = useAction();
  return (
    <ConfirmModal title={`Unassign ${assignment.name}?`} confirmLabel="Unassign" busy={act.busy} error={act.error} onClose={onClose}
      onConfirm={async () => { if (await act.run(() => apiPatch(`/manager/assignments/${assignment.id}/`, { status: "cancelled", reason }))) onDone(); }}>
      <p>{assignment.name} will be taken off {roleType} ({fmtRange(assignment.from_time, assignment.to_time)}) and told.</p>
      <Field label="Reason (optional, sent to them)" htmlFor="unassign-reason"><Input id="unassign-reason" rule="text" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </ConfirmModal>
  );
}

// ------------------------------------------------------------------ tasks and call sheets

export function TaskModal({ task, crew, onClose, onDone }: Done & { task: ProjectTask; crew: ProjectDetailData["crew"] }) {
  const [form, setForm] = useState({ title: task.title, due_date: task.due_date ?? "", status: task.status, assignment: task.assignment_id ? String(task.assignment_id) : "" });
  const act = useAction();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (await act.run(() => apiPatch(`/manager/tasks/${task.id}/`, { ...form, assignment: form.assignment ? Number(form.assignment) : null }))) onDone();
  }

  return (
    <Modal title="Edit task" onClose={onClose}>
      <form className="space-y-4" onSubmit={save}>
        <FormError message={act.error} />
        <Field label="Title" htmlFor="t-title" error={first(act.fields, "title")}><Input id="t-title" rule="title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></Field>
        <Field label="Assignee" htmlFor="t-who" error={first(act.fields, "assignment")} hint={crew.length === 0 ? "Assign crew to the project first." : "They are told about the task."}>
          <Select id="t-who" value={form.assignment} onChange={(e) => setForm({ ...form, assignment: e.target.value })}>
            <option value="">Nobody yet</option>
            {crew.map((c) => (<option key={c.assignment_id} value={c.assignment_id}>{c.name} ({c.role_type})</option>))}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Deadline" htmlFor="t-due" error={first(act.fields, "due_date")}><Input id="t-due" type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
          <Field label="Status" htmlFor="t-status">
            <Select id="t-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectTask["status"] })}>
              <option value="todo">To do</option><option value="in_progress">In progress</option><option value="done">Done</option>
            </Select>
          </Field>
        </div>
        <Actions onClose={onClose} busy={act.busy} disabled={!form.title.trim()} label="Save task" />
      </form>
    </Modal>
  );
}

export function CallSheetModal({ sheet, crewCount, onClose, onDone }: Done & { sheet: ProjectDetailData["call_sheets"][number]; crewCount: number }) {
  const [form, setForm] = useState({ call_time: toInputDateTime(sheet.call_time), notes: sheet.notes });
  const [tell, setTell] = useState(true);
  const act = useAction();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (await act.run(() => apiPatch(`/manager/call-sheets/${sheet.id}/`, { ...form, notify: tell && crewCount > 0 }))) onDone();
  }

  return (
    <Modal title="Edit call sheet" onClose={onClose}>
      <form className="space-y-4" onSubmit={save}>
        <FormError message={act.error} />
        <Field label="Call time" htmlFor="c-time" error={first(act.fields, "call_time")}><Input id="c-time" type="datetime-local" value={form.call_time} onChange={(e) => setForm({ ...form, call_time: e.target.value })} required /></Field>
        <Field label="Notes (location, who to meet)" htmlFor="c-notes"><Textarea id="c-notes" rule="text" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        {crewCount > 0 ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} className="h-4 w-4 accent-burgundy" />
            Tell the {crewCount} crew member{crewCount === 1 ? "" : "s"} about this change now
          </label>
        ) : (<p className="text-xs text-muted">Nobody is assigned yet, so nobody will be told.</p>)}
        <Actions onClose={onClose} busy={act.busy} disabled={!form.call_time} label="Save call sheet" />
      </form>
    </Modal>
  );
}
