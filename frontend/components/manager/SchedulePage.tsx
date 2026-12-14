"use client";
// Manager > Schedule. The month view uses the same calendar design as the freelancer availability page;
// the week view keeps the people-by-day crew grid.

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, iso, longDay, monthKey, monthTitle } from "@/components/freelancer/availability/dates";
import Card from "@/components/freelancer/Card";
import { ScheduleGrid } from "@/components/manager/ScheduleGrid";
import { quietButton } from "@/components/owner/catalogue/ui";
import KpiCard from "@/components/owner/KpiCard";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card as PlainCard } from "@/components/ui/Card";
import { KEY_SWATCH, MonthCalendar, type CalendarCell } from "@/components/ui/MonthCalendar";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { fmtRange, titleCase } from "@/lib/format";
import type { ScheduleRow } from "@/lib/manager";
import { useApi } from "@/lib/useApiClient";

type WeekData = {
  week: { label: string; start: string };
  days: string[];
  schedule: ScheduleRow[];
  assignments: { project: string; project_id: number; role: string; person: string; from_time: string; to_time: string; status: string }[];
  bookings: { kind: string; what: string; project: string; project_id: number; from_time: string; to_time: string; status: string }[];
};

type Job = { person: string; role: string; project: string; project_id: number; from_time: string; to_time: string; type: "shoot" | "edit" };
type Day = {
  date: string; jobs: Job[]; leave: string[]; conflicts: string[];
  bookings: { kind: string; what: string; project: string; project_id: number }[];
};
type MonthData = { month: string; from: string; to: string; today: string; days: Day[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function cellFor(d: Day, today: string): CalendarCell {
  const projects = [...new Set(d.jobs.map((j) => j.project))];
  const parts = [
    d.jobs.length ? plural(d.jobs.length, "job") : "",
    d.conflicts.length ? `${d.conflicts.join(", ")} double booked` : "",
    d.leave.length ? `${plural(d.leave.length, "person", "people")} on leave` : "",
    d.bookings.length ? plural(d.bookings.length, "equipment or studio booking") : "",
  ].filter(Boolean);
  return {
    tone: d.conflicts.length ? "conflict" : d.jobs.length ? "busy" : d.leave.length ? "off" : "plain",
    label: d.conflicts.length ? "Double booked" : projects.length === 1 ? projects[0] : d.jobs.length ? plural(d.jobs.length, "job") : undefined,
    note: d.leave.length ? `${d.leave.length} on leave` : undefined,
    description: parts.join(", ") || "nothing booked",
    past: d.date < today,
  };
}

function MonthView() {
  const [month, setMonth] = useState<string | null>(null); // null: this month
  const [picked, setPicked] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<MonthData>(`/manager/schedule/?month=${monthKey(month ?? iso(new Date()))}`);

  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Loading />;
  const shown = month ?? data.month;
  const inMonth = data.days.filter((d) => monthKey(d.date) === monthKey(shown));
  const byDate = new Map(data.days.map((d) => [d.date, cellFor(d, data.today)]));
  const selected = picked && monthKey(picked) === monthKey(shown) ? picked : monthKey(data.today) === monthKey(shown) ? data.today : null;
  const day = selected ? data.days.find((d) => d.date === selected) : undefined;
  const go = (n: number) => { setMonth(addMonths(shown, n)); setPicked(null); };

  return (
    <div className={`space-y-6 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
      <section aria-label={`Summary for ${monthTitle(shown)}`} className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Days with jobs" value={`${inMonth.filter((d) => d.jobs.length).length}`} note={`In ${monthTitle(shown)}`} />
        <KpiCard label="Double bookings" value={`${inMonth.filter((d) => d.conflicts.length).length}`} note="Days where someone has two jobs at once" />
        <KpiCard label="Leave" value={`${inMonth.reduce((n, d) => n + d.leave.length, 0)}`} note="Person-days of approved leave" />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <section className="rounded-lg border border-line bg-white p-4 sm:p-5" aria-labelledby="month-title">
          <div className="mb-4 flex items-center justify-between gap-3">
            <button type="button" className={quietButton} onClick={() => go(-1)} aria-label="Previous month"><ChevronLeft size={20} aria-hidden="true" /></button>
            <div className="flex items-center gap-3">
              <h2 id="month-title" className="font-display text-2xl text-burgundy" aria-live="polite">{monthTitle(shown)}</h2>
              {monthKey(shown) !== monthKey(data.today) && (
                <button type="button" className={quietButton} onClick={() => { setMonth(null); setPicked(null); }}>Today</button>
              )}
            </div>
            <button type="button" className={quietButton} onClick={() => go(1)} aria-label="Next month"><ChevronRight size={20} aria-hidden="true" /></button>
          </div>

          <MonthCalendar label="Team schedule" month={shown} today={data.today} days={byDate} selected={selected} onSelect={setPicked} />

          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted" aria-label="Key">
            <li className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${KEY_SWATCH.plain}`} aria-hidden="true" /> Nothing booked</li>
            <li className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${KEY_SWATCH.busy}`} aria-hidden="true" /> Jobs</li>
            <li className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${KEY_SWATCH.off}`} aria-hidden="true" /> Only leave</li>
            <li className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${KEY_SWATCH.conflict}`} aria-hidden="true" /> Someone double booked</li>
            <li>Click a day to see who is working.</li>
          </ul>
        </section>

        <aside className="space-y-4" aria-label="Selected day" aria-live="polite">
          {!day ? (
            <Card title="Pick a day"><p className="text-sm text-muted">Click a day in the calendar to see its jobs, leave and bookings.</p></Card>
          ) : (
            <Card title={longDay(day.date)}>
              <div className="space-y-4 text-sm">
                {day.conflicts.length > 0 && (
                  <p className="rounded-md border border-line border-l-4 border-l-burgundy bg-white p-2 font-semibold text-burgundy">
                    {day.conflicts.join(", ")} {day.conflicts.length === 1 ? "has" : "have"} two jobs at the same time.
                  </p>
                )}
                <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Jobs</h3>
                  {day.jobs.length === 0 ? <p className="text-muted">No jobs.</p> : (
                    <ul className="space-y-2">
                      {day.jobs.map((j, i) => (
                        <li key={i}>
                          <p><span className="font-semibold">{j.person}</span> · {j.role}</p>
                          <p className="text-xs text-muted">
                            <Link href={`/manager/projects/${j.project_id}`} className="text-burgundy hover:underline">{j.project}</Link> · {fmtRange(j.from_time, j.to_time)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">On leave</h3>
                  <p className={day.leave.length ? "" : "text-muted"}>{day.leave.length ? day.leave.join(", ") : "Nobody."}</p>
                </div>
                <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Equipment and studios</h3>
                  {day.bookings.length === 0 ? <p className="text-muted">Nothing booked.</p> : (
                    <ul className="space-y-1">
                      {day.bookings.map((b, i) => (
                        <li key={i}>
                          {titleCase(b.what)} <span className="text-xs text-muted">({b.kind}) · <Link href={`/manager/projects/${b.project_id}`} className="text-burgundy hover:underline">{b.project}</Link></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

function dateForWeek(weeks: number) {
  const d = new Date();
  d.setDate(d.getDate() + weeks * 7);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function WeekView() {
  const [offset, setOffset] = useState(0);
  const [date, setDate] = useState<string | undefined>(undefined);
  const { data, error, loading, reload } = useApi<WeekData>(`/manager/schedule/${date ? `?date=${date}` : ""}`);
  const go = (next: number) => { setOffset(next); setDate(next === 0 ? undefined : dateForWeek(next)); };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl text-burgundy">{data ? `Week of ${data.week.label}` : "Loading…"}</h2>
        <div className="flex gap-1" role="group" aria-label="Change week">
          <Btn variant="outline" onClick={() => go(offset - 1)} aria-label="Previous week">←</Btn>
          <Btn variant="outline" onClick={() => go(0)} disabled={offset === 0}>This week</Btn>
          <Btn variant="outline" onClick={() => go(offset + 1)} aria-label="Next week">→</Btn>
        </div>
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (
        <div className={`space-y-5 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <PlainCard title="Who is working"><ScheduleGrid days={data.days} rows={data.schedule} /></PlainCard>
          <div className="grid gap-5 lg:grid-cols-2">
            <PlainCard title="Jobs this week">
              {data.assignments.length === 0 && <Empty>No jobs this week.</Empty>}
              <ul className="divide-y divide-line">
                {data.assignments.map((a, i) => (
                  <li key={i} className="py-2 text-sm">
                    <p><span className="font-semibold text-charcoal">{a.person}</span> · {a.role}</p>
                    <p className="text-xs text-muted"><Link href={`/manager/projects/${a.project_id}`} className="text-burgundy hover:underline">{a.project}</Link> · {fmtRange(a.from_time, a.to_time)} · <Badge tone={statusTone(a.status)}>{titleCase(a.status)}</Badge></p>
                  </li>
                ))}
              </ul>
            </PlainCard>
            <PlainCard title="Equipment and studio bookings">
              {data.bookings.length === 0 && <Empty>Nothing booked this week.</Empty>}
              <ul className="divide-y divide-line">
                {data.bookings.map((b, i) => (
                  <li key={i} className="py-2 text-sm">
                    <p><span className="font-semibold text-charcoal">{titleCase(b.what)}</span> <Badge tone="neutral">{b.kind}</Badge></p>
                    <p className="text-xs text-muted"><Link href={`/manager/projects/${b.project_id}`} className="text-burgundy hover:underline">{b.project}</Link> · {fmtRange(b.from_time, b.to_time)}</p>
                  </li>
                ))}
              </ul>
            </PlainCard>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SchedulePage() {
  const [view, setView] = useState<"month" | "week">("month");
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-burgundy">Schedule</h1>
          <p className="text-muted">Who is working when, who is on leave, and what is booked. Double bookings are marked.</p>
        </div>
        <Link href="/manager/projects" className="rounded-lg bg-burgundy px-4 py-2 text-sm font-semibold text-white hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2">Assign crew</Link>
      </div>
      <Tabs label="Calendar view" value={view} onChange={setView} tabs={[{ value: "month", label: "Month" }, { value: "week", label: "Week (by person)" }]} />
      {view === "month" ? <MonthView /> : <WeekView />}
    </div>
  );
}
