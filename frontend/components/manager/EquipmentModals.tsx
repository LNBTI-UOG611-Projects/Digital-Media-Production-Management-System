"use client";
// Dialogs and types for Manager > Equipment and studios: item, booking, maintenance and studio forms, and an item's history.

import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Field, FormError, Input, Select } from "@/components/ui/Form";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { FormModal, type FormValues } from "@/components/ui/FormModal";
import { Modal } from "@/components/ui/Modal";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { apiPatch, apiPost } from "@/lib/apiClient";
import { fmtDateTime, fmtDateYear, fmtRange, titleCase, toInputDateTime } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";

export type Brief = { project: string; from_time: string; to_time: string; status?: string } | null;
export type OpenMaintenance = { id: number; service_date: string; status: string; notes: string } | null;
export type Item = {
  id: number; name: string; serial_no: string; category: string; status: string; kit: string | null; kit_id: number | null;
  daily_rate: string | null; purchase_date: string | null; notes: string; in_use: Brief; next_booking: Brief; maintenance: OpenMaintenance;
};
export type StudioRow = { id: number; name: string; type: string; hourly_rate: string | null; is_active: boolean; next_booking: Brief };
export type Equip = { items: Item[]; kits: { id: number; name: string }[]; studios: StudioRow[]; statuses: string[]; studio_types: string[] };
export type Project = { id: number; title: string };
export type Booking = { id: number; item: string; equipment_id: number; project: string; project_id: number; from_time: string; to_time: string; status: string; overdue: boolean };
export type StudioBooking = { id: number; studio: string; studio_id: number; project: string; project_id: number; from_time: string; to_time: string; buffer_mins: number; status: string };
export type Maintenance = { id: number; equipment_id: number; item: string; service_date: string; status: string; completed_on: string | null; notes: string };

type Done = { onClose: () => void; onDone: () => void };

export const itemName = (i: { name: string; category: string; serial_no: string }) => i.name || `${titleCase(i.category)} ${i.serial_no}`;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" }); // "2026-12-08"

/** Add or edit an equipment item. */
export function ItemModal({ item, kits, onClose, onDone }: Done & { item?: Item; kits: Equip["kits"] }) {
  const initial: FormValues = item
    ? { name: item.name, serial_no: item.serial_no, category: item.category, purchase_date: item.purchase_date ?? "", daily_rate: item.daily_rate ?? "", kit: item.kit_id ? String(item.kit_id) : "", notes: item.notes }
    : {};
  const retired = item?.status === "retired";
  return (
    <FormModal
      title={item ? `Edit ${itemName(item)}` : "Add equipment"}
      submitLabel={item ? "Save" : "Add"}
      confirm={item ? undefined : { title: "Add this equipment?", message: <p>It is added to the equipment list and can be booked straight away.</p>, confirmLabel: "Add equipment" }}
      initial={initial}
      fields={retired ? [{ name: "notes", label: "Notes", type: "textarea", hint: "This item is retired, so only its notes can change." }] : [
        { name: "name", label: "Name (optional)", placeholder: "e.g. Sony FX6" },
        { name: "serial_no", label: "Serial number", required: true, half: true },
        { name: "category", label: "Type", required: true, half: true, hint: "camera, lens, lighting, audio, drone…" },
        { name: "purchase_date", label: "Purchase date", type: "date", max: today(), half: true },
        { name: "daily_rate", label: "Daily rate (LKR)", type: "number", min: 0, half: true },
        { name: "kit", label: "Kit (optional)", type: "select", options: [{ value: "", label: "None" }, ...kits.map((k) => ({ value: String(k.id), label: k.name }))] },
        { name: "notes", label: "Notes", type: "textarea" },
      ]}
      onSubmit={(v) => (item ? apiPatch(`/manager/equipment/${item.id}/`, v) : apiPost("/manager/equipment/", v))}
      onDone={onDone}
      onClose={onClose}
    />
  );
}

