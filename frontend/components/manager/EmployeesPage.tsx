"use client";

import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { fmtDate, fmtRange, money, titleCase } from "@/lib/format";
import { useApi } from "@/lib/useApiClient";
import { ActiveToggle, CancelLeaveModal, type Clash, LeaveModal, type LeaveRow, type Licence, LicencesSection, ProfileModal, type Skill } from "./PeopleModals";

type Cert = { name: string; expiry_date: string | null; expired: boolean; expiring?: boolean };
type Row = { id: number; name: string; job_title: string; day_rate: string | null; status: string; skills: Skill[]; certifications: Cert[]; utilisation: number; rating: number | null; pending_leave: number };
type Detail = {
  id: number; name: string; job_title: string; day_rate: string | null; email: string; phone: string; status: string; skills: Skill[]; rating: number | null;
  notes: string; certifications: Licence[]; warnings: string[];
  assignments: { id: number; project: string; role: string; from_time: string; to_time: string; status: string }[];
  timesheets: { day: string; hours: string }[];
  leave: LeaveRow[];
  ratings: { project: string; overall: string; comment: string; rater_type: string }[];
};

const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" });

function EmployeeModal({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const { data, error, loading, reload } = useApi<Detail>(`/manager/employees/${id}/`);
  const [editing, setEditing] = useState(false);
  const [leaveForm, setLeaveForm] = useState<{ leave?: LeaveRow } | null>(null);
  const [cancelling, setCancelling] = useState<LeaveRow | null>(null);
  const [clashes, setClashes] = useState<Clash[]>([]);
  const changed = () => { reload(); onChanged(); };
  const active = data?.status === "active";
  return (
    <Modal title={data?.name ?? "Employee"} onClose={onClose} wide>
      {!data && loading && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <div className="space-y-4 text-sm">
          <p className="text-muted">{data.job_title} · {data.email}{data.phone ? ` · ${data.phone}` : ""} · {money(data.day_rate)} a day{data.rating !== null ? ` · Rating ${data.rating}/5` : ""} {!active && <Badge tone="bad">{titleCase(data.status)}</Badge>}</p>
          <div className="flex flex-wrap gap-2">
            <Btn small onClick={() => setEditing(true)}>Edit rate, skills and notes</Btn>
            {active && <Btn small variant="outline" onClick={() => { setClashes([]); setLeaveForm({}); }}>Record leave</Btn>}
            <ActiveToggle kind="employees" id={data.id} name={data.name} status={data.status} onDone={changed} />
          </div>
          {clashes.length > 0 && (
            <div className="rounded-lg bg-peach/40 px-3 py-2 text-burgundy" role="status">
              <p className="font-semibold">Leave saved. They are still booked on:</p>
              <ul>{clashes.map((c, i) => (<li key={i}>{c.project} · {c.role} · {fmtRange(c.from_time, c.to_time)}</li>))}</ul>
            </div>
          )}
          {data.notes && <p className="whitespace-pre-line rounded-lg bg-ivory px-3 py-2"><span className="font-semibold">Notes: </span>{data.notes}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3">
              <section aria-label="Skills"><h3 className="mb-1 font-display text-lg">Skills</h3>
                {data.skills.length === 0 ? <p className="text-muted">None listed.</p> : <ul className="flex flex-wrap gap-1">{data.skills.map((s) => (<li key={s.name}><Badge tone={s.verified ? "good" : "neutral"}>{s.name} · {s.level}/5{s.verified ? " ✓" : ""}</Badge></li>))}</ul>}
              </section>
              <LicencesSection userId={data.id} licences={data.certifications} warnings={data.warnings} onChange={changed} />
            </div>
            <section aria-label="Leave"><h3 className="mb-1 font-display text-lg">Leave</h3>
              {data.leave.length === 0 ? <p className="text-muted">No leave.</p> : (
                <ul className="space-y-1">{data.leave.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2">
                    <span>{fmtDate(l.from_date)} to {fmtDate(l.to_date)}</span> <Badge tone={statusTone(l.status)}>{titleCase(l.status)}</Badge>
                    {l.reason && <span className="text-xs text-muted">{l.reason}</span>}
                    {l.status === "approved" && l.to_date >= todayIso() && <>
                      <Btn small variant="ghost" onClick={() => { setClashes([]); setLeaveForm({ leave: l }); }}>Change</Btn>
                      <Btn small variant="ghost" onClick={() => setCancelling(l)}>Cancel</Btn>
                    </>}
                  </li>))}
                </ul>
              )}
              <h3 className="mb-1 mt-3 font-display text-lg">Recent hours</h3>
              {data.timesheets.length === 0 ? <p className="text-muted">No timesheets.</p> : <ul>{data.timesheets.slice(0, 5).map((t) => (<li key={t.day}>{fmtDate(t.day)}: {t.hours} h</li>))}</ul>}
            </section>
          </div>
          <section aria-label="Work"><h3 className="mb-1 font-display text-lg">Recent work</h3>
            {data.assignments.length === 0 ? <p className="text-muted">No assignments yet.</p> : <ul className="divide-y divide-line">{data.assignments.map((a) => (<li key={a.id} className="py-1.5">{a.project} · {a.role} · <span className="text-muted">{fmtRange(a.from_time, a.to_time)}</span> <Badge tone={statusTone(a.status)}>{titleCase(a.status)}</Badge></li>))}</ul>}
          </section>
          <section aria-label="Ratings"><h3 className="mb-1 font-display text-lg">Ratings</h3>
            {data.ratings.length === 0 ? <p className="text-muted">No ratings yet.</p> : <ul>{data.ratings.map((r, i) => (<li key={i}>{r.overall}/5 from {r.rater_type} on {r.project}{r.comment ? `: ${r.comment}` : ""}</li>))}</ul>}
          </section>
        </div>
      )}
      {editing && data && <ProfileModal kind="employees" id={data.id} name={data.name} initial={data} onClose={() => setEditing(false)} onDone={() => { setEditing(false); changed(); }} />}
      {leaveForm && data && <LeaveModal employeeId={data.id} leave={leaveForm.leave} onClose={() => setLeaveForm(null)} onDone={(c) => { setLeaveForm(null); setClashes(c); changed(); }} />}
      {cancelling && <CancelLeaveModal leave={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); changed(); }} />}
    </Modal>
  );
}

