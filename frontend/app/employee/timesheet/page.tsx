"use client";

import { useState, type FormEvent } from "react";
import { Badge, Button, Card, CardTitle, EmptyState, Field, Notice, PageHeader, StatCard, StatusBadge, fmtDay, fmtTime, inputClass } from "@/components/portal/ui";
import { ErrorText, Loaded, fieldErrors, useApi } from "@/components/portal/useApi";
import { checkIn, getSchedule, getTimesheets, logHours, todayISO, type ScheduleItem } from "@/lib/employee";

const EARLY_MS = 2 * 60 * 60 * 1000; // the API opens check-in 2 hours before the start
const RANGES = [
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
];

const hoursText = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")} h`;

export default function TimesheetPage() {
  const [range, setRange] = useState(30);
  // Dates and the clock are read once per load, not during render.
  const state = useApi(async () => {
    const today = todayISO();
    const weekday = (new Date().getDay() + 6) % 7; // Monday = 0
    const [entries, schedule] = await Promise.all([getTimesheets(todayISO(-(range - 1)), today), getSchedule(today, today)]);
    return { entries, shoots: schedule.results, today, weekStart: todayISO(-weekday), loadedAt: Date.now() };
  }, [range]);

  const [form, setForm] = useState({ day: todayISO(), hours: "" });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [checkInError, setCheckInError] = useState("");

  const set = (k: "day" | "hours") => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined, form: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    const h = Number(form.hours);
    if (!form.day) found.day = "Choose the day.";
    else if (form.day > todayISO()) found.day = "You cannot log hours for a future day.";
    else if (state.data?.entries.some((t) => t.day === form.day)) found.day = "You have already logged hours for this day.";
    if (!form.hours) found.hours = "Enter the hours you worked.";
    else if (!(h > 0 && h <= 24)) found.hours = "Hours must be more than 0 and at most 24.";
    setErrors(found);
    if (Object.keys(found).length) return;

    setSending(true);
    try {
      const created = await logHours({ day: form.day, hours: String(h) });
      state.setData((d) => d && { ...d, entries: [created, ...d.entries].sort((a, b) => b.day.localeCompare(a.day)) });
      setForm({ day: todayISO(), hours: "" });
      setNotice(`Logged ${hoursText(Number(created.hours))} for ${fmtDay(created.day)}.`);
    } catch (err) {
      setErrors(fieldErrors(err, "Could not save your hours. Please try again."));
    } finally {
      setSending(false);
    }
  }

  async function doCheckIn(s: ScheduleItem) {
    setBusy(s.id);
    setCheckInError("");
    try {
      const res = await checkIn(s.id);
      state.setData((d) => d && { ...d, shoots: d.shoots.map((x) => (x.id === s.id ? { ...x, checked_in: true, status: "in_progress" } : x)) });
      setNotice(`Checked in for ${s.project_title} at ${fmtTime(res.check_in)}${res.late ? " (after the start time)" : ""}.`);
    } catch (err) {
      setCheckInError(fieldErrors(err, "Check-in failed.").form ?? "Check-in failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Timesheet & check-in"
        subtitle="Check in when you arrive for a shoot, and log the hours you work each day."
        action={
          <select aria-label="Period" value={range} onChange={(e) => setRange(Number(e.target.value))} className={`${inputClass} w-auto`}>
            {RANGES.map((r) => (
              <option key={r.days} value={r.days}>{r.label}</option>
            ))}
          </select>
        }
      />
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}

      <Loaded state={state}>
        {({ entries, shoots, today, weekStart, loadedAt: now }) => {
          const total = (list: typeof entries) => list.reduce((sum, t) => sum + Number(t.hours), 0);
          const week = total(entries.filter((t) => t.day >= weekStart));
          const period = total(entries);
          const loggedToday = entries.find((t) => t.day === today);
          return (
            <>
              <div className="mb-6 grid gap-4 sm:grid-cols-3">
                <StatCard label="This week" value={hoursText(week)} hint="Since Monday" />
                <StatCard label={RANGES.find((r) => r.days === range)?.label ?? "Period"} value={hoursText(period)} hint={`${entries.length} day${entries.length === 1 ? "" : "s"} logged`} />
                <StatCard
                  label="Today"
                  value={loggedToday ? hoursText(Number(loggedToday.hours)) : "Not logged"}
                  hint={entries.length ? `Average ${hoursText(Math.round((period / entries.length) * 100) / 100)} a day` : undefined}
                />
              </div>

              <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
                <div className="space-y-6">
                  <Card>
                    <CardTitle>Today&apos;s shoots</CardTitle>
                    {checkInError && <div className="mb-3"><ErrorText>{checkInError}</ErrorText></div>}
                    {shoots.length === 0 ? (
                      <p className="text-sm text-muted">Nothing scheduled today, so there is nothing to check in to.</p>
                    ) : (
                      <ul className="space-y-3">
                        {shoots.map((s) => {
                          const start = Date.parse(s.from_time);
                          const end = Date.parse(s.to_time);
                          const open = now >= start - EARLY_MS && now <= end;
                          return (
                            <li key={s.id} className="rounded-lg border border-line p-3">
                              <p className="font-semibold text-charcoal">{s.project_title}</p>
                              <p className="text-sm text-muted">
                                {s.role_type} · {fmtTime(s.from_time)} – {fmtTime(s.to_time)}
                              </p>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <StatusBadge status={s.status} />
                                {s.checked_in ? (
                                  <Badge tone="good">✓ Checked in</Badge>
                                ) : open ? (
                                  <Button disabled={busy === s.id} onClick={() => doCheckIn(s)}>
                                    {busy === s.id ? "Checking in…" : "Check in"}
                                  </Button>
                                ) : now < start - EARLY_MS ? (
                                  <span className="text-xs text-muted">Check-in opens at {fmtTime(new Date(start - EARLY_MS).toISOString())}</span>
                                ) : (
                                  <span className="text-xs text-muted">This shoot has ended</span>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Card>

                  <Card>
                    <CardTitle>Log hours</CardTitle>
                    <form onSubmit={submit} noValidate className="space-y-4">
                      {errors.form && <ErrorText>{errors.form}</ErrorText>}
                      <Field label="Day" htmlFor="day" error={errors.day}>
                        <input id="day" type="date" max={today} value={form.day} onChange={set("day")} className={inputClass} />
                      </Field>
                      <Field label="Hours worked" htmlFor="hours" hint="Up to 24, in steps of a quarter hour" error={errors.hours}>
                        <input id="hours" type="number" inputMode="decimal" min="0.25" max="24" step="0.25" value={form.hours} onChange={set("hours")} className={inputClass} />
                      </Field>
                      <Button type="submit" disabled={sending} className="w-full">
                        {sending ? "Saving…" : "Log hours"}
                      </Button>
                      <p className="text-xs text-muted">You can log one entry per day. Ask your manager if an entry needs correcting.</p>
                    </form>
                  </Card>
                </div>

                <Card className="h-fit overflow-x-auto p-0">
                  <h2 className="px-5 pt-5 font-semibold text-charcoal">My timesheet</h2>
                  {entries.length === 0 ? (
                    <div className="p-5"><EmptyState>No hours logged in this period.</EmptyState></div>
                  ) : (
                    <table className="mt-3 w-full min-w-[24rem] text-sm">
                      <thead className="bg-ivory text-left text-muted">
                        <tr>
                          <th className="px-5 py-2 font-medium">Day</th>
                          <th className="px-5 py-2 text-right font-medium">Hours</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {entries.map((t) => (
                          <tr key={t.id}>
                            <td className="px-5 py-3">
                              {fmtDay(t.day)} {t.day === today && <Badge tone="info">Today</Badge>}
                            </td>
                            <td className="px-5 py-3 text-right tabular-nums">{hoursText(Number(t.hours))}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t border-line font-semibold">
                        <tr>
                          <td className="px-5 py-3">Total</td>
                          <td className="px-5 py-3 text-right tabular-nums">{hoursText(period)}</td>
                        </tr>
                      </tfoot>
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