/** Book, or move an existing booking of, an item or a studio. The server re-checks every rule on save. */
export function BookingModal({ kind, booking, items, studios, projects, onClose, onDone }: Done & {
  kind: "equipment" | "studio"; booking?: Booking | StudioBooking; items: Item[]; studios: StudioRow[]; projects: Project[];
}) {
  const eq = kind === "equipment";
  const thingId = booking ? String(eq ? (booking as Booking).equipment_id : (booking as StudioBooking).studio_id) : "";
  const [f, setF] = useState({
    thing: thingId, project: booking ? String(booking.project_id) : "",
    from_time: booking ? toInputDateTime(booking.from_time) : "", to_time: booking ? toInputDateTime(booking.to_time) : "",
    buffer_mins: booking && !eq ? String((booking as StudioBooking).buffer_mins) : "30",
  });
  const act = useAction();
  const outOnly = eq && booking?.status === "checked_out"; // only the return time can move
  const guard = useConfirmedSubmit();
  const err = (k: string) => act.fields[k]?.join(" ");
  const general = Object.entries(act.fields).filter(([k]) => !["equipment", "studio", "project", "from_time", "to_time", "buffer_mins"].includes(k)).flatMap(([, m]) => m).join(" ") || (Object.keys(act.fields).length ? undefined : act.error);
  // Keep the current project listed even if it is no longer open for new bookings.
  const projectList = booking && !projects.some((p) => p.id === booking.project_id) ? [{ id: booking.project_id, title: booking.project }, ...projects] : projects;

  async function save() {
    const key = eq ? "equipment" : "studio";
    const body: Record<string, string> = outOnly ? { to_time: f.to_time } : { [key]: f.thing, project: f.project, from_time: f.from_time, to_time: f.to_time };
    if (!eq) body.buffer_mins = f.buffer_mins;
    const base = eq ? "/manager/equipment-bookings/" : "/manager/studio-bookings/";
    if (await act.run(() => (booking ? apiPatch(`${base}${booking.id}/`, body) : apiPost(base, body)))) onDone();
  }

  return (
    <Modal title={`${booking ? "Change" : "New"} ${eq ? "equipment" : "studio"} booking`} onClose={onClose}>
      <div className="space-y-3">
        <FormError message={general} />
        {outOnly && <p className="text-sm text-muted">This item is checked out, so only its return time can change.</p>}
        <Field label={eq ? "Item" : "Studio"} htmlFor="bk-thing" error={err(eq ? "equipment" : "studio")}>
          <Select id="bk-thing" value={f.thing} disabled={outOnly} onChange={(e) => setF({ ...f, thing: e.target.value })}>
            <option value="">Choose…</option>
            {eq
              ? items.filter((i) => i.status !== "retired" || String(i.id) === thingId).map((i) => {
                  const why = i.status !== "available" ? i.status : i.maintenance ? "maintenance due" : "";
                  return <option key={i.id} value={i.id} disabled={i.status !== "available" && String(i.id) !== thingId}>{itemName(i)}{why ? ` (${why.replace("_", " ")})` : ""}</option>;
                })
              : studios.filter((s) => s.is_active || String(s.id) === thingId).map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
          </Select>
        </Field>
        <Field label="Project" htmlFor="bk-proj" error={err("project")}>
          <Select id="bk-proj" value={f.project} disabled={outOnly} onChange={(e) => setF({ ...f, project: e.target.value })}>
            <option value="">Choose…</option>
            {projectList.map((p) => (<option key={p.id} value={p.id}>{p.title}</option>))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" htmlFor="bk-from" error={err("from_time")}><Input id="bk-from" type="datetime-local" disabled={outOnly} value={f.from_time} onChange={(e) => setF({ ...f, from_time: e.target.value })} /></Field>
          <Field label="To" htmlFor="bk-to" error={err("to_time")}><Input id="bk-to" type="datetime-local" value={f.to_time} onChange={(e) => setF({ ...f, to_time: e.target.value })} /></Field>
        </div>
        {!eq && (
          <Field label="Setup and tidy-up (minutes)" htmlFor="bk-buf" hint="Kept free before and after the booking." error={err("buffer_mins")}>
            <Input id="bk-buf" type="number" min={0} max={240} step={5} value={f.buffer_mins} onChange={(e) => setF({ ...f, buffer_mins: e.target.value })} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn onClick={(e) => guard.request(e.currentTarget, booking ? null : { title: `Book this ${eq ? "item" : "studio"}?`, message: <p>It is reserved for the project for the chosen times.</p>, confirmLabel: "Book" }, save)}
            disabled={act.busy || !f.thing || !f.project || !f.from_time || !f.to_time}>{act.busy ? "Saving…" : booking ? "Save" : "Book"}</Btn>
        </div>
      </div>
      {guard.modal}
    </Modal>
  );
}

/** Schedule maintenance for an item, or edit an open (or, notes only, a completed) record. */
export function MaintenanceModal({ record, items, itemId, onClose, onDone }: Done & { record?: Maintenance; items: Item[]; itemId?: number }) {
  const done = record?.status === "completed";
  const statusField = { name: "status", label: "Status", type: "select" as const, half: true, options: [{ value: "scheduled", label: "Scheduled" }, { value: "in_progress", label: "In progress (started)" }] };
  return (
    <FormModal
      title={record ? `Maintenance: ${record.item}` : "Schedule maintenance"}
      submitLabel={record ? "Save" : "Schedule"}
      confirm={record ? undefined : { title: "Schedule this maintenance?", message: <p>No booking can run into the service date until the work is marked complete.</p>, confirmLabel: "Schedule" }}
      initial={record ? { service_date: record.service_date, status: record.status, notes: record.notes } : { equipment: itemId ? String(itemId) : "", status: "scheduled" }}
      fields={done ? [{ name: "notes", label: "Notes", type: "textarea", hint: "Completed, so only the notes can change." }] : [
        ...(record ? [] : [{ name: "equipment", label: "Item", type: "select" as const, required: true, options: [{ value: "", label: "Choose…" }, ...items.filter((i) => i.status !== "retired").map((i) => ({ value: String(i.id), label: itemName(i) }))] }]),
        { name: "service_date", label: "Service date", type: "date", required: true, half: true, hint: "No booking may run into this date until the work is completed." },
        statusField,
        { name: "notes", label: "Notes", type: "textarea", placeholder: "What needs doing" },
      ]}
      onSubmit={(v) => (record ? apiPatch(`/manager/maintenance/${record.id}/`, v) : apiPost("/manager/maintenance/", v))}
      onDone={onDone}
      onClose={onClose}
    />
  );
}

export function CompleteMaintenanceModal({ record, onClose, onDone }: Done & { record: Maintenance }) {
  return (
    <FormModal
      title={`Complete maintenance: ${record.item}`}
      submitLabel="Mark complete"
      initial={{ completed_on: today() }}
      fields={[
        { name: "completed_on", label: "Completed on", type: "date", required: true, min: record.service_date, max: today() },
        { name: "notes", label: "What was done (optional)", type: "textarea" },
      ]}
      onSubmit={(v) => apiPost(`/manager/maintenance/${record.id}/complete/`, v)}
      onDone={onDone}
      onClose={onClose}
    />
  );
}

/** Add or edit a studio. Switching it off is a separate confirm on the page. */
export function StudioModal({ studio, types, onClose, onDone }: Done & { studio?: StudioRow; types: string[] }) {
  return (
    <FormModal
      title={studio ? `Edit ${studio.name}` : "Add studio"}
      submitLabel={studio ? "Save" : "Add"}
      confirm={studio ? undefined : { title: "Add this studio?", confirmLabel: "Add studio" }}
      initial={studio ? { name: studio.name, type: studio.type, hourly_rate: studio.hourly_rate ?? "" } : { type: types[0] ?? "" }}
      fields={[
        { name: "name", label: "Name", required: true },
        { name: "type", label: "Type", type: "select", required: true, half: true, options: types.map((t) => ({ value: t, label: titleCase(t) })) },
        { name: "hourly_rate", label: "Hourly rate (LKR)", type: "number", min: 0, half: true },
      ]}
      onSubmit={(v) => (studio ? apiPatch(`/manager/studios/${studio.id}/`, v) : apiPost("/manager/studios/", v))}
      onDone={onDone}
      onClose={onClose}
    />
  );
}

type History = {
  item: { id: number; name: string; serial_no: string; status: string };
  bookings: { id: number; project: string; from_time: string; to_time: string; status: string }[];
  checkouts: { id: number; project: string; out_at: string; in_at: string | null; due_at: string; condition: string; damaged: boolean }[];
  damage: History["checkouts"];
  maintenance: { id: number; service_date: string; status: string; completed_on: string | null; notes: string }[];
};
type HistoryTab = "bookings" | "checkouts" | "damage" | "maintenance";

const Row = ({ children }: { children: React.ReactNode }) => <li className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-line px-3 py-2 text-sm">{children}</li>;

/** Everything on record for one item, in tabs. */
export function HistoryModal({ itemId, onClose }: { itemId: number; onClose: () => void }) {
  const h = useApi<History>(`/manager/equipment/${itemId}/history/`);
  const [tab, setTab] = useState<HistoryTab>("bookings");
  const d = h.data;
  return (
    <Modal title={d ? `History: ${titleCase(d.item.name)}` : "History"} onClose={onClose} wide>
      {h.error && <ErrorBox message={h.error} onRetry={h.reload} />}
      {!d && h.loading && <Loading />}
      {d && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Serial {d.item.serial_no} · <Badge tone={statusTone(d.item.status)}>{titleCase(d.item.status)}</Badge></p>
          <Tabs label="Item history" value={tab} onChange={setTab} tabs={[
            { value: "bookings", label: "Bookings", count: d.bookings.length },
            { value: "checkouts", label: "Check-outs", count: d.checkouts.length },
            { value: "damage", label: "Damage", count: d.damage.length },
            { value: "maintenance", label: "Maintenance", count: d.maintenance.length },
          ]} />
          <div className="max-h-[50vh] overflow-y-auto">
            {tab === "bookings" && (d.bookings.length === 0 ? <Empty>No bookings.</Empty> : (
              <ul className="space-y-2">{d.bookings.map((b) => (<Row key={b.id}><span><span className="font-semibold">{b.project}</span><span className="block text-xs text-muted">{fmtRange(b.from_time, b.to_time)}</span></span><Badge tone={statusTone(b.status)}>{titleCase(b.status)}</Badge></Row>))}</ul>
            ))}
            {(tab === "checkouts" || tab === "damage") && ((tab === "damage" ? d.damage : d.checkouts).length === 0 ? <Empty>{tab === "damage" ? "No damage reported." : "Never checked out."}</Empty> : (
              <ul className="space-y-2">{(tab === "damage" ? d.damage : d.checkouts).map((c) => (
                <Row key={c.id}>
                  <span><span className="font-semibold">{c.project}</span>
                    <span className="block text-xs text-muted">Out {fmtDateTime(c.out_at)} · {c.in_at ? `back ${fmtDateTime(c.in_at)}` : `due ${fmtDateTime(c.due_at)}`}</span>
                    {c.in_at && <span className="block text-xs">Condition: {c.condition || "Not noted"}</span>}</span>
                  {c.damaged ? <Badge tone="bad">Damaged</Badge> : !c.in_at ? <Badge tone="warn">Out</Badge> : <Badge tone="good">Returned</Badge>}
                </Row>))}</ul>
            ))}
            {tab === "maintenance" && (d.maintenance.length === 0 ? <Empty>No maintenance on record.</Empty> : (
              <ul className="space-y-2">{d.maintenance.map((m) => (
                <Row key={m.id}>
                  <span><span className="font-semibold">From {fmtDateYear(m.service_date)}</span>{m.completed_on && <span className="text-muted">, done {fmtDateYear(m.completed_on)}</span>}
                    {m.notes && <span className="block whitespace-pre-line text-xs text-muted">{m.notes}</span>}</span>
                  <Badge tone={statusTone(m.status)}>{titleCase(m.status)}</Badge>
                </Row>))}</ul>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
