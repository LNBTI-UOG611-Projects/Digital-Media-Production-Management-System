"use client";

import Link from "next/link";
import { useState } from "react";
import AssignModal from "@/components/manager/AssignModal";
import { InvoiceModal } from "@/components/manager/BillingModals";
import {
  CallSheetModal, CancelProjectModal, EditAssignmentModal, EditProjectModal, RemoveRoleModal, RoleModal, TaskModal, UnassignModal,
} from "@/components/manager/ProjectModals";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/Form";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { apiDelete, apiPatch, apiPost } from "@/lib/apiClient";
import { fmtDate, fmtDateTime, fmtRange, money, moneyExact, titleCase } from "@/lib/format";
import type { ProjectDetailData, ProjectRoleRow, ProjectTask, RoleAssignment } from "@/lib/managerTypes";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/useApiClient";

type Sheet = ProjectDetailData["call_sheets"][number];
type Dialog =
  | { kind: "edit" } | { kind: "cancel" } | { kind: "addRole" } | { kind: "invoice" }
  | { kind: "editRole" | "removeRole"; role: ProjectRoleRow }
  | { kind: "assign"; roleId: number }
  | { kind: "replace" | "editCrew" | "unassign"; role: ProjectRoleRow; a: RoleAssignment }
  | { kind: "task" | "deleteTask"; task: ProjectTask }
  | { kind: "sheet" | "deleteSheet" | "notifySheet"; sheet: Sheet };

const linkBtn = "text-burgundy hover:underline focus:outline-none focus-visible:underline";

