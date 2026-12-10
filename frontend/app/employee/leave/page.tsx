"use client";

import { useState, type FormEvent } from "react";
import { Button, Card, CardTitle, EmptyState, Field, Notice, PageHeader, StatCard, StatusBadge, fmtDate, inputClass, label } from "@/components/portal/ui";
import { ErrorText, Loaded, useApi } from "@/components/portal/useApi";
import { ApiError } from "@/lib/api";
import { getLeaveBalance, getLeaveRequests, requestLeave, type LeaveType } from "@/lib/employee";

const TYPES: LeaveType[] = ["annual", "sick", "casual", "unpaid"];
const EMPTY = { leave_type: "annual" as LeaveType, from_date: "", to_date: "", reason: "" };
type Form = typeof EMPTY;

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

export default function LeavePage() {
  const state = useApi(async () => {
    const [requests, balance] = await Promise.all([getLeaveRequests(), getLeaveBalance()]);
    return { requests, balance };
  });
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Form | "form", string>>>({});
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");

  const days = form.from_date && form.to_date && form.to_date >= form.from_date ? daysBetween(form.from_date, form.to_date) : 0;

  const set = (k: keyof Form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined, form: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: typeof errors = {};
    if (!form.from_date) found.from_date = "Choose the first day.";
    if (!form.to_date) found.to_date = "Choose the last day.";
    else if (form.from_date && form.to_date < form.from_date) found.to_date = "The last day cannot be before the first day.";
    setErrors(found);
    if (Object.keys(found).length) return;

    setSending(true);
    try {
      const created = await requestLeave(form);
      const balance = await getLeaveBalance().catch(() => null);
      state.setData((d) => d && { requests: [created, ...d.requests], balance: balance ?? d.balance });
      setForm(EMPTY);
      setNotice(`Leave request for ${created.days} day${created.days === 1 ? "" : "s"} sent to your manager.`);
    } catch (err) {
      if (err instanceof ApiError) {
        const { non_field_errors, ...fields } = err.fields;
        setErrors({ ...fields, form: non_field_errors ?? (Object.keys(fields).length ? undefined : err.message) });
      } else setErrors({ form: "Could not send the request. Please try again." });
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <PageHeader title="Leave" subtitle="Check your balance and request time off. Your manager approves each request." />
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}

      <Loaded state={state}>
        {({ requests, balance: b }) => {
          const year = String(b.year);
          const taken = (t: LeaveType) =>
            requests.filter((r) => r.leave_type === t && r.status === "approved" && r.from_date.startsWith(year)).reduce((s, r) => s + r.days, 0);
          return (
            <>
              <div className="mb-6 grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-line bg-white p-5">
                  <p className="text-sm text-muted">Annual leave {b.year}</p>
                  <p className="mt-1 font-display text-3xl font-bold text-burgundy">
                    {b.remaining} <span className="text-base font-normal text-muted">/ {b.allowance} days left</span>
                  </p>
                  <div className="mt-3 h-1.5 rounded-full bg-line/60">
                    <div className="h-1.5 rounded-full bg-gold" style={{ width: `${b.allowance ? (b.remaining / b.allowance) * 100 : 0}%` }} />
                  </div>
                  {b.pending > 0 && <p className="mt-2 text-xs text-muted">{b.pending} day{b.pending > 1 && "s"} waiting for approval</p>}
                </div>
                <StatCard label={`Sick leave taken in ${b.year}`} value={`${taken("sick")} days`} />
                <StatCard label={`Casual leave taken in ${b.year}`} value={`${taken("casual")} days`} />
              </div>

              <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
                <Card className="h-fit">
                  <CardTitle>Request leave</CardTitle>
                  <form onSubmit={submit} noValidate className="space-y-4">
                    {errors.form && <ErrorText>{errors.form}</ErrorText>}
                    <Field label="Type" htmlFor="leave_type" error={errors.leave_type}>
                      <select id="leave_type" value={form.leave_type} onChange={set("leave_type")} className={inputClass}>
                        {TYPES.map((t) => (
                          <option key={t} value={t}>{label(t)}</option>
                        ))}
                      </select>
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="From" htmlFor="from_date" error={errors.from_date}>
                        <input id="from_date" type="date" value={form.from_date} onChange={set("from_date")} className={inputClass} />
                      </Field>
                      <Field label="To" htmlFor="to_date" error={errors.to_date}>
                        <input id="to_date" type="date" min={form.from_date || undefined} value={form.to_date} onChange={set("to_date")} className={inputClass} />
                      </Field>
                    </div>
                    {days > 0 && <p className="text-sm text-muted">{days} day{days === 1 ? "" : "s"}</p>}
                    <Field label="Reason (optional)" htmlFor="reason" error={errors.reason}>
                      <textarea id="reason" rows={3} value={form.reason} onChange={set("reason")} className={inputClass} />
                    </Field>
                    <Button type="submit" disabled={sending} className="w-full">
                      {sending ? "Sending…" : "Send request"}
                    </Button>
                  </form>
                </Card>

                <Card className="overflow-x-auto p-0">
                  <h2 className="px-5 pt-5 font-semibold text-charcoal">My requests</h2>
                  {requests.length === 0 ? (
                    <div className="p-5"><EmptyState>You have not requested any leave yet.</EmptyState></div>
                  ) : (
                    <table className="mt-3 w-full min-w-[32rem] text-sm">
                      <thead className="bg-ivory text-left text-muted">
                        <tr>
                          <th className="px-5 py-2 font-medium">Type</th>
                          <th className="px-5 py-2 font-medium">Dates</th>
                          <th className="px-5 py-2 font-medium">Days</th>
                          <th className="px-5 py-2 font-medium">Reason</th>
                          <th className="px-5 py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {requests.map((r) => (
                          <tr key={r.id}>
                            <td className="px-5 py-3">{label(r.leave_type)}</td>
                            <td className="px-5 py-3">
                              {fmtDate(r.from_date)}
                              {r.to_date !== r.from_date && ` – ${fmtDate(r.to_date)}`}
                            </td>
                            <td className="px-5 py-3">{r.days}</td>
                            <td className="px-5 py-3 text-muted">{r.reason || "–"}</td>
                            <td className="px-5 py-3"><StatusBadge status={r.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </Card>
              </div>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
