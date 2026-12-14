"use client";

// Profit by project as a diverging bar chart: profit grows right of zero, loss grows left.
// Colours were checked with the dataviz palette validator (CVD and contrast). The sign and the word
// "loss" also carry the polarity, so colour is never the only cue. A table view shows the same numbers.

import { useState } from "react";
import { formatLkr } from "@/components/owner/format";
import type { ProjectProfit } from "@/lib/types/dashboard";

const PROFIT = "#00876f";
const LOSS = "#b3412f";
const SHOWN = 8;

const signed = (n: number) => (n < 0 ? `− ${formatLkr(-n)}` : `+ ${formatLkr(n)}`);
const margin = (p: ProjectProfit) => (p.revenue > 0 ? Math.round((p.profit / p.revenue) * 100) : null);
const percent = (m: number | null) => (m === null ? "—" : `${m < 0 ? "−" : ""}${Math.abs(m)}%`);
const marginText = (p: ProjectProfit) => (margin(p) === null ? "no revenue" : `${percent(margin(p))} margin`);
const STAGE = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default function ProfitByProject({ rows }: { rows: ProjectProfit[] }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [showAll, setShowAll] = useState(false);
  const [hover, setHover] = useState<number | null>(null);

  const revenue = rows.reduce((t, r) => t + r.revenue, 0);
  const cost = rows.reduce((t, r) => t + r.cost, 0);
  const profit = revenue - cost;
  const losing = rows.filter((r) => r.profit < 0).length;
  const overallMargin = revenue > 0 ? Math.round((profit / revenue) * 100) : null;

  const visible = showAll ? rows : rows.slice(0, SHOWN);
  const maxGain = Math.max(0, ...rows.map((r) => r.profit));
  const maxLoss = Math.max(0, ...rows.map((r) => -r.profit));
  const span = maxGain + maxLoss || 1;
  const zero = (maxLoss / span) * 100; // where the zero line sits, in % of the track

  return (
    <div className="space-y-5">
      <dl className="grid gap-3 sm:grid-cols-3">
        <Summary label="Total profit" value={signed(profit)} note={`${formatLkr(revenue)} revenue, ${formatLkr(cost)} cost`} />
        <Summary label="Overall margin" value={percent(overallMargin)} note="Profit as a share of revenue" />
        <Summary
          label="Projects at a loss"
          value={`${losing} of ${rows.length}`}
          note={losing ? "Costs ran above revenue" : "Every costed project is in profit"}
          alert={losing > 0}
        />
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-4 text-sm text-muted" aria-label="Legend">
          <li className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm" style={{ background: PROFIT }} aria-hidden="true" /> Profit
          </li>
          <li className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm" style={{ background: LOSS }} aria-hidden="true" /> Loss
          </li>
        </ul>
        <div role="group" aria-label="View" className="inline-flex rounded-md border border-line p-0.5 text-sm">
          {(["chart", "table"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`rounded px-3 py-1 font-semibold capitalize focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                view === v ? "bg-burgundy text-white" : "text-charcoal hover:bg-ivory"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {view === "chart" ? (
        <ul className="space-y-1" aria-label="Profit by project, highest first">
          {visible.map((r) => {
            const width = (Math.abs(r.profit) / span) * 100;
            const loss = r.profit < 0;
            const open = hover === r.project_id;
            return (
              <li
                key={r.project_id}
                tabIndex={0}
                onMouseEnter={() => setHover(r.project_id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(r.project_id)}
                onBlur={() => setHover(null)}
                aria-label={`${r.title}: ${loss ? "loss" : "profit"} ${formatLkr(Math.abs(r.profit))}, ${marginText(r)}. Revenue ${formatLkr(r.revenue)}, cost ${formatLkr(r.cost)}.`}
                className="relative grid grid-cols-1 gap-x-4 gap-y-1 rounded-md px-2 py-2 hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy md:grid-cols-[16rem_1fr_9.5rem] md:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{r.title}</p>
                  <p className="truncate text-xs text-muted">{r.client} · {STAGE(r.stage)}</p>
                </div>

                <div className="relative h-5" aria-hidden="true">
                  {maxLoss > 0 && <span className="absolute inset-y-[-4px] w-px bg-muted/50" style={{ left: `${zero}%` }} />}
                  <span
                    className="absolute top-1/2 h-3.5 -translate-y-1/2"
                    style={{
                      background: loss ? LOSS : PROFIT,
                      width: `max(${width}%, 2px)`,
                      ...(loss
                        ? { right: `${100 - zero}%`, borderRadius: "4px 0 0 4px" }
                        : { left: `${zero}%`, borderRadius: "0 4px 4px 0" }),
                    }}
                  />
                </div>

                <p className="text-sm md:text-right">
                  <span className="font-semibold">{loss ? `Loss ${formatLkr(-r.profit)}` : formatLkr(r.profit)}</span>
                  <span className="block text-xs text-muted">{marginText(r)}</span>
                </p>

                {open && (
                  <div
                    role="presentation"
                    className="pointer-events-none absolute left-1/2 top-full z-10 mt-1 w-60 -translate-x-1/2 rounded-md border border-line bg-white p-3 text-xs shadow-lg"
                  >
                    <p className="mb-2 font-semibold text-charcoal">{r.title}</p>
                    <dl className="grid grid-cols-2 gap-y-1">
                      <dt className="text-muted">Revenue</dt><dd className="text-right">{formatLkr(r.revenue)}</dd>
                      <dt className="text-muted">Cost</dt><dd className="text-right">{formatLkr(r.cost)}</dd>
                      <dt className="text-muted">{loss ? "Loss" : "Profit"}</dt>
                      <dd className="text-right font-semibold">{signed(r.profit)}</dd>
                      <dt className="text-muted">Margin</dt><dd className="text-right">{percent(margin(r))}</dd>
                    </dl>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <caption className="sr-only">Revenue, cost and profit for each costed project</caption>
            <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">Project</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Revenue</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Cost</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Profit</th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((r) => (
                <tr key={r.project_id}>
                  <th scope="row" className="py-2 pr-3 font-normal">
                    <span className="font-semibold">{r.title}</span>
                    <span className="block text-xs text-muted">{r.client}</span>
                  </th>
                  <td className="whitespace-nowrap px-3 py-2 text-right">{formatLkr(r.revenue)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">{formatLkr(r.cost)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">{signed(r.profit)}</td>
                  <td className="whitespace-nowrap py-2 pl-3 text-right">{percent(margin(r))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > SHOWN && (
        <button
          type="button"
          onClick={() => setShowAll((s) => !s)}
          className="text-sm font-semibold text-burgundy hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
        >
          {showAll ? "Show the top 8 only" : `Show all ${rows.length} projects`}
        </button>
      )}
    </div>
  );
}

function Summary({ label, value, note, alert = false }: { label: string; value: string; note: string; alert?: boolean }) {
  return (
    <div className={`rounded-md border border-line bg-ivory/60 p-3 ${alert ? "border-l-4" : ""}`} style={alert ? { borderLeftColor: LOSS } : undefined}>
      <dt className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</dt>
      <dd className="mt-1 font-display text-2xl text-charcoal">{value}</dd>
      <dd className="text-xs text-muted">{note}</dd>
    </div>
  );
}
