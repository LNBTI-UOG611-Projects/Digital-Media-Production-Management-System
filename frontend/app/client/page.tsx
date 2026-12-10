import Link from "next/link";
import { Card, CardTitle, DemoBanner, PageHeader, StatCard, StatusBadge, fmtDate, label, lkr } from "@/components/portal/ui";
import { PROJECT_STAGES, invoices, projects, quotations } from "@/lib/mock/client";

export default function ClientDashboard() {
  const active = projects.filter((p) => p.stage !== "paid");
  const toReview = projects.flatMap((p) => p.deliverables.filter((d) => d.status === "review").map((d) => ({ ...d, project: p })));
  const scriptsWaiting = projects.filter((p) => p.script?.status === "pending");
  const openQuotes = quotations.filter((q) => q.status === "sent");
  const unpaid = invoices.filter((i) => i.status !== "paid");
  const due = unpaid.reduce((s, i) => s + i.amount - i.paid, 0);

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
      <DemoBanner />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active projects" value={active.length} />
        <StatCard label="Waiting for your approval" value={toReview.length + scriptsWaiting.length} hint="Proofs and scripts" />
        <StatCard label="Open quotations" value={openQuotes.length} />
        <StatCard label="Amount due" value={lkr(due)} hint={`${unpaid.length} unpaid invoice${unpaid.length === 1 ? "" : "s"}`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle action={<Link href="/client/projects" className="text-sm text-burgundy hover:underline">View all</Link>}>
            Project progress
          </CardTitle>
          <ul className="space-y-5">
            {active.map((p) => {
              const step = PROJECT_STAGES.indexOf(p.stage) + 1;
              const pct = Math.round((step / PROJECT_STAGES.length) * 100);
              return (
                <li key={p.id}>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/client/projects?id=${p.id}`} className="font-medium text-charcoal hover:text-burgundy">
                      {p.title}
                    </Link>
                    <span className="text-sm text-muted">{label(p.stage)} · due {fmtDate(p.end_date)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-line/60" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${p.title} progress`}>
                    <div className="h-2 rounded-full bg-gradient-to-r from-burgundy to-gold" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card>
          <CardTitle>To do</CardTitle>
          <ul className="space-y-3 text-sm">
            {toReview.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-2">
                <span>
                  Review <b>{d.name}</b> (v{d.version_no})
                </span>
                <Link href={`/client/projects?id=${d.project.id}`} className="shrink-0 text-burgundy hover:underline">Review</Link>
              </li>
            ))}
            {scriptsWaiting.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-2">
                <span>Approve script and pick a voice for <b>{p.title}</b></span>
                <Link href={`/client/projects?id=${p.id}`} className="shrink-0 text-burgundy hover:underline">Open</Link>
              </li>
            ))}
            {openQuotes.map((q) => (
              <li key={q.id} className="flex items-start justify-between gap-2">
                <span>Respond to quotation <b>{q.number}</b></span>
                <Link href="/client/quotations" className="shrink-0 text-burgundy hover:underline">View</Link>
              </li>
            ))}
            {unpaid.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-2">
                <span>
                  Pay <b>{i.number}</b> <StatusBadge status={i.status} />
                </span>
                <Link href="/client/invoices" className="shrink-0 text-burgundy hover:underline">Pay</Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-6">
        <CardTitle>Latest updates</CardTitle>
        <ul className="divide-y divide-line">
          {projects
            .flatMap((p) => p.updates.map((u) => ({ ...u, project: p.title })))
            .sort((a, b) => b.when.localeCompare(a.when))
            .slice(0, 5)
            .map((u) => (
              <li key={u.when + u.text} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <span>
                  <span className="text-muted">{u.project}:</span> {u.text}
                </span>
                <span className="text-muted">{fmtDate(u.when)}</span>
              </li>
            ))}
        </ul>
      </Card>
    </>
  );
}
