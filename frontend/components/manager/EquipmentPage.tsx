"use client";

import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Field, FormError, Input, Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { apiDelete, apiPatch, apiPost } from "@/lib/apiClient";
import { fmtDateTime, fmtDateYear, fmtRange, money, titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";
import { useResource } from "@/lib/useResource";
import {
  BookingModal, CompleteMaintenanceModal, HistoryModal, ItemModal, MaintenanceModal, StudioModal, itemName,
  type Booking, type Equip, type Item, type Maintenance, type Project, type StudioBooking, type StudioRow,
} from "./EquipmentModals";

type Tab = "items" | "bookings" | "maintenance" | "studios";
type BookingDialog = { kind: "equipment" | "studio"; booking?: Booking | StudioBooking };
type Confirm =
  | { kind: "remove"; item: Item }
  | { kind: "cancel-equipment"; booking: Booking }
  | { kind: "cancel-studio"; booking: StudioBooking }
  | { kind: "studio-active"; studio: StudioRow };

const live = (b: { to_time: string }) => new Date(b.to_time).getTime() > Date.now();

/** The items table. The status cell is a dropdown that saves straight away; the menu holds edit, history, maintenance and retire. */
function itemColumns(statuses: string[], setStatus: (id: number, status: string) => void): Column<Item>[] {
  return [
    { key: "item", header: "Item", render: (i) => <><span className="font-semibold">{itemName(i)}</span><span className="block text-xs text-muted">{i.name ? `${titleCase(i.category)} · ` : ""}{i.serial_no}</span></> },
    { key: "kit", header: "Kit", className: "text-muted", render: (i) => i.kit ?? "–" },
    {
      key: "status", header: "Status", render: (i) => (i.status === "retired" ? <Badge tone="bad">Retired</Badge> : <>
        <label className="sr-only" htmlFor={`st-${i.id}`}>Status of {i.serial_no}</label>
        <Select id={`st-${i.id}`} className="!w-36 !py-1 text-xs" value={i.status} onChange={(e) => setStatus(i.id, e.target.value)}>
          {statuses.filter((s) => s !== "retired").map((s) => (<option key={s} value={s}>{titleCase(s)}</option>))}
        </Select>
        {i.maintenance && <span className="mt-1 block text-xs text-burgundy">{i.maintenance.status === "in_progress" ? "Being serviced" : `Service from ${fmtDateYear(i.maintenance.service_date)}`}</span>}
      </>),
    },
    { key: "now", header: "Now", render: (i) => (i.in_use ? <span>{i.in_use.project}</span> : <span className="text-muted">Free</span>) },
    { key: "next", header: "Next", className: "text-xs text-muted", render: (i) => (i.next_booking ? `${i.next_booking.project}, ${fmtDateTime(i.next_booking.from_time)}` : "–") },
    { key: "rate", header: "Rate", render: (i) => money(i.daily_rate) },
  ];
}

export default function EquipmentPage() {
  const [tab, setTab] = useState<Tab>("items");
  const equip = useResource<Equip>("equipment");
  const bookings = useApi<{ results: Booking[]; projects: Project[] }>("/manager/equipment-bookings/");
  const studioBookings = useApi<{ results: StudioBooking[]; projects: Project[] }>(tab === "studios" ? "/manager/studio-bookings/" : null);
  const [maintFilter, setMaintFilter] = useState("open");
  const maintenance = useApi<{ results: Maintenance[] }>(tab === "maintenance" ? `/manager/maintenance/?status=${maintFilter}` : null);
  const act = useAction();
  const [showPast, setShowPast] = useState(false);

  // Which dialog is open
  const [itemForm, setItemForm] = useState<{ item?: Item } | null>(null);
  const [history, setHistory] = useState<number | null>(null);
  const [bookingForm, setBookingForm] = useState<BookingDialog | null>(null);
  const [maintForm, setMaintForm] = useState<{ record?: Maintenance; itemId?: number } | null>(null);
  const [completing, setCompleting] = useState<Maintenance | null>(null);
  const [studioForm, setStudioForm] = useState<{ studio?: StudioRow } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [checkIn, setCheckIn] = useState<Booking | null>(null);
  const [condition, setCondition] = useState("");
  const [damaged, setDamaged] = useState(false);

  const refresh = () => { equip.reload(); bookings.reload(); studioBookings.reload(); maintenance.reload(); };
  const closeAnd = (close: () => void) => () => { close(); refresh(); };

  async function setStatus(id: number, status: string) { if (await act.run(() => apiPatch(`/manager/equipment/${id}/`, { status }))) refresh(); }
  async function checkOut(id: number) { if (await act.run(() => apiPost(`/manager/equipment-bookings/${id}/check-out/`))) refresh(); }
  async function doCheckIn() {
    if (checkIn && (await act.run(() => apiPost(`/manager/equipment-bookings/${checkIn.id}/check-in/`, { condition, damaged })))) { setCheckIn(null); setCondition(""); setDamaged(false); refresh(); }
  }
  async function doConfirm(reason: string) {
    if (!confirm) return;
    const call = {
      remove: () => apiDelete(`/manager/equipment/${(confirm as { item: Item }).item.id}/`),
      "cancel-equipment": () => apiPost(`/manager/equipment-bookings/${(confirm as { booking: Booking }).booking.id}/cancel/`, { reason }),
      "cancel-studio": () => apiPost(`/manager/studio-bookings/${(confirm as { booking: StudioBooking }).booking.id}/cancel/`, { reason }),
      "studio-active": () => apiPatch(`/manager/studios/${(confirm as { studio: StudioRow }).studio.id}/`, { is_active: !(confirm as { studio: StudioRow }).studio.is_active }),
    }[confirm.kind];
    if (await act.run(call)) { setConfirm(null); refresh(); }
  }

  const items = equip.data?.items ?? [];
  const studios = equip.data?.studios ?? [];
  const projects = bookings.data?.projects ?? [];
  const eqBookings = (bookings.data?.results ?? []).filter((b) => showPast || ["reserved", "checked_out"].includes(b.status));
  const stBookings = (studioBookings.data?.results ?? []).filter((b) => showPast || (b.status === "booked" && live(b)));
  const pastToggle = (
    <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" className="h-4 w-4 accent-burgundy" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> Show finished and cancelled</label>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHead title="Equipment and studios" subtitle="Who has what, and when it is free" actions={<>
        <Btn variant="outline" onClick={() => setBookingForm({ kind: "studio" })}>Book studio</Btn>
        <Btn variant="outline" onClick={() => setBookingForm({ kind: "equipment" })}>Book equipment</Btn>
        <Btn onClick={() => setItemForm({})}>Add equipment</Btn>
      </>} />
      <Tabs label="Equipment sections" value={tab} onChange={(t) => { setTab(t); act.clear(); }} tabs={[
        { value: "items", label: "Equipment" }, { value: "bookings", label: "Bookings" },
        { value: "maintenance", label: "Maintenance" }, { value: "studios", label: "Studios" },
      ]} />
      {!confirm && <FormError message={act.error} />}
      {tab !== "items" && equip.error && <ErrorBox message={equip.error} onRetry={equip.reload} />}
      {tab !== "items" && !equip.data && equip.loading && <Loading />}

      {tab === "items" && (
        <DataTable
          label="Equipment"
          rows={equip.data?.items}
          rowKey={(i) => i.id}
          columns={itemColumns(equip.data?.statuses ?? [], setStatus)}
          loading={equip.loading}
          error={equip.error}
          onRetry={equip.reload}
          empty="No equipment yet."
          minWidthClass="min-w-[820px]"
          onRowClick={(i) => setHistory(i.id)}
          rowActions={(i) => [
            { label: "Edit details", onClick: () => setItemForm({ item: i }) },
            { label: "History", onClick: () => setHistory(i.id) },
            { label: "Schedule maintenance", onClick: () => setMaintForm({ itemId: i.id }), disabled: i.status === "retired" || !!i.maintenance },
            { label: "Retire or delete", onClick: () => { act.clear(); setConfirm({ kind: "remove", item: i }); }, danger: true, disabled: i.status === "retired" },
          ]}
        />
      )}

      {tab === "bookings" && (<>
        <div className="flex justify-end">{pastToggle}</div>
        {bookings.error && <ErrorBox message={bookings.error} onRetry={bookings.reload} />}
        {!bookings.data && bookings.loading && <Loading />}
        {bookings.data && (eqBookings.length === 0 ? <Empty>No bookings.</Empty> : (
          <ul className="space-y-2">
            {eqBookings.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm">
                <div><p className="font-semibold text-charcoal">{titleCase(b.item)}</p><p className="text-xs text-muted">{b.project} · {fmtRange(b.from_time, b.to_time)}</p></div>
                <div className="flex flex-wrap items-center gap-2">
                  {b.overdue && <Badge tone="bad">Overdue</Badge>}
                  <Badge tone={statusTone(b.status)}>{titleCase(b.status)}</Badge>
                  {["reserved", "checked_out"].includes(b.status) && <Btn small variant="ghost" onClick={() => setBookingForm({ kind: "equipment", booking: b })}>{b.status === "checked_out" ? "Change return" : "Change"}</Btn>}
                  {b.status === "reserved" && <Btn small variant="ghost" onClick={() => { act.clear(); setConfirm({ kind: "cancel-equipment", booking: b }); }}>Cancel</Btn>}
                  {b.status === "reserved" && <Btn small onClick={() => checkOut(b.id)} disabled={act.busy}>Check out</Btn>}
                  {b.status === "checked_out" && <Btn small variant="outline" onClick={() => { setCheckIn(b); act.clear(); }}>Check in</Btn>}
                </div>
              </li>
            ))}
          </ul>
        ))}
      </>)}

      {tab === "maintenance" && (<>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <label htmlFor="mt-filter" className="sr-only">Show</label>
            <Select id="mt-filter" className="!w-auto" value={maintFilter} onChange={(e) => setMaintFilter(e.target.value)}>
              <option value="open">Open (scheduled and in progress)</option><option value="completed">Completed</option><option value="">All</option>
            </Select>
          </div>
          <Btn onClick={() => setMaintForm({})}>Schedule maintenance</Btn>
        </div>
        <p className="text-xs text-muted">An item with open maintenance cannot be booked past its service date, or checked out once that date comes, until the work is marked complete.</p>
        {maintenance.error && <ErrorBox message={maintenance.error} onRetry={maintenance.reload} />}
        {!maintenance.data && maintenance.loading && <Loading />}
        {maintenance.data && (maintenance.data.results.length === 0 ? <Empty>No maintenance here.</Empty> : (
          <ul className="space-y-2">
            {maintenance.data.results.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm">
                <div>
                  <p className="font-semibold text-charcoal">{titleCase(m.item)}</p>
                  <p className="text-xs text-muted">From {fmtDateYear(m.service_date)}{m.completed_on ? `, completed ${fmtDateYear(m.completed_on)}` : ""}</p>
                  {m.notes && <p className="whitespace-pre-line text-xs">{m.notes}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(m.status)}>{titleCase(m.status)}</Badge>
                  <Btn small variant="ghost" onClick={() => setMaintForm({ record: m })}>{m.status === "completed" ? "Edit notes" : "Edit"}</Btn>
                  {m.status !== "completed" && <Btn small onClick={() => setCompleting(m)}>Mark complete</Btn>}
                </div>
              </li>
            ))}
          </ul>
        ))}
      </>)}

      {tab === "studios" && equip.data && (<>
        <div className="flex justify-end"><Btn onClick={() => setStudioForm({})}>Add studio</Btn></div>
        {studios.length === 0 ? <Empty>No studios yet.</Empty> : (
          <div className="grid gap-4 md:grid-cols-2">
            {studios.map((s) => (
              <div key={s.id} className={`rounded-xl border border-line bg-white p-5 ${s.is_active ? "" : "opacity-70"}`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-display text-xl text-charcoal">{s.name}</p>
                  {!s.is_active && <Badge>Inactive</Badge>}
                </div>
                <p className="text-sm text-muted">{titleCase(s.type)} studio · {money(s.hourly_rate)} an hour</p>
                <p className="mt-2 text-sm">{s.next_booking ? `Next: ${s.next_booking.project}, ${fmtDateTime(s.next_booking.from_time)}` : "No upcoming bookings"}</p>
                <div className="mt-3 flex gap-2">
                  <Btn small variant="ghost" onClick={() => setStudioForm({ studio: s })}>Edit</Btn>
                  <Btn small variant="ghost" onClick={() => { act.clear(); setConfirm({ kind: "studio-active", studio: s }); }}>{s.is_active ? "Deactivate" : "Reactivate"}</Btn>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl text-charcoal">Studio bookings</h2>{pastToggle}</div>
        {studioBookings.error && <ErrorBox message={studioBookings.error} onRetry={studioBookings.reload} />}
        {studioBookings.data && (stBookings.length === 0 ? <Empty>No studio bookings.</Empty> : (
          <ul className="space-y-2">{stBookings.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm">
              <div><span className="font-semibold">{b.studio}</span> · {b.project}<span className="block text-xs text-muted">{fmtRange(b.from_time, b.to_time)} · {b.buffer_mins} minutes setup and tidy-up</span></div>
              <div className="flex items-center gap-2">
                {b.status === "cancelled" && <Badge tone="bad">Cancelled</Badge>}
                {b.status === "booked" && live(b) && <>
                  <Btn small variant="ghost" onClick={() => setBookingForm({ kind: "studio", booking: b })}>Change</Btn>
                  <Btn small variant="ghost" onClick={() => { act.clear(); setConfirm({ kind: "cancel-studio", booking: b }); }}>Cancel</Btn>
                </>}
              </div>
            </li>
          ))}</ul>
        ))}
      </>)}

      {itemForm && equip.data && <ItemModal item={itemForm.item} kits={equip.data.kits} onClose={() => setItemForm(null)} onDone={closeAnd(() => setItemForm(null))} />}
      {history !== null && <HistoryModal itemId={history} onClose={() => setHistory(null)} />}
      {bookingForm && equip.data && (
        <BookingModal kind={bookingForm.kind} booking={bookingForm.booking} items={items} studios={studios}
          projects={bookingForm.kind === "studio" ? studioBookings.data?.projects ?? projects : projects}
          onClose={() => setBookingForm(null)} onDone={closeAnd(() => setBookingForm(null))} />
      )}
      {maintForm && <MaintenanceModal record={maintForm.record} itemId={maintForm.itemId} items={items} onClose={() => setMaintForm(null)} onDone={closeAnd(() => setMaintForm(null))} />}
      {completing && <CompleteMaintenanceModal record={completing} onClose={() => setCompleting(null)} onDone={closeAnd(() => setCompleting(null))} />}
      {studioForm && equip.data && <StudioModal studio={studioForm.studio} types={equip.data.studio_types} onClose={() => setStudioForm(null)} onDone={closeAnd(() => setStudioForm(null))} />}

      {confirm?.kind === "remove" && (
        <ConfirmModal title={`Remove ${itemName(confirm.item)}?`} confirmLabel="Remove" busy={act.busy} error={act.error} onConfirm={doConfirm} onClose={() => setConfirm(null)}>
          An item with no bookings or maintenance on record is deleted. Anything with history is <strong>retired</strong> instead: it stays in the records but can never be booked again.
        </ConfirmModal>
      )}
      {(confirm?.kind === "cancel-equipment" || confirm?.kind === "cancel-studio") && (
        <ConfirmModal title="Cancel this booking?" confirmLabel="Cancel booking" busy={act.busy} error={act.error} reason={{ label: "Reason" }} onConfirm={doConfirm} onClose={() => setConfirm(null)}>
          {confirm.kind === "cancel-equipment" ? `${titleCase(confirm.booking.item)} for ${confirm.booking.project}` : `${confirm.booking.studio} for ${confirm.booking.project}`}, {fmtRange(confirm.booking.from_time, confirm.booking.to_time)}. The time is freed straight away.
        </ConfirmModal>
      )}
      {confirm?.kind === "studio-active" && (
        <ConfirmModal title={`${confirm.studio.is_active ? "Deactivate" : "Reactivate"} ${confirm.studio.name}?`} confirmLabel={confirm.studio.is_active ? "Deactivate" : "Reactivate"} busy={act.busy} error={act.error} onConfirm={doConfirm} onClose={() => setConfirm(null)}>
          {confirm.studio.is_active ? "It can no longer be booked. Cancel or move its upcoming bookings first. Past bookings stay on record." : "It can be booked again."}
        </ConfirmModal>
      )}
      {checkIn && (
        <Modal title={`Check in ${titleCase(checkIn.item)}`} onClose={() => setCheckIn(null)}>
          <div className="space-y-3">
            <FormError message={act.error} />
            <Field label="Condition on return" htmlFor="cond"><Input id="cond" rule="text" placeholder="Good" value={condition} onChange={(e) => setCondition(e.target.value)} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-burgundy" checked={damaged} onChange={(e) => setDamaged(e.target.checked)} /> It is damaged (takes it out of use)</label>
            <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={() => setCheckIn(null)}>Cancel</Btn><Btn onClick={doCheckIn} disabled={act.busy}>Check in</Btn></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
