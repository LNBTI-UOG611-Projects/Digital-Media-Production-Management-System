"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { KpiCard } from "@/components/manager/KpiCard";
import { ScheduleGrid } from "@/components/manager/ScheduleGrid";
import { getManagerDashboard, type ManagerDashboardData } from "@/lib/manager";

const primaryBtn = "rounded-lg bg-burgundy px-4 py-2 text-sm font-semibold text-white transition hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2";
const outlineBtn = "rounded-lg border border-burgundy px-4 py-2 text-sm font-semibold text-burgundy transition hover:bg-burgundy hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-burgundy";

/** The date (YYYY-MM-DD) that is `weeks` weeks from today, in the visitor's own time zone. */
function dateForWeekOffset(weeks: number) {
  const d = new Date();
  d.setDate(d.getDate() + weeks * 7);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type Result = { key: string; data?: ManagerDashboardData; error?: string };

export default function ManagerDashboard() {
  const [weekOffset, setWeekOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = `${weekOffset}:${reload}`;

  useEffect(() => {
    let cancelled = false;
    getManagerDashboard(weekOffset === 0 ? undefined : dateForWeekOffset(weekOffset))
      .then((data) => !cancelled && setResult({ key, data }))
      .catch((e: Error) => !cancelled && setResult({ key, error: e.message }));
    return () => { cancelled = true; };
  }, [key, weekOffset]);

  const loading = result?.key !== key;
  const data = result?.data;
  const error = !loading ? result?.error : undefined;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-charcoal">Team overview</h1>
          <p className="text-muted" aria-live="polite">{data ? `Week of ${data.week.label}` : "Loading…"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="group" aria-label="Change week">
            <button type="button" className={outlineBtn} onClick={() => setWeekOffset((w) => w - 1)} aria-label="Previous week">←</button>
            <button type="button" className={outlineBtn} onClick={() => setWeekOffset(0)} disabled={weekOffset === 0}>This week</button>
            <button type="button" className={outlineBtn} onClick={() => setWeekOffset((w) => w + 1)} aria-label="Next week">→</button>
          </div>
          <Link href="/manager/job-board/new" className={outlineBtn}>Post open role</Link>
          <Link href="/manager/schedule/assign" className={primaryBtn}>Assign crew</Link>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-burgundy bg-peach/30 px-4 py-3 text-burgundy">
          <span>{error}</span>
          <button type="button" className={outlineBtn} onClick={() => setReload((r) => r + 1)}>Try again</button>
        </div>
      )}

      {!data && !error && (
        <div className="grid animate-pulse gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (<div key={i} className="h-32 rounded-xl border border-line bg-white" />))}
        </div>
      )}

      {data && (
        <div className={`space-y-5 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {data.kpis.map((k) => (<KpiCard key={k.label} kpi={k} />))}
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card title="Team schedule" className="xl:col-span-2" action={<Link href="/manager/schedule" className="text-sm font-semibold text-burgundy hover:underline">Open calendar</Link>}>
              <ScheduleGrid days={data.days} rows={data.schedule} />
            </Card>

            <Card title="Pending actions">
              <ul>
                {data.pending_actions.map((a) => (
                  <li key={a.label} className="border-b border-line last:border-0">
                    <Link href={a.href} className="flex items-center justify-between gap-3 py-3 text-sm hover:text-burgundy focus:outline-none focus-visible:underline">
                      <span className={a.count === 0 ? "text-muted" : ""}>{a.label}</span>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${a.count === 0 ? "bg-line text-muted" : "bg-peach text-charcoal"}`}>{a.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card title="Workload this week">
              {data.workload.length === 0 ? (
                <p className="py-4 text-sm text-muted">No employees yet.</p>
              ) : (
                <ul className="space-y-3">
                  {data.workload.map((w) => (
                    <li key={w.name}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>{w.name}</span>
                        <span className={w.percent >= 90 ? "font-semibold text-burgundy" : "text-muted"}>
                          {w.percent}%{w.percent >= 90 ? " (overloaded)" : ""}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={w.percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${w.name} workload`}>
                        <div className={`h-full rounded-full ${w.percent >= 90 ? "bg-burgundy" : "bg-gold"}`} style={{ width: `${w.percent}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Freelancer applications" action={<Link href="/manager/job-board" className="text-sm font-semibold text-burgundy hover:underline">View all</Link>}>
              {data.applicants.length === 0 ? (
                <p className="py-4 text-sm text-muted">No open applications.</p>
              ) : (
                <ul>
                  {data.applicants.map((a) => (
                    <li key={`${a.name}-${a.role}-${a.project}`} className="flex items-center justify-between gap-3 border-b border-line py-3 last:border-0">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-charcoal">{a.name}</p>
                        <p className="truncate text-xs text-muted">{a.role} · {a.tier} · {a.rate}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-burgundy">{Math.round(a.match)}%</p>
                        <p className="text-[11px] text-muted">match</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card id="at-risk" title="Projects at risk" className="scroll-mt-24">
              {data.at_risk.length === 0 ? (
                <p className="py-4 text-sm text-muted">Nothing at risk right now.</p>
              ) : (
                <ul>
                  {data.at_risk.map((p) => (
                    <li key={p.title} className="border-b border-line py-3 last:border-0">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-semibold text-charcoal">{p.title}</p>
                        <span className="shrink-0 rounded-full bg-burgundy px-2.5 py-0.5 text-xs font-semibold text-white">At risk</span>
                      </div>
                      <p className="mt-1 text-sm text-muted">{p.reason}</p>
                      <p className="mt-0.5 text-xs text-muted">{p.due}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
