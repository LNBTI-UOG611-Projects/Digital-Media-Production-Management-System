import Link from "next/link";
import type { Kpi } from "@/lib/manager";

/** A headline number. With `href` the whole card is a link to where that number can be acted on. */
export function KpiCard({ kpi }: { kpi: Kpi }) {
  const alert = kpi.tone === "alert";
  const body = (
    <>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">{kpi.label}</p>
      <p className={`mt-1 font-display text-4xl ${alert ? "text-burgundy" : "text-charcoal"}`}>{kpi.value}</p>
      <p className="mt-1 text-sm text-muted">{kpi.note}</p>
    </>
  );
  const base = `block rounded-xl border bg-white p-5 ${alert ? "border-burgundy" : "border-line"}`;
  if (!kpi.href) return <div className={base}>{body}</div>;
  return (
    <Link
      href={kpi.href}
      className={`${base} transition hover:-translate-y-0.5 hover:border-burgundy hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy focus-visible:ring-offset-2`}
    >
      {body}
    </Link>
  );
}