export default function ProjectDetail({ id }: { id: string }) {
  const { data, error, reload } = useApi<ProjectDetailData>(`/manager/projects/${id}/`);
  const session = useSession();
  const act = useAction();
  const confirm = useAction();
  const guard = useConfirmedSubmit();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState("");
  const [waive, setWaive] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDue, setTaskDue] = useState("");
  const [taskWho, setTaskWho] = useState("");
  const [callTime, setCallTime] = useState("");
  const [callNotes, setCallNotes] = useState("");

  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Loading />;
  const d = data;
  const isOwner = session?.role === "owner";
  const needsWaiver = d.next_stage === "confirmed" && d.blockers.some((b) => b.includes("deposit"));
  const cancelled = d.stage === "cancelled";
  const people = new Set(d.crew.map((c) => c.user_id)).size;
  const liveTypes = d.invoices.filter((i) => i.status !== "cancelled").map((i) => i.type);

  const open = (next: Dialog) => { confirm.clear(); setNotice(""); setDialog(next); };
  const close = () => setDialog(null);
  const done = (message = "") => { setDialog(null); setNotice(message); reload(); };
  const run = async (fn: () => Promise<unknown>) => {
    setNotice("");
    const out = await act.run(async () => { await fn(); return true; });
    if (out) reload();
  };
  const confirmRun = async (fn: () => Promise<unknown>, message: string) => {
    if ((await confirm.run(async () => { await fn(); return true; })) !== null) done(message);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <p className="text-sm"><Link href="/manager/projects" className="text-burgundy hover:underline">← All projects</Link></p>
      <PageHead
        title={d.title}
        subtitle={`${d.client} · ${d.client_type === "company" ? "Company" : "Individual"} · ${fmtDate(d.start_date)}${d.end_date && d.end_date !== d.start_date ? ` to ${fmtDate(d.end_date)}` : ""}`}
        actions={(
          <>
            {d.is_large && <Badge tone="info">Large project</Badge>}
            {!d.locked && <Btn variant="outline" onClick={() => open({ kind: "edit" })}>Edit details</Btn>}
            {!d.locked && <Btn variant="danger" onClick={() => open({ kind: "cancel" })}>Cancel project</Btn>}
          </>
        )}
      />
      {cancelled && (
        <div role="status" className="rounded-xl border border-burgundy bg-peach/30 px-4 py-3 text-sm text-burgundy">
          <p className="font-semibold">This project was cancelled and is archived.</p>
          {d.cancel_reason && <p>Reason: {d.cancel_reason}</p>}
        </div>
      )}
      {d.locked && !cancelled && (
        <p className="rounded-xl border border-line bg-ivory px-4 py-2 text-sm text-muted">
          This project is {d.stage_label.toLowerCase()}, so its details, roles, crew and money are read-only.
        </p>
      )}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">{notice}</p>}
      <FormError message={act.error} />

      <Card title="Details">
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div><dt className="text-xs uppercase tracking-wider text-muted">Location</dt><dd className="text-charcoal">{d.location || "Not set"}</dd></div>
          <div><dt className="text-xs uppercase tracking-wider text-muted">Budget</dt><dd className="text-charcoal">{money(d.budget)}</dd></div>
          <div>
            <dt className="text-xs uppercase tracking-wider text-muted">Source</dt>
            <dd className="text-charcoal">
              {d.quotation_id
                ? <Link href={`/manager/quotations/${d.quotation_id}`} className="text-burgundy hover:underline">Accepted quotation</Link>
                : "No quotation"}
              {d.request && <span className="block text-xs text-muted">From {d.request.request_type_label.toLowerCase()} #{d.request.id} · {d.request.service} · sent {fmtDate(d.request.created_at)}</span>}
            </dd>
          </div>
          <div className="sm:col-span-3"><dt className="text-xs uppercase tracking-wider text-muted">Notes</dt><dd className="whitespace-pre-line text-charcoal">{d.notes || "No notes"}</dd></div>
        </dl>
      </Card>

      {!cancelled && (
        <Card title="Progress">
          <ol className="flex flex-wrap gap-2" aria-label="Project stages">
            {d.stages.map((s, i) => (
              <li key={s.value} aria-current={i === d.stage_index ? "step" : undefined}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${i < d.stage_index ? "bg-burgundy/15 text-burgundy" : i === d.stage_index ? "bg-burgundy text-white" : "bg-line text-muted"}`}>
                {i < d.stage_index ? "✓ " : ""}{s.label}
              </li>
            ))}
          </ol>
          {d.next_stage ? (
            <div className="mt-4 space-y-2">
              {d.blockers.map((b) => (<p key={b} className="rounded-lg bg-peach/40 px-3 py-2 text-sm text-burgundy">{b}</p>))}
              {needsWaiver && isOwner && (
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} className="h-4 w-4 accent-burgundy" /> Waive the deposit (owner only)</label>
              )}
              <Btn onClick={() => run(() => apiPost(`/manager/projects/${d.id}/advance/`, { waive_deposit: waive }))} disabled={act.busy || (d.blockers.length > 0 && !(needsWaiver && isOwner && waive))}>
                Move to {d.next_stage_label}
              </Btn>
            </div>
          ) : (<p className="mt-3 text-sm text-muted">This project is closed.</p>)}
        </Card>
      )}

      <Card title="Roles and crew" action={!d.locked ? <Btn small onClick={() => open({ kind: "addRole" })}>Add role</Btn> : undefined}>
        {d.roles.length === 0 && <Empty>No roles yet.{!d.locked && " Add the positions this project needs."}</Empty>}
        <ul className="divide-y divide-line">
          {d.roles.map((r) => (
            <li key={r.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-charcoal">
                    {r.role_type} <span className="font-normal text-muted">{r.rate ? `· ${money(r.rate)}` : ""}</span>
                    <span className="ml-2"><Badge tone={r.filled ? "good" : "warn"}>{r.assignments.length} of {r.count} filled</Badge></span>
                  </p>
                  <p className="text-xs text-muted">{fmtRange(r.from_time, r.to_time)}{r.open_role ? ` · on the job board (${r.open_role.status})` : ""}</p>
                </div>
                {!d.locked && (
                  <div className="flex flex-wrap gap-2">
                    {!r.filled && <Btn small onClick={() => open({ kind: "assign", roleId: r.id })}>Assign</Btn>}
                    <Btn small variant="outline" onClick={() => open({ kind: "editRole", role: r })}>Edit</Btn>
                    <Btn small variant="danger" onClick={() => open({ kind: "removeRole", role: r })}>Remove</Btn>
                  </div>
                )}
              </div>
              {r.assignments.length > 0 && (
                <ul className="space-y-1">
                  {r.assignments.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-ivory px-3 py-2 text-sm text-muted">
                      <span className="font-semibold text-charcoal">{a.name}</span> ({titleCase(a.user_role)}) · {fmtRange(a.from_time, a.to_time)}
                      {a.rate && <span>· {money(a.rate)}</span>}
                      <Badge tone={statusTone(a.status)}>{titleCase(a.status)}</Badge>
                      {a.notes && <span className="basis-full text-xs">Note: {a.notes}</span>}
                      {!d.locked && (
                        <span className="ml-auto flex gap-3">
                          <button type="button" className={linkBtn} onClick={() => open({ kind: "editCrew", role: r, a })}>Edit<span className="sr-only"> {a.name}&apos;s booking</span></button>
                          <button type="button" className={linkBtn} onClick={() => open({ kind: "replace", role: r, a })}>Replace<span className="sr-only"> {a.name}</span></button>
                          <button type="button" className={linkBtn} onClick={() => open({ kind: "unassign", role: r, a })}>Unassign<span className="sr-only"> {a.name}</span></button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Tasks">
          {d.tasks.length === 0 && <Empty>No tasks yet.</Empty>}
          <ul className="divide-y divide-line">
            {d.tasks.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className={`text-sm ${t.status === "done" ? "text-muted line-through" : "text-charcoal"}`}>{t.title}</p>
                  <p className="text-xs text-muted">{t.due_date ? `Due ${fmtDate(t.due_date)}` : "No deadline"}{t.assignee ? ` · ${t.assignee}` : " · Unassigned"}</p>
                </div>
                {d.archived ? (<Badge tone={statusTone(t.status)}>{titleCase(t.status)}</Badge>) : (
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`task-${t.id}`}>Status of {t.title}</label>
                    <Select id={`task-${t.id}`} className="!w-32 !py-1 text-xs" value={t.status} onChange={(e) => run(() => apiPatch(`/manager/tasks/${t.id}/`, { status: e.target.value }))}>
                      <option value="todo">To do</option><option value="in_progress">In progress</option><option value="done">Done</option>
                    </Select>
                    <button type="button" className={`text-sm ${linkBtn}`} onClick={() => open({ kind: "task", task: t })}>Edit<span className="sr-only"> {t.title}</span></button>
                    <button type="button" className={`text-sm ${linkBtn}`} onClick={() => open({ kind: "deleteTask", task: t })}>Delete<span className="sr-only"> {t.title}</span></button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!d.archived && (
            <form className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3" noValidate onSubmit={(e) => {
              e.preventDefault();
              const who = d.crew.find((c) => String(c.assignment_id) === taskWho)?.name;
              guard.request(e.currentTarget, { title: `Add the task "${taskTitle.trim()}"?`, message: <p>{who ? `${who} is assigned and told.` : "Nobody is assigned yet."}{taskDue ? ` Due ${fmtDate(taskDue)}.` : ""}</p>, confirmLabel: "Add task" },
                () => run(async () => { await apiPost(`/manager/projects/${d.id}/tasks/`, { title: taskTitle, due_date: taskDue, assignment: taskWho ? Number(taskWho) : null }); setTaskTitle(""); setTaskDue(""); setTaskWho(""); }));
            }}>
              <div className="min-w-[10rem] flex-1"><Field label="Add a task" htmlFor="taskTitle"><Input id="taskTitle" rule="title" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} /></Field></div>
              <div className="w-40"><Field label="Due" htmlFor="taskDue"><Input id="taskDue" type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} /></Field></div>
              {d.crew.length > 0 && (
                <div className="w-44"><Field label="Assignee" htmlFor="taskWho">
                  <Select id="taskWho" value={taskWho} onChange={(e) => setTaskWho(e.target.value)}>
                    <option value="">Nobody yet</option>
                    {d.crew.map((c) => (<option key={c.assignment_id} value={c.assignment_id}>{c.name}</option>))}
                  </Select>
                </Field></div>
              )}
              <Btn type="submit" disabled={!taskTitle.trim() || act.busy}>Add</Btn>
            </form>
          )}
        </Card>

        <Card title="Call sheets">
          {d.call_sheets.length === 0 && <Empty>No call sheets yet.</Empty>}
          <ul className="divide-y divide-line">
            {d.call_sheets.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-charcoal">{fmtDateTime(c.call_time)}</p>
                  <p className="whitespace-pre-line text-sm text-muted">{c.notes || "No notes"}</p>
                </div>
                {!d.archived && (
                  <div className="flex gap-3 text-sm">
                    <button type="button" className={linkBtn} onClick={() => open({ kind: "sheet", sheet: c })}>Edit</button>
                    <button type="button" className={`${linkBtn} disabled:cursor-not-allowed disabled:text-muted disabled:no-underline`} disabled={d.crew.length === 0}
                      title={d.crew.length === 0 ? "Nobody is assigned yet" : undefined} onClick={() => open({ kind: "notifySheet", sheet: c })}>Notify crew</button>
                    <button type="button" className={linkBtn} onClick={() => open({ kind: "deleteSheet", sheet: c })}>Delete</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!d.archived && (
            <form className="mt-3 space-y-2 border-t border-line pt-3" noValidate onSubmit={(e) => {
              e.preventDefault();
              guard.request(e.currentTarget, { title: "Add this call sheet?", message: <p>Call time {fmtDateTime(callTime)}. The crew are not told until you choose Notify crew.</p>, confirmLabel: "Add call sheet" },
                () => run(async () => { await apiPost(`/manager/projects/${d.id}/call-sheets/`, { call_time: callTime, notes: callNotes }); setCallTime(""); setCallNotes(""); }));
            }}>
              <Field label="Call time" htmlFor="callTime"><Input id="callTime" type="datetime-local" required value={callTime} onChange={(e) => setCallTime(e.target.value)} /></Field>
              <Field label="Notes (location, who to meet)" htmlFor="callNotes"><Textarea id="callNotes" rule="text" value={callNotes} onChange={(e) => setCallNotes(e.target.value)} /></Field>
              <Btn type="submit" disabled={!callTime || act.busy}>Add call sheet</Btn>
            </form>
          )}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Equipment and studios">
          {d.equipment.length + d.studios.length === 0 && <Empty>Nothing booked.</Empty>}
          <ul className="space-y-2 text-sm">
            {d.equipment.map((b) => (<li key={`e${b.id}`}><span className="font-semibold">{titleCase(b.item)}</span><span className="block text-xs text-muted">{fmtRange(b.from_time, b.to_time)} · {titleCase(b.status)}</span></li>))}
            {d.studios.map((b) => (<li key={`s${b.id}`}><span className="font-semibold">{b.studio}</span><span className="block text-xs text-muted">{fmtRange(b.from_time, b.to_time)}</span></li>))}
          </ul>
        </Card>
        <Card title="Invoices" action={d.can_invoice && liveTypes.length < 2 ? <Btn small onClick={() => open({ kind: "invoice" })}>New invoice</Btn> : undefined}>
          {d.invoices.length === 0 && <Empty>No invoices.{d.can_invoice && " The deposit invoice must be paid before the project is confirmed."}</Empty>}
          {!d.quotation_id && d.can_invoice && !liveTypes.includes("deposit") && (
            <p className="mb-3 rounded-lg border border-line bg-ivory px-3 py-2 text-xs text-charcoal">
              No quotation was agreed for this project, so write the deposit invoice yourself. The suggested amount is half the budget{d.request ? " (the client's estimate on their request)" : ""}: check it matches the price agreed with the client.
            </p>
          )}
          <ul className="space-y-2 text-sm">
            {d.invoices.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2">
                <span>
                  <Link href={`/manager/billing/${i.id}`} className="font-semibold text-burgundy hover:underline">{titleCase(i.type)}</Link> · {moneyExact(i.amount)}
                  {i.status !== "cancelled" && Number(i.balance) > 0 && <span className="block text-xs text-muted">{moneyExact(i.balance)} still owed</span>}
                </span>
                <Badge tone={statusTone(i.status)}>{titleCase(i.status)}</Badge>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Deliverables">
          {d.deliverables.length === 0 && <Empty>No deliverables.</Empty>}
          <ul className="space-y-2 text-sm">
            {d.deliverables.map((x) => (<li key={x.id} className="flex items-center justify-between gap-2"><span>{x.name}</span><Badge tone={statusTone(x.status)}>{titleCase(x.status)}</Badge></li>))}
          </ul>
        </Card>
      </div>

      {dialog?.kind === "invoice" && <InvoiceModal projectId={d.id} takenTypes={liveTypes} budget={d.budget} onClose={close} onDone={() => done("Invoice created. The client has been notified.")} />}
      {dialog?.kind === "edit" && <EditProjectModal project={d} onClose={close} onDone={() => done("Project details saved.")} />}
      {dialog?.kind === "cancel" && <CancelProjectModal project={d} onClose={close} onDone={() => done("The project was cancelled.")} />}
      {dialog?.kind === "addRole" && <RoleModal projectId={d.id} onClose={close} onDone={() => done("Role added.")} />}
      {dialog?.kind === "editRole" && <RoleModal projectId={d.id} role={dialog.role} onClose={close} onDone={() => done("Role saved.")} />}
      {dialog?.kind === "removeRole" && <RemoveRoleModal role={dialog.role} onClose={close} onDone={() => done("Role removed.")} />}
      {dialog?.kind === "assign" && <AssignModal roleId={dialog.roleId} onClose={close} onDone={() => done()} />}
      {dialog?.kind === "replace" && (
        <AssignModal roleId={dialog.role.id} replace={{ assignmentId: dialog.a.id, userId: dialog.a.user_id, name: dialog.a.name }}
          onClose={close} onDone={() => done(`${dialog.a.name} was replaced. Both people have been told.`)} />
      )}
      {dialog?.kind === "editCrew" && <EditAssignmentModal assignment={dialog.a} roleType={dialog.role.role_type} onClose={close} onDone={() => done("Booking saved.")} />}
      {dialog?.kind === "unassign" && <UnassignModal assignment={dialog.a} roleType={dialog.role.role_type} onClose={close} onDone={() => done(`${dialog.a.name} was unassigned.`)} />}
      {dialog?.kind === "task" && <TaskModal task={dialog.task} crew={d.crew} onClose={close} onDone={() => done("Task saved.")} />}
      {dialog?.kind === "deleteTask" && (
        <ConfirmModal title="Delete this task?" confirmLabel="Delete task" busy={confirm.busy} error={confirm.error} onClose={close}
          onConfirm={() => confirmRun(() => apiDelete(`/manager/tasks/${dialog.task.id}/`), "Task deleted.")}>
          <p>&ldquo;{dialog.task.title}&rdquo; will be deleted.{dialog.task.assignee && ` ${dialog.task.assignee} will be told.`} This cannot be undone.</p>
        </ConfirmModal>
      )}
      {dialog?.kind === "sheet" && <CallSheetModal sheet={dialog.sheet} crewCount={people} onClose={close} onDone={() => done("Call sheet saved.")} />}
      {dialog?.kind === "deleteSheet" && (
        <ConfirmModal title="Delete this call sheet?" confirmLabel="Delete call sheet" busy={confirm.busy} error={confirm.error} onClose={close}
          onConfirm={() => confirmRun(() => apiDelete(`/manager/call-sheets/${dialog.sheet.id}/`), "Call sheet deleted.")}>
          <p>The call sheet for {fmtDateTime(dialog.sheet.call_time)} will be deleted{d.crew.length > 0 ? " and the crew told it is cancelled" : ""}. This cannot be undone.</p>
        </ConfirmModal>
      )}
      {dialog?.kind === "notifySheet" && (
        <ConfirmModal title="Send this call sheet to the crew?" confirmLabel={`Notify ${people} ${people === 1 ? "person" : "people"}`} busy={confirm.busy} error={confirm.error} onClose={close}
          onConfirm={() => confirmRun(() => apiPost(`/manager/call-sheets/${dialog.sheet.id}/notify/`), "The crew have been sent the call sheet.")}>
          <p>Everyone on the crew gets the call time ({fmtDateTime(dialog.sheet.call_time)}) and notes in their notifications.</p>
        </ConfirmModal>
      )}
      {guard.modal}
    </div>
  );
}