export default function EmployeesPage() {
  const { data, error, loading, reload } = useApi<{ results: Row[] }>("/manager/employees/");
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHead title="Employees" subtitle="Skills, licences and workload for your team. New employees are added by the owner." />
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (data.results.length === 0 ? <Empty>No employees yet.</Empty> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.results.map((e) => (
            <Card key={e.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <button type="button" onClick={() => setOpen(e.id)} className="font-display text-xl text-burgundy hover:underline focus:outline-none focus-visible:underline">{e.name}</button>
                  <p className="text-sm text-muted">{e.job_title} · {money(e.day_rate)} a day {e.status !== "active" && <Badge tone="bad">{titleCase(e.status)}</Badge>}</p>
                </div>
                <div className="text-right"><p className="font-display text-2xl text-charcoal">{e.rating ?? "–"}</p><p className="text-[11px] text-muted">rating</p></div>
              </div>
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-xs"><span>Workload this week</span><span className={e.utilisation >= 90 ? "font-semibold text-burgundy" : "text-muted"}>{e.utilisation}%</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={e.utilisation} aria-valuemin={0} aria-valuemax={100} aria-label={`${e.name} workload`}><div className={`h-full ${e.utilisation >= 90 ? "bg-burgundy" : "bg-gold"}`} style={{ width: `${e.utilisation}%` }} /></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                {e.skills.map((s) => (<Badge key={s.name} tone={s.verified ? "good" : "neutral"}>{s.name}</Badge>))}
                {e.certifications.map((c) => (<Badge key={c.name} tone={c.expired ? "bad" : c.expiring ? "warn" : "info"}>{c.name}{c.expired ? " expired" : c.expiring ? " expires soon" : ""}</Badge>))}
                {e.pending_leave > 0 && <Badge tone="warn">{e.pending_leave} leave request{e.pending_leave > 1 ? "s" : ""}</Badge>}
              </div>
            </Card>
          ))}
        </div>
      ))}
      {open !== null && <EmployeeModal id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  );
}
