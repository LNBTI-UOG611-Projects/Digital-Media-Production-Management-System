"use client";

import Link from "next/link";
import { Card, CardTitle, EmptyState, PageHeader, StatCard, StatusBadge, fmtDate, fmtDay, fmtTime } from "@/components/portal/ui";
import { Loaded, useApi } from "@/components/portal/useApi";
import { getDashboard, todayISO, type Dashboard, type ScheduleItem } from "@/lib/employee";

export default function EmployeeDashboard() {
  const state = useApi(getDashboard);
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Your day at a glance." />
      <Loaded state={state}>{(d) => <DashboardView d={d} />}</Loaded>
    </>
  );
}

function Shift({ s }: { s: ScheduleItem }) {
  return (
    <li className="rounded-lg bg-ivory p-3">
      <p className="font-semibold text-charcoal">
        {fmtTime(s.from_time)}–{fmtTime(s.to_time)} · {s.role_type}
      </p>
      <p className="text-sm text-muted">{s.project_title}</p>
    </li>
  );
}

function DashboardView({ d }: { d: Dashboard }) {
  const today = todayISO();
  const lb = d.leave_balance;
  return (
    <>
      <p className="-mt-4 mb-6 text-sm text-muted">
        {d.profile.job_title}
        {d.profile.manager && ` · Manager: ${d.profile.manager}`}
      </p>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Open tasks"
          value={d.tasks.todo + d.tasks.in_progress}
          hint={d.tasks.overdue ? `${d.tasks.overdue} overdue` : `${d.tasks.in_progress} in progress`}
        />
        <StatCard label="Shifts today" value={d.today.length} hint={`${d.upcoming.length} more coming up`} />
        <StatCard label="Annual leave left" value={`${lb.remaining} days`} hint={`of ${lb.allowance}${lb.pending ? ` · ${lb.pending} pending` : ""}`} />
        <StatCard label="Performance score" value={d.composite_score ? `${Number(d.composite_score).toFixed(1)} / 5` : "–"} hint={d.composite_score ? undefined : "No ratings yet"} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle action={<Link href="/employee/schedule" className="text-sm text-burgundy hover:underline">Full schedule</Link>}>Today</CardTitle>
          {d.today.length === 0 ? (
            <p className="text-sm text-muted">Nothing scheduled today.</p>
          ) : (
            <ul className="space-y-3">
              {d.today.map((s) => (
                <Shift key={s.id} s={s} />
              ))}
            </ul>
          )}
          <h3 className="mb-2 mt-5 text-sm font-semibold text-muted">Coming up</h3>
          {d.upcoming.length === 0 ? (
            <p className="text-sm text-muted">No upcoming shifts.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {d.upcoming.map((s) => (
                <li key={s.id} className="flex justify-between gap-3">
                  <span>
                    {s.project_title} <span className="text-muted">· {s.role_type}</span>
                  </span>
                  <span className="shrink-0 text-muted">
                    {fmtDay(s.from_time)} {fmtTime(s.from_time)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle action={<Link href="/employee/tasks" className="text-sm text-burgundy hover:underline">All tasks</Link>}>Due soon</CardTitle>
          {d.tasks.due_soon.length === 0 ? (
            <EmptyState>No tasks with a due date. Nice!</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {d.tasks.due_soon.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-medium text-charcoal">{t.title}</p>
                    <p className={`text-xs ${t.due_date && t.due_date < today ? "font-semibold text-red-700" : "text-muted"}`}>
                      {t.project_title} · due {t.due_date && fmtDate(t.due_date)}
                      {t.due_date && t.due_date < today && " (overdue)"}
                    </p>
                  </div>
                  <StatusBadge status={t.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {(d.pending_leave_requests > 0 || d.pending_expense_claims > 0) && (
        <Card className="mt-6">
          <CardTitle>Waiting for your manager</CardTitle>
          <ul className="space-y-2 text-sm">
            {d.pending_leave_requests > 0 && (
              <li className="flex justify-between gap-3">
                <span>
                  {d.pending_leave_requests} leave request{d.pending_leave_requests > 1 && "s"} pending
                </span>
                <Link href="/employee/leave" className="text-burgundy hover:underline">View</Link>
              </li>
            )}
            {d.pending_expense_claims > 0 && (
              <li className="flex justify-between gap-3">
                <span>
                  {d.pending_expense_claims} expense claim{d.pending_expense_claims > 1 && "s"} pending
                </span>
                <Link href="/employee/expenses" className="text-burgundy hover:underline">View</Link>
              </li>
            )}
          </ul>
        </Card>
      )}
    </>
  );
}
