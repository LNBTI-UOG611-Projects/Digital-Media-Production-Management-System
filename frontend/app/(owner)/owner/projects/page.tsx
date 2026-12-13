"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, Download, Search, X } from "lucide-react";
import { inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { formatLkr } from "@/components/owner/format";
import KpiCard from "@/components/owner/KpiCard";
import { COST_COLOUR, HEALTH, HealthPill, StageTrack, dateRange, percent, signed } from "@/components/owner/projects/shared";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { CostedProject, ProjectHealth, ProjectStage } from "@/lib/types/projectCosting";
import { useApi } from "@/lib/useApi";

type Phase = "all" | "not_started" | "in_progress" | "delivered" | "closed";
type HealthFilter = "any" | ProjectHealth | "over_budget";
type Sort = "start" | "profit_desc" | "profit_asc" | "margin_asc" | "cost_desc" | "outstanding_desc" | "name";

const PHASES: { id: Phase; label: string; stages: ProjectStage[] }[] = [
  { id: "all", label: "All", stages: [] },
  { id: "not_started", label: "Not started", stages: ["enquiry", "quoted"] },
  { id: "in_progress", label: "In progress", stages: ["confirmed", "pre_production", "production", "post_production", "review"] },
  { id: "delivered", label: "Delivered", stages: ["delivered", "paid"] },
  { id: "closed", label: "Closed", stages: ["closed"] },
];
const SORTS: { id: Sort; label: string }[] = [
  { id: "start", label: "Newest first" },
  { id: "profit_desc", label: "Most profit" },
  { id: "profit_asc", label: "Least profit" },
  { id: "margin_asc", label: "Lowest margin" },
  { id: "cost_desc", label: "Highest cost" },
  { id: "outstanding_desc", label: "Most to collect" },
  { id: "name", label: "Name A–Z" },
];

const inPhase = (p: CostedProject, phase: Phase) => phase === "all" || PHASES.find((x) => x.id === phase)!.stages.includes(p.stage);
const inHealth = (p: CostedProject, h: HealthFilter) => h === "any" || (h === "over_budget" ? p.over_budget : p.health === h);

function sorter(sort: Sort) {
  return (a: CostedProject, b: CostedProject) => {
    switch (sort) {
      case "profit_desc": return b.profit - a.profit;
      case "profit_asc": return a.profit - b.profit;
      case "margin_asc": return (a.margin ?? Infinity) - (b.margin ?? Infinity);
      case "cost_desc": return b.cost - a.cost;
      case "outstanding_desc": return b.outstanding - a.outstanding;
      case "name": return a.title.localeCompare(b.title);
      default: return (b.start_date ?? "").localeCompare(a.start_date ?? "") || b.id - a.id;
    }
  };
}

function downloadCsv(rows: CostedProject[]) {
  const head = ["Project", "Client", "Stage", "Start", "End", "Revenue", "Expenses", "Crew", "Cost", "Profit", "Margin %",
    "Forecast profit", "Invoiced", "Received", "To collect", "Health"];
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((p) => [p.title, p.client, p.stage_label, p.start_date, p.end_date, p.revenue, p.expenses,
    p.crew_billed, p.cost, p.profit, p.margin, p.forecast_profit, p.invoiced, p.received, p.outstanding, HEALTH[p.health].label]
    .map(cell).join(","));
  const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "projects-and-costing.csv" });
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Crew and expenses as one thin bar, scaled to the largest cost on the page. */
function CostBar({ p, max }: { p: CostedProject; max: number }) {
  if (!p.cost) return null;
  const w = (n: number) => `${(n / max) * 100}%`;
  return (
    <div className="mt-1 flex h-1.5 w-full max-w-32 gap-px" aria-hidden="true">
      {p.crew_billed > 0 && <span className="rounded-l-sm" style={{ width: w(p.crew_billed), background: COST_COLOUR.crew }} />}
      {p.expenses > 0 && <span className="rounded-r-sm" style={{ width: w(p.expenses), background: COST_COLOUR.travel }} />}
    </div>
  );
}

const linkClass = "font-semibold text-charcoal hover:text-burgundy hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy";

