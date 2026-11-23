import type { Kpi } from "@/lib/manager";

export function KpiCard({ kpi }: { kpi: Kpi }) {
  const alert = kpi.tone === "alert";
  return (
    <div className={`rounded-xl border bg-white p-5 ${alert ? "border-burgundy" : "border-line"}`}>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">{kpi.label}</p>
      <p className={`mt-1 font-display text-4xl ${alert ? "text-burgundy" : "text-charcoal"}`}>{kpi.value}</p>
      <p className="mt-1 text-sm text-muted">{kpi.note}</p>
    </div>
  );
}
