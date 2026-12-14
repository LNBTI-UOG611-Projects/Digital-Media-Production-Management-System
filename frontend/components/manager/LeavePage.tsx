"use client";

import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { FormError } from "@/components/ui/Form";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { apiPost } from "@/lib/apiClient";
import { fmtDate, fmtRange, titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";
import { CancelLeaveModal, type Clash, LeaveModal } from "./PeopleModals";

type Row = { id: number; employee: string; employee_id: number; job_title: string; from_date: string; to_date: string; days: number; status: string; reason: string; conflicts: Clash[] };
type Data = { results: Row[]; counts: { pending: number; approved: number; rejected: number; cancelled: number }; employees: { id: number; name: string }[] };
type Tab = "pending" | "approved" | "rejected" | "cancelled";

const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" });

export default function LeavePage() {
  const [tab, setTab] = useState<Tab>("pending");
  const { data, error, loading, reload } = useApi<Data>(`/manager/leave/?status=${tab}`);
  const act = useAction();
  const [form, setForm] = useState<{ leave?: Row } | null>(null);
  const [cancelling, setCancelling] = useState<Row | null>(null);
  const [saved, setSaved] = useState<Clash[] | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);

  async function decide(id: number, decision: "approve" | "reject") {
    const out = await act.run(() => apiPost(`/manager/leave/${id}/decision/`, { decision }));
    if (out) reload();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHead title="Leave" subtitle="Approve or reject time off, or record it yourself. The person is told straight away."
        actions={<Btn onClick={() => { setSaved(null); setForm({}); }} disabled={!data}>Record leave</Btn>} />
      <Tabs label="Leave status" value={tab} onChange={(t) => { setTab(t); setSaved(null); setSavedId(null); }} tabs={[
        { value: "pending", label: "Waiting", count: data?.counts.pending }, { value: "approved", label: "Approved", count: data?.counts.approved }, { value: "rejected", label: "Rejected" }, { value: "cancelled", label: "Cancelled" },
      ]} />
      <FormError message={act.error} />
      {saved && (saved.length === 0 ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">Leave saved and approved{tab === "approved" ? " (highlighted below)" : ""}.</p> : (
        <div className="rounded-lg bg-peach/40 px-3 py-2 text-sm text-burgundy" role="status">
          <p className="font-semibold">Leave saved, but they are still booked on:</p>
          <ul>{saved.map((c, i) => (<li key={i}>{c.project} · {c.role} · {fmtRange(c.from_time, c.to_time)}</li>))}</ul>
        </div>
      ))}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (data.results.length === 0 ? <Empty>No {tab === "pending" ? "requests waiting" : `${tab} requests`}.</Empty> : (
        <ul className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
          {data.results.map((l) => (
            <li key={l.id} ref={l.id === savedId ? (el) => el?.scrollIntoView({ block: "nearest", behavior: "smooth" }) : undefined} className={`rounded-xl border bg-white p-4 ${l.id === savedId ? "border-burgundy ring-2 ring-burgundy/30" : "border-line"}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-charcoal">{l.employee} <span className="font-normal text-muted">· {l.job_title}</span></p>
                  <p className="text-sm text-muted">{fmtDate(l.from_date)}{l.days > 1 ? ` to ${fmtDate(l.to_date)}` : ""} · {l.days} day{l.days > 1 ? "s" : ""}{l.reason ? ` · ${l.reason}` : ""}</p>
                </div>
                {l.status === "pending" ? (
                  <div className="flex gap-2">
                    <Btn small onClick={() => decide(l.id, "approve")} disabled={act.busy}>Approve</Btn>
                    <Btn small variant="danger" onClick={() => decide(l.id, "reject")} disabled={act.busy}>Reject</Btn>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    {l.status === "approved" && l.to_date >= todayIso() && <>
                      <Btn small variant="ghost" onClick={() => { setSaved(null); setForm({ leave: l }); }}>Change</Btn>
                      <Btn small variant="ghost" onClick={() => setCancelling(l)}>Cancel</Btn>
                    </>}
                    <Badge tone={statusTone(l.status)}>{titleCase(l.status)}</Badge>
                  </div>
                )}
              </div>
              {l.conflicts.length > 0 && (
                <div className="mt-3 rounded-lg bg-peach/40 px-3 py-2 text-sm text-burgundy">
                  <p className="font-semibold">This person is booked on work during these dates:</p>
                  <ul>{l.conflicts.map((c, i) => (<li key={i}>{c.project} · {c.role} · {fmtRange(c.from_time, c.to_time)}</li>))}</ul>
                </div>
              )}
            </li>
          ))}
        </ul>
      ))}
      {form && data && <LeaveModal employees={data.employees} employeeId={form.leave?.employee_id} leave={form.leave} onClose={() => setForm(null)} onDone={(c, id) => {
        // Leave recorded here is approved at once, so show the Approved list where it now is.
        setForm(null); setSaved(c); setSavedId(id);
        if (tab === "approved") reload(); else setTab("approved");
      }} />}
      {cancelling && <CancelLeaveModal leave={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); reload(); }} />}
    </div>
  );
}