// /owner/projects
export default function ProjectsCostingPage() {
  const list = useApi<CostedProject[]>("/owner/projects/");
  const [phase, setPhase] = useState<Phase>("all");
  const [health, setHealth] = useState<HealthFilter>("any");
  const [sort, setSort] = useState<Sort>("start");
  const [search, setSearch] = useState("");

  if (list.state.status === "loading") return <PageLoading label="Loading projects and costing" />;
  if (list.state.status === "error") return <PageError error={list.state.error} onRetry={list.retry} />;
  const all = list.state.data;

  // Search and health narrow the list first; the phase tabs then count within that, so each number
  // is exactly what the tab will show.
  const term = search.trim().toLowerCase();
  const searched = all.filter((p) => (!term || `${p.title} ${p.client}`.toLowerCase().includes(term)) && inHealth(p, health));
  const visible = searched.filter((p) => inPhase(p, phase)).sort(sorter(sort));
  const filtered = term !== "" || health !== "any";

  const sum = (rows: CostedProject[], k: "revenue" | "cost" | "profit" | "outstanding") => rows.reduce((t, p) => t + p[k], 0);
  const revenue = sum(visible, "revenue");
  const profit = sum(visible, "profit");
  const margin = revenue ? (profit / revenue) * 100 : null;
  const overdue = visible.reduce((t, p) => t + p.overdue_invoices, 0);
  const losing = visible.filter((p) => p.health === "loss").length;
  const maxCost = Math.max(1, ...visible.map((p) => p.cost));
  const healthCount = (h: HealthFilter) => all.filter((p) => (!term || `${p.title} ${p.client}`.toLowerCase().includes(term)) && inHealth(p, h)).length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-burgundy">Projects and costing</h1>
          <p className="text-muted">What each project earns, what it costs, and what is still to collect.</p>
        </div>
        <button type="button" className={secondaryButton} onClick={() => downloadCsv(visible)} disabled={visible.length === 0}>
          <Download size={16} aria-hidden="true" /> Export CSV
        </button>
      </div>

      <section aria-label="Totals for the projects shown" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Revenue" value={formatLkr(revenue)} note={`${visible.length} project${visible.length === 1 ? "" : "s"} shown`} />
        <KpiCard label="Cost so far" value={formatLkr(sum(visible, "cost"))} note="Crew invoices and expenses" />
        <KpiCard label="Profit" value={signed(profit)} note={`${percent(margin)} margin${losing ? `, ${losing} at a loss` : ""}`} />
        <KpiCard label="To collect" value={formatLkr(sum(visible, "outstanding"))} note={overdue ? `${overdue} invoice${overdue === 1 ? "" : "s"} overdue` : "Nothing overdue"} />
      </section>

      <div className="rounded-lg border border-line bg-white">
        <div role="tablist" aria-label="Project phase" className="flex flex-wrap gap-x-1 border-b border-line px-2">
          {PHASES.map((t) => {
            const n = searched.filter((p) => inPhase(p, t.id)).length;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={phase === t.id}
                onClick={() => setPhase(t.id)}
                className={`-mb-px border-b-2 px-3 py-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                  phase === t.id ? "border-burgundy text-burgundy" : "border-transparent text-muted hover:text-charcoal"
                }`}
              >
                {t.label} <span className="ml-1 rounded-full bg-ivory px-2 py-0.5 text-xs">{n}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 p-4">
          <label className="relative min-w-56 flex-1">
            <span className="sr-only">Search projects</span>
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Project or client"
              className={`${inputClass} pl-9`} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="font-semibold">Health</span>
            <select value={health} onChange={(e) => setHealth(e.target.value as HealthFilter)} className={`${inputClass} w-auto`}>
              <option value="any">Any ({healthCount("any")})</option>
              {(Object.keys(HEALTH) as ProjectHealth[]).map((h) => (
                <option key={h} value={h}>{HEALTH[h].label} ({healthCount(h)})</option>
              ))}
              <option value="over_budget">Crew over budget ({healthCount("over_budget")})</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="font-semibold">Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={`${inputClass} w-auto`}>
              {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          {filtered && (
            <button type="button" onClick={() => { setSearch(""); setHealth("any"); }}
              className="inline-flex items-center gap-1 text-sm font-semibold text-burgundy hover:underline">
              <X size={14} aria-hidden="true" /> Clear filters
            </button>
          )}
        </div>

        <p className="sr-only" role="status">{visible.length} projects shown</p>
        {visible.length === 0 ? (
          <div className="px-5 pb-5"><EmptyNote>{filtered || phase !== "all" ? "No projects match your filters." : "No projects yet."}</EmptyNote></div>
        ) : (
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full min-w-[60rem] text-sm">
              <caption className="sr-only">Projects with revenue, cost, profit and money to collect</caption>
              <thead>
                <tr className="border-b border-line bg-ivory/60 text-left text-xs uppercase tracking-wider text-muted">
                  <th scope="col" className="px-5 py-3 font-semibold">Project</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Stage</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Revenue</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Cost</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Profit</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Margin</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">To collect</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => (
                  <tr key={p.id} className="border-b border-line align-top last:border-0 hover:bg-ivory/60">
                    <td className="px-5 py-3">
                      <Link href={`/owner/projects/${p.id}`} className={linkClass}>{p.title}</Link>
                      <p className="text-xs text-muted">
                        {p.client} · {dateRange(p.start_date, p.end_date)}
                        {p.is_large && <span className="ml-1.5 rounded bg-ivory px-1.5 py-0.5 font-semibold text-charcoal">Large</span>}
                      </p>
                    </td>
                    <td className="px-3 py-3"><StageTrack index={p.stage_index} label={p.stage_label} /></td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{p.revenue ? formatLkr(p.revenue) : <span className="text-muted">—</span>}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {p.cost ? formatLkr(p.cost) : <span className="text-muted">None yet</span>}
                      <CostBar p={p} max={maxCost} />
                      {p.over_budget && <p className="mt-1 text-xs font-semibold text-burgundy">Crew over budget</p>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold">{signed(p.profit)}</td>
                    <td className="px-3 py-3">
                      <p className="mb-1">{percent(p.margin)}</p>
                      <HealthPill health={p.health} />
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right">
                      {p.outstanding ? formatLkr(p.outstanding) : <span className="text-muted">Nothing</span>}
                      {p.overdue_invoices > 0 && (
                        <p className="mt-1 flex items-center justify-end gap-1 text-xs font-semibold text-burgundy">
                          <AlertTriangle size={12} aria-hidden="true" /> {p.overdue_invoices} overdue
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex flex-wrap gap-4 border-t border-line px-5 py-3 text-xs text-muted" aria-label="Cost bar legend">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: COST_COLOUR.crew }} /> Crew</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: COST_COLOUR.travel }} /> Expenses</span>
              <span>Cost bars are scaled to the largest cost shown.</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
