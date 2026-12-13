import { formatLkr } from "@/components/owner/format";
import type { ProjectHealth } from "@/lib/types/projectCosting";

// Chart colours: the dataviz skill's validated categorical order (CVD-checked). Each cost category keeps
// the same colour on every project; anything not listed is grey "Other".
export const COST_COLOUR: Record<string, string> = {
  crew: "#257de0",
  travel: "#f47230",
  equipment_rental: "#00b894",
  studio: "#f2a600",
  permits: "#ee7fac",
  props: "#008a17",
  catering: "#6a4ce2",
  transport: "#ec4647",
};
export const OTHER_COLOUR = "#9c9c9c";
export const costColour = (key: string) => COST_COLOUR[key] ?? OTHER_COLOUR;

export const HEALTH: Record<ProjectHealth, { label: string; className: string }> = {
  loss: { label: "At a loss", className: "bg-burgundy text-white" },
  thin: { label: "Thin margin", className: "bg-peach text-charcoal" },
  healthy: { label: "Healthy", className: "border border-line bg-white text-charcoal" },
  no_costs: { label: "No costs yet", className: "bg-ivory text-muted" },
};

export function HealthPill({ health }: { health: ProjectHealth }) {
  const h = HEALTH[health];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${h.className}`}>{h.label}</span>;
}

export const signed = (n: number) => (n < 0 ? `− ${formatLkr(-n)}` : formatLkr(n));
export const percent = (m: number | null) => (m === null ? "—" : `${m < 0 ? "−" : ""}${Math.abs(Math.round(m))}%`);

export function shortDate(iso: string | null) {
  if (!iso) return null;
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function dateRange(start: string | null, end: string | null) {
  const a = shortDate(start);
  const b = shortDate(end);
  if (!a && !b) return "No dates set";
  if (a && b && a !== b) return `${a} – ${b}`;
  return a ?? b ?? "";
}

/** Ten stages as a thin progress track. */
export function StageTrack({ index, total = 10, label }: { index: number; total?: number; label: string }) {
  return (
    <div>
      <p className="text-sm font-semibold">{label}</p>
      <div className="mt-1 flex gap-0.5" role="img" aria-label={`Stage ${index + 1} of ${total}: ${label}`}>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`h-1.5 w-3 rounded-full ${i <= index ? "bg-burgundy" : "bg-line"}`} />
        ))}
      </div>
    </div>
  );
}
