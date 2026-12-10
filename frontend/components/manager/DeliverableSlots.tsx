"use client";
// Manager > Deliverables > "Deliverables by project": what each project must hand over, who edits it and by when.
// Create, edit (incl. the latest version's proof/final link), reassign the editor, delete if nothing was submitted.
// The final link field only opens once the project is paid.

import Link from "next/link";
import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Select } from "@/components/ui/Form";
import { FormModal, type FormFieldConfig, type FormValues } from "@/components/ui/FormModal";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { fmtDateYear, titleCase } from "@/lib/format";
import { useAction } from "@/lib/useApiClient";
import { useResource } from "@/lib/useResource";

type Slot = {
  id: number; project_id: number; project: string; project_stage: string; name: string; type: string; status: string; due_date: string | null;
  editor_id: number | null; editor: string | null; versions: number; can_delete: boolean; final_allowed: boolean;
  latest: { id: number; version_no: number; proof_link: string; final_link: string | null; link_status: string; visibility: string } | null;
};
type Data = { results: Slot[]; types: string[]; editors: { id: number; name: string }[]; projects: { id: number; title: string }[] };

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" });

export default function DeliverableSlots() {
  const [project, setProject] = useState("");
  const slots = useResource<Data>("deliverable-slots", { query: project ? `?project=${project}` : "" });
  const [form, setForm] = useState<{ slot?: Slot } | null>(null);
  const [reassigning, setReassigning] = useState<Slot | null>(null);
  const [deleting, setDeleting] = useState<Slot | null>(null);
  const act = useAction();
  const d = slots.data;

  function fields(slot?: Slot): FormFieldConfig[] {
    if (!d) return [];
    const editorOptions = [{ value: "", label: "Not assigned yet" }, ...d.editors.map((e) => ({ value: String(e.id), label: e.name }))];
    return [
      ...(slot ? [] : [{ name: "project", label: "Project", type: "select" as const, required: true, options: [{ value: "", label: "Choose…" }, ...d.projects.map((p) => ({ value: String(p.id), label: p.title }))] }]),
      { name: "name", label: "Title", required: true, placeholder: "e.g. 60-second brand film" },
      { name: "type", label: "Type", type: "select", required: true, half: true, options: d.types.map((t) => ({ value: t, label: titleCase(t) })) },
      { name: "due_date", label: "Due date", type: "date", half: true, min: today() },
      { name: "editor", label: "Editor (employees only)", type: "select", options: editorOptions },
      ...(slot?.latest ? [
        { name: "proof_link", label: `Proof link (v${slot.latest.version_no})`, required: true, placeholder: "https://" },
        ...(slot.final_allowed
          ? [{ name: "final_link", label: "Final link", placeholder: "https://", hint: "The client has paid, so the full-quality file can be shared." }]
          : []),
      ] : []),
    ];
  }

  function initial(slot?: Slot): FormValues {
    if (!slot) return { project, type: d?.types[0] ?? "video" };
    const v: FormValues = { name: slot.name, type: slot.type, due_date: slot.due_date ?? "", editor: slot.editor_id ? String(slot.editor_id) : "" };
    if (slot.latest) v.proof_link = slot.latest.proof_link;
    if (slot.latest && slot.final_allowed) v.final_link = slot.latest.final_link ?? "";
    return v;
  }

  async function remove() {
    if (deleting && (await act.run(() => slots.remove(deleting.id)))) setDeleting(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <label htmlFor="slot-project" className="sr-only">Project</label>
          <Select id="slot-project" className="!w-auto" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">All open projects</option>
            {d?.projects.map((p) => (<option key={p.id} value={p.id}>{p.title}</option>))}
          </Select>
        </div>
        <Btn onClick={() => setForm({})} disabled={!d}>Add deliverable</Btn>
      </div>
      {slots.error && <ErrorBox message={slots.error} onRetry={slots.reload} />}
      {!d && slots.loading && <Loading />}
      {d && (d.results.length === 0 ? <Empty>No deliverables yet.</Empty> : (
        <ul className="space-y-3">
          {d.results.map((s) => {
            const overdue = s.due_date && s.due_date < today() && s.status !== "approved";
            return (
              <li key={s.id} className="rounded-xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-charcoal">{s.name} <span className="font-normal text-muted">· {titleCase(s.type)}</span></p>
                    <p className="text-sm text-muted">
                      <Link href={`/manager/projects/${s.project_id}`} className="text-burgundy hover:underline">{s.project}</Link>
                      {" · "}{s.editor ?? <span className="text-burgundy">No editor</span>}
                      {" · "}{s.due_date ? `due ${fmtDateYear(s.due_date)}` : "no due date"}
                      {" · "}{s.versions} version{s.versions === 1 ? "" : "s"}
                    </p>
                    {s.latest && <p className="mt-1 text-xs">Latest proof: <a href={s.latest.proof_link} target="_blank" rel="noopener noreferrer" className="break-all text-burgundy hover:underline">{s.latest.proof_link}</a>
                      {s.latest.final_link ? <> · final: <a href={s.latest.final_link} target="_blank" rel="noopener noreferrer" className="break-all text-burgundy hover:underline">{s.latest.final_link}</a></> : s.final_allowed ? " · final link not added" : " · final link opens after payment"}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {overdue && <Badge tone="bad">Overdue</Badge>}
                    <Badge tone={statusTone(s.status)}>{titleCase(s.status)}</Badge>
                    <Btn small variant="ghost" onClick={() => setForm({ slot: s })}>Edit</Btn>
                    <Btn small variant="ghost" onClick={() => setReassigning(s)} disabled={s.status === "approved"}>Reassign</Btn>
                    <Btn small variant="ghost" onClick={() => { act.clear(); setDeleting(s); }} disabled={!s.can_delete} title={s.can_delete ? undefined : "Work has been submitted, so it is kept"}>Delete</Btn>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ))}

      {form && d && (
        <FormModal title={form.slot ? `Edit ${form.slot.name}` : "Add deliverable"} submitLabel={form.slot ? "Save" : "Add"} initial={initial(form.slot)} fields={fields(form.slot)}
          onSubmit={(v) => (form.slot ? slots.update(form.slot.id, v) : slots.create(v))} onDone={() => setForm(null)} onClose={() => setForm(null)} />
      )}
      {reassigning && d && (
        <FormModal title={`Reassign ${reassigning.name}`} submitLabel="Reassign" initial={{ editor: "" }}
          fields={[{ name: "editor", label: "New editor", type: "select", required: true, hint: reassigning.editor ? `Now: ${reassigning.editor}. Both are told.` : undefined,
            options: [{ value: "", label: "Choose…" }, ...d.editors.filter((e) => e.id !== reassigning.editor_id).map((e) => ({ value: String(e.id), label: e.name }))] }]}
          onSubmit={(v) => slots.action(reassigning.id, "reassign", v)} onDone={() => setReassigning(null)} onClose={() => setReassigning(null)} />
      )}
      {deleting && (
        <ConfirmModal title={`Delete ${deleting.name}?`} confirmLabel="Delete" busy={act.busy} error={act.error} onConfirm={remove} onClose={() => setDeleting(null)}>
          Nothing has been submitted for it yet{deleting.editor ? `; ${deleting.editor} will be told` : ""}.
        </ConfirmModal>
      )}
    </div>
  );
}

