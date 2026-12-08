"use client";

import { Button } from "@/components/ui/Button";
import BarList from "@/components/owner/BarList";
import Card from "@/components/owner/Card";
import KpiCard from "@/components/owner/KpiCard";
import { formatLkr } from "@/components/owner/format";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { OwnerDashboard } from "@/lib/types/dashboard";
import { useApi } from "@/lib/useApi";

function greeting() {
  const hour = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Colombo" }));
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Colombo" });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default function OwnerDashboardPage() {
  const { state, retry } = useApi<OwnerDashboard>("/owner/dashboard/");

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;

  const { user, kpis, pipeline, alerts, approvals, todays_schedule, profit_by_project } = state.data;

  const pipelineBars = pipeline.map((p) => ({ label: p.label, value: p.count, display: `${p.count}` }));
  const profitBars = profit_by_project.map((p) => ({
    label: p.title,
    value: Math.max(p.profit, 0),
    display: formatLkr(p.profit),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-burgundy">{greeting()}, {user.name}</h1>
          <p className="text-muted">Here is where the studio stands today.</p>
        </div>
        <Button>New quotation</Button>
      </div>

      <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Revenue this month"
          value={formatLkr(kpis.revenue_this_month)}
          note={`Verified payments from ${plural(kpis.revenue_project_count, "project")}`}
        />
        <KpiCard label="Active projects" value={`${kpis.active_projects}`} note="Confirmed, shooting or editing" />
        <KpiCard label="Pending approvals" value={`${kpis.pending_approvals}`} note="Waiting for your decision" />
        <KpiCard
          label="Unpaid invoices"
          value={formatLkr(kpis.unpaid_invoices_total)}
          note={`${plural(kpis.unpaid_invoices_count, "invoice")} open`}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Pipeline by stage" className="lg:col-span-2">
          <BarList items={pipelineBars} />
        </Card>

        <Card title="Alerts">
          {alerts.length === 0 ? (
            <EmptyNote>Nothing needs your attention right now.</EmptyNote>
          ) : (
            <ul className="space-y-3">
              {alerts.map((a, i) => (
                <li
                  key={`${a.kind}-${a.ref_id ?? i}`}
                  className={`rounded-md border border-line border-l-4 bg-ivory p-3 text-sm ${
                    a.severity === "high" ? "border-l-burgundy" : "border-l-gold"
                  }`}
                >
                  <span className="font-semibold">{a.severity === "high" ? "Urgent: " : "Heads up: "}</span>
                  {a.message}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Needs your approval">
          {approvals.length === 0 ? (
            <EmptyNote>No requests are waiting for you.</EmptyNote>
          ) : (
            <ul className="divide-y divide-line">
              {approvals.map((a) => (
                <li key={`${a.kind}-${a.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="font-semibold">{a.title}</p>
                    <p className="text-sm text-muted">{a.detail}</p>
                    <p className="text-sm">{formatLkr(a.amount)}</p>
                  </div>
                  <Button>Review</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Today's schedule">
          {todays_schedule.length === 0 ? (
            <EmptyNote>No call sheets for today.</EmptyNote>
          ) : (
            <ul className="space-y-3">
              {todays_schedule.map((s) => (
                <li key={s.id} className="flex gap-4">
                  <span className="w-14 shrink-0 rounded-md bg-peach px-2 py-1 text-center text-sm font-semibold text-charcoal">
                    {formatTime(s.call_time)}
                  </span>
                  <div>
                    <p className="font-semibold">{s.title}</p>
                    <p className="text-sm text-muted">
                      {s.notes ? `${s.notes} ` : ""}({plural(s.crew_count, "crew member")})
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Profit by project">
        {profitBars.length === 0 ? (
          <EmptyNote>Profit appears once a project has recorded costs.</EmptyNote>
        ) : (
          <BarList items={profitBars} />
        )}
      </Card>
    </div>
  );
}
