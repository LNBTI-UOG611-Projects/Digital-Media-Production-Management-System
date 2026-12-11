"use client";

import { useState } from "react";
import { CalendarCheck, CalendarX, ChevronLeft, ChevronRight, Repeat, X } from "lucide-react";
import Card from "@/components/freelancer/Card";
import { WEEKDAYS, WEEKDAYS_LONG, addDays, addMonths, longDay, monthKey, monthTitle, weekday } from "@/components/freelancer/availability/dates";
import MonthCalendar from "@/components/freelancer/availability/MonthCalendar";
import { formatDate } from "@/components/freelancer/format";
import { inputClass, quietButton, secondaryButton } from "@/components/owner/catalogue/ui";
import KpiCard from "@/components/owner/KpiCard";
import { PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPost } from "@/lib/api";
import type { AvailabilityCalendar, CalendarDay } from "@/lib/types/availability";
import { useApi } from "@/lib/useApi";

type Notice = { ok: boolean; text: string } | null;

export default function AvailabilityPage() {
  const { state, retry, setData } = useApi<AvailabilityCalendar>("/freelancer/availability/");
  const [month, setMonth] = useState<string | null>(null); // null: the month of today
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  // Repeat-weekly tool
  const [weekdays, setWeekdays] = useState<number[]>([6]); // Sunday
  const [until, setUntil] = useState<string | null>(null);
  const [repeatAvailable, setRepeatAvailable] = useState(false);

  if (state.status === "loading") return <PageLoading label="Loading your availability" />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;
  const cal = state.data;

  const byDate = new Map(cal.days.map((d) => [d.date, d]));
  const shown = month ?? cal.today;
  const firstMonth = monthKey(cal.from);
  const lastMonth = monthKey(cal.to);
  const lastDay = addDays(cal.today, cal.max_ahead_days);
  const untilDate = until ?? addMonths(cal.today, 3);

  const monthDays = cal.days.filter((d) => monthKey(d.date) === monthKey(shown) && !d.past);
  const count = (s: CalendarDay["status"]) => monthDays.filter((d) => d.status === s).length;
  const upcoming = cal.days.filter((d) => !d.past && d.bookings.length).flatMap((d) => d.bookings.map((b) => ({ day: d.date, ...b })));
  const nextBookings = upcoming.filter((b, i) => upcoming.findIndex((x) => x.assignment_id === b.assignment_id) === i).slice(0, 5);

  function pick(date: string, extend: boolean) {
    setNotice(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (extend && anchor) {
        const [a, b] = anchor < date ? [anchor, date] : [date, anchor];
        for (let d = a; d <= b; d = addDays(d, 1)) {
          const day = byDate.get(d);
          if (day && !day.past) next.add(d);
        }
      } else if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
    setAnchor(date);
  }

  /** Save, then update the calendar here without loading it again. */
  async function save(dates: string[], available: boolean, done: string) {
    if (dates.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      await apiPost("/freelancer/availability/", { days: dates, available });
      const changed = new Set(dates);
      setData((c) => ({
        ...c,
        days: c.days.map((d) =>
          changed.has(d.date)
            ? { ...d, marked_unavailable: !available, status: d.status === "booked" ? "booked" : available ? "available" : "unavailable" }
            : d,
        ),
      }));
      setSelected(new Set());
      setNotice({ ok: true, text: done });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof ApiError ? err.message : "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  function markSelected(available: boolean) {
    const dates = [...selected].sort();
    const n = dates.length;
    save(dates, available, `${n} day${n === 1 ? "" : "s"} marked ${available ? "available" : "unavailable"}.`);
  }

  function applyRepeat() {
    const dates: string[] = [];
    let skipped = 0;
    for (let d = cal.today; d <= untilDate && d <= lastDay; d = addDays(d, 1)) {
      if (!weekdays.includes(weekday(d))) continue;
      const day = byDate.get(d);
      if (!repeatAvailable && day?.status === "booked") skipped++;
      else dates.push(d);
    }
    if (dates.length > 200) {
      setNotice({ ok: false, text: `That is ${dates.length} days. Choose an earlier "until" date (up to 200 days at a time).` });
      return;
    }
    const names = weekdays.slice().sort().map((w) => WEEKDAYS_LONG[w] + "s").join(", ");
    save(
      dates,
      repeatAvailable,
      `${names} until ${formatDate(untilDate, true)} marked ${repeatAvailable ? "available" : "unavailable"}.` +
        (skipped ? ` ${skipped} booked day${skipped === 1 ? " was" : "s were"} left as they are.` : ""),
    );
  }

  const selectedBooked = [...selected].filter((d) => byDate.get(d)?.status === "booked").length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="font-display text-3xl text-burgundy">Availability</h1>
        <p className="text-muted">
          Mark the days you cannot work. Every other day counts as available, and the studio sees this when planning crew.
        </p>
      </div>

      {!cal.can_edit && (
        <p className="rounded-lg border border-line border-l-4 border-l-burgundy bg-white p-4">Your account cannot change its availability.</p>
      )}

      <section aria-label={`Summary for ${monthTitle(shown)}`} className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Available" value={`${count("available")}`} note={`Days left in ${monthTitle(shown)}`} />
        <KpiCard label="Unavailable" value={`${count("unavailable")}`} note="Days you marked off" />
        <KpiCard label="Booked" value={`${count("booked")}`} note="Days with Lova jobs" />
      </section>

      <div aria-live="polite">
        {notice && (
          <p className={`rounded-md border border-line border-l-4 bg-white p-3 text-sm ${notice.ok ? "border-l-gold" : "border-l-burgundy font-semibold"}`}>
            {notice.text}
          </p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <section className="rounded-lg border border-line bg-white p-4 sm:p-5" aria-labelledby="month-title">
          <div className="mb-4 flex items-center justify-between gap-3">
            <button
              type="button"
              className={quietButton}
              onClick={() => setMonth(addMonths(shown, -1))}
              disabled={monthKey(shown) <= firstMonth}
              aria-label="Previous month"
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <h2 id="month-title" className="font-display text-2xl text-burgundy" aria-live="polite">{monthTitle(shown)}</h2>
            <button
              type="button"
              className={quietButton}
              onClick={() => setMonth(addMonths(shown, 1))}
              disabled={monthKey(shown) >= lastMonth}
              aria-label="Next month"
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>

          <MonthCalendar month={shown} days={byDate} today={cal.today} selected={selected} canEdit={cal.can_edit} onPick={pick} />

          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted" aria-label="Key">
            <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-line bg-white" aria-hidden="true" /> Available</li>
            <li className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-burgundy/30 bg-[repeating-linear-gradient(135deg,transparent_0_3px,rgba(112,21,18,0.2)_3px_6px)]" aria-hidden="true" /> Unavailable
            </li>
            <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-gold bg-gold/20" aria-hidden="true" /> Booked</li>
            {cal.can_edit && <li>Tip: hold Shift and click to select a range of days.</li>}
          </ul>
        </section>

        <aside className="space-y-4" aria-label="Tools">
          {cal.can_edit && (
            <Card title="Selected days">
              {selected.size === 0 ? (
                <p className="text-sm text-muted">Click days in the calendar to select them.</p>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm">
                    <span className="font-semibold">{selected.size} day{selected.size === 1 ? "" : "s"}</span> selected
                    {selected.size === 1 && `: ${longDay([...selected][0])}`}
                  </p>
                  {selectedBooked > 0 && (
                    <p className="text-sm text-burgundy">
                      {selectedBooked} of them {selectedBooked === 1 ? "is" : "are"} booked. Booked days cannot be marked unavailable.
                    </p>
                  )}
                  <div className="flex flex-col gap-2">
                    <Button className="inline-flex items-center justify-center gap-2" disabled={busy || selectedBooked > 0} onClick={() => markSelected(false)}>
                      <CalendarX size={18} aria-hidden="true" /> Mark unavailable
                    </Button>
                    <button type="button" className={`${secondaryButton} justify-center`} disabled={busy} onClick={() => markSelected(true)}>
                      <CalendarCheck size={16} aria-hidden="true" /> Mark available
                    </button>
                    <button type="button" className={`${quietButton} justify-center`} onClick={() => setSelected(new Set())}>
                      <X size={16} aria-hidden="true" /> Clear selection
                    </button>
                  </div>
                </div>
              )}
            </Card>
          )}

          {cal.can_edit && (
            <Card title="Repeat every week">
              <fieldset>
                <legend className="mb-2 text-sm text-muted">For example, if you never work on Sundays.</legend>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((w, i) => (
                    <label
                      key={w}
                      className={`cursor-pointer rounded-md border px-2 py-1 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-burgundy ${
                        weekdays.includes(i) ? "border-burgundy bg-burgundy text-white" : "border-line bg-white"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={weekdays.includes(i)}
                        onChange={() => setWeekdays((ws) => (ws.includes(i) ? ws.filter((x) => x !== i) : [...ws, i]))}
                      />
                      <abbr title={WEEKDAYS_LONG[i]} className="no-underline">{w}</abbr>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="mt-3 block text-sm">
                <span className="mb-1 block font-semibold">Until</span>
                <input
                  type="date"
                  value={untilDate}
                  min={cal.today}
                  max={lastDay}
                  onChange={(e) => setUntil(e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="mt-3 block text-sm">
                <span className="mb-1 block font-semibold">Mark as</span>
                <select value={repeatAvailable ? "yes" : "no"} onChange={(e) => setRepeatAvailable(e.target.value === "yes")} className={inputClass}>
                  <option value="no">Unavailable</option>
                  <option value="yes">Available</option>
                </select>
              </label>
              <button
                type="button"
                className={`${secondaryButton} mt-3 w-full justify-center`}
                disabled={busy || weekdays.length === 0 || !untilDate}
                onClick={applyRepeat}
              >
                <Repeat size={16} aria-hidden="true" /> Apply
              </button>
            </Card>
          )}

          <Card title="Coming up">
            {nextBookings.length === 0 ? (
              <p className="text-sm text-muted">No bookings yet.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {nextBookings.map((b) => (
                  <li key={b.assignment_id}>
                    <p className="font-semibold">{b.role_title}</p>
                    <p className="text-muted">{b.project_title} · {formatDate(b.day, true)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
