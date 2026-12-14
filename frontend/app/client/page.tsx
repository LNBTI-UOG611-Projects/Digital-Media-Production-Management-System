"use client";

import Link from "next/link";
import { Card, CardTitle, EmptyState, PageHeader, StatCard, StatusBadge, fmtDate, label } from "@/components/portal/ui";
import { Loaded, useApi } from "@/components/portal/useApi";
import { PROJECT_STAGES, getClientDashboard, money, type ClientDashboard } from "@/lib/client";

export default function ClientDashboardPage() {
  const state = useApi(getClientDashboard);
  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Everything that needs your attention, in one place."
        action={
          <Link href="/client/requests/new" className="rounded-lg bg-burgundy px-4 py-2 text-sm font-semibold text-white hover:bg-wine">
            + New request
          </Link>
        }
      />
      <Loaded state={state}>{(d) => <DashboardView d={d} />}</Loaded>
    </>
  );
}

// Stages a client follows (before "confirmed" the work has not started yet).
const TRACKED = PROJECT_STAGES.slice(PROJECT_STAGES.indexOf("confirmed"), PROJECT_STAGES.indexOf("paid") + 1);

function DashboardView({ d }: { d: ClientDashboard }) {
  const todo = d.to_review.length + d.open_quotations.length + d.unpaid_invoices.length;
  return (
    <>
      <p className="-mt-4 mb-6 text-sm text-muted">{d.client_name}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active projects" value={d.active_projects.length} />
        <StatCard label="Waiting for your approval" value={d.to_review.length} hint="Proofs to review" />
        <StatCard label="Open quotations" value={d.open_quotations.length} />
        <StatCard label="Amount due" value={money(d.amount_due)} hint={`${d.unpaid_invoices.length} unpaid invoice${d.unpaid_invoices.length === 1 ? "" : "s"}`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle action={<Link href="/client/projects" className="text-sm text-burgundy hover:underline">View all</Link>}>Project progress</CardTitle>
          {d.active_projects.length === 0 ? (
            <EmptyState>No active projects. Send us a request to get started.</EmptyState>
          ) : (
            <ul className="space-y-5">
              {d.active_projects.map((p) => {
                const step = Math.max(TRACKED.indexOf(p.stage as (typeof TRACKED)[number]) + 1, 0);
                const pct = Math.round((step / TRACKED.length) * 100);
                return (
                  <li key={p.id}>
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                      <Link href={`/client/projects?id=${p.id}`} className="font-medium text-charcoal hover:text-burgundy">
                        {p.title}
                      </Link>
                      <span className="text-sm text-muted">
                        {label(p.stage)}
                        {p.end_date && ` · due ${fmtDate(p.end_date)}`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-line/60" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${p.title} progress`}>
                      <div className="h-2 rounded-full bg-gradient-to-r from-burgundy to-gold" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle>To do</CardTitle>
          {todo === 0 ? (
            <p className="text-sm text-muted">You are all caught up.</p>
          ) : (
            <ul className="space-y-3 text-sm">
              {d.to_review.map((r) => (
                <li key={`d${r.deliverable_id}`} className="flex items-start justify-between gap-2">
                  <span>
                    Review <b>{r.name}</b> <span className="text-muted">({r.project_title})</span>
                  </span>
                  <Link href={`/client/projects?id=${r.project_id}`} className="shrink-0 text-burgundy hover:underline">Review</Link>
                </li>
              ))}
              {d.open_quotations.map((q) => (
                <li key={`q${q.id}`} className="flex items-start justify-between gap-2">
                  <span>
                    Respond to the <b>{q.service_type}</b> quotation ({money(q.total)})
                  </span>
                  <Link href="/client/quotations" className="shrink-0 text-burgundy hover:underline">View</Link>
                </li>
              ))}
              {d.unpaid_invoices.map((i) => (
                <li key={`i${i.id}`} className="flex items-start justify-between gap-2">
                  <span>
                    Pay {label(i.type)} invoice #{i.id} ({money(i.balance)}) <StatusBadge status={i.status} />
                  </span>
                  <Link href={`/client/invoices/${i.id}`} className="shrink-0 text-burgundy hover:underline">Pay</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardTitle>Latest updates</CardTitle>
        {d.updates.length === 0 ? (
          <p className="text-sm text-muted">No updates yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {d.updates.map((u) => (
              <li key={u.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <span>
                  <span className="text-muted">{u.project_title}:</span> {u.body}
                </span>
                <span className="text-muted">{fmtDate(u.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
