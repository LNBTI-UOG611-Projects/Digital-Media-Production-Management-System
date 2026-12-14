"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, ArrowLeft, Check, Plus, Trash2 } from "lucide-react";
import { Field, FormError, describe, inputClass, quietButton } from "@/components/owner/catalogue/ui";
import Card from "@/components/owner/Card";
import { formatLkr } from "@/components/owner/format";
import KpiCard from "@/components/owner/KpiCard";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiDelete, apiGet, apiPost } from "@/lib/api";
import type { CostedProjectDetail } from "@/lib/types/projectCosting";
import { useApi } from "@/lib/useApi";
import { HealthPill, costColour, dateRange, percent, shortDate, signed } from "./shared";

const pct = (part: number, whole: number) => (whole > 0 ? Math.min(100, (part / whole) * 100) : 0);

/** The project's ten stages, done ones filled. */
function StageStepper({ p }: { p: CostedProjectDetail }) {
  return (
    <ol className="grid grid-cols-5 gap-x-1 gap-y-3 sm:grid-cols-10" aria-label="Project stages">
      {p.stages.map((s, i) => {
        const done = i < p.stage_index;
        const now = i === p.stage_index;
        return (
          <li key={s.value} aria-current={now ? "step" : undefined} className="flex flex-col items-center gap-1 text-center">
            <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
              now ? "bg-burgundy text-white ring-4 ring-peach" : done ? "bg-burgundy/80 text-white" : "border border-line bg-white text-muted"
            }`}>
              {done ? <Check size={12} aria-hidden="true" /> : i + 1}
            </span>
            <span className={`text-[11px] leading-tight ${now ? "font-semibold text-charcoal" : "text-muted"}`}>{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Where the cost goes: one segmented bar, a legend with amounts, and cost against revenue. */
function CostBreakdown({ p }: { p: CostedProjectDetail }) {
  if (p.cost_breakdown.length === 0) return <EmptyNote>No costs recorded yet. Add an expense below or wait for crew invoices.</EmptyNote>;
  const spent = pct(p.cost, p.revenue);
  const forecast = pct(p.forecast_cost, p.revenue);
  return (
    <div className="space-y-6">
      <div>
        <div className="flex h-8 w-full gap-0.5 overflow-hidden rounded-md" role="img"
          aria-label={p.cost_breakdown.map((b) => `${b.label} ${formatLkr(b.amount)}`).join(", ")}>
          {p.cost_breakdown.map((b) => (
            <span key={b.key} title={`${b.label}: ${formatLkr(b.amount)}`} style={{ width: `${(b.amount / p.cost) * 100}%`, background: costColour(b.key) }} />
          ))}
        </div>
        <ul className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {p.cost_breakdown.map((b) => (
            <li key={b.key} className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: costColour(b.key) }} aria-hidden="true" />
              <span className="flex-1">{b.label}</span>
              <span className="font-semibold">{formatLkr(b.amount)}</span>
              <span className="w-10 text-right text-xs text-muted">{Math.round((b.amount / p.cost) * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>

      {p.revenue > 0 && (
        <div>
          <div className="mb-1 flex flex-wrap justify-between gap-2 text-sm">
            <span className="font-semibold">Cost against revenue</span>
            <span className="text-muted">{Math.round((p.cost / p.revenue) * 100)}% of {formatLkr(p.revenue)} used</span>
          </div>
          <div className="relative h-3 rounded-full bg-ivory ring-1 ring-line" role="img"
            aria-label={`Cost so far is ${Math.round((p.cost / p.revenue) * 100)}% of revenue; the forecast is ${Math.round((p.forecast_cost / p.revenue) * 100)}%.`}>
            <span className={`absolute inset-y-0 left-0 rounded-full ${p.cost > p.revenue ? "bg-burgundy" : "bg-wine/80"}`} style={{ width: `${spent}%` }} />
            {forecast > spent && (
              <span className="absolute -top-1 h-5 w-0.5 bg-charcoal" style={{ left: `calc(${forecast}% - 1px)` }} />
            )}
          </div>
          {forecast > spent && (
            <p className="mt-1 text-xs text-muted">
              The black mark is the forecast once every planned crew role is paid: {formatLkr(p.forecast_cost)}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ExpenseForm({ p, onSaved }: { p: CostedProjectDetail; onSaved: (d: CostedProjectDetail) => void }) {
  const [category, setCategory] = useState(p.expense_categories[0]?.value ?? "other");
  const [custom, setCustom] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await apiPost<CostedProjectDetail>(`/owner/projects/${p.id}/expenses/`, {
        category: category === "__custom" ? custom : category,
        amount,
      });
      setAmount("");
      setCustom("");
      onSaved(saved);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const f = error?.fields ?? {};
  return (
    <form onSubmit={submit} className="space-y-3 rounded-md border border-line bg-ivory/50 p-4" noValidate>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field id="ex-category" label="Category" error={f.category}>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass} {...describe("ex-category", f.category)}>
            {p.expense_categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            <option value="__custom">Something else…</option>
          </select>
        </Field>
        <Field id="ex-amount" label="Amount (LKR)" error={f.amount}>
          <input type="number" min="1" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)}
            className={inputClass} placeholder="e.g. 12500" {...describe("ex-amount", f.amount)} />
        </Field>
        <Button type="submit" disabled={busy || !amount} className="inline-flex items-center justify-center gap-2">
          <Plus size={16} aria-hidden="true" /> {busy ? "Adding…" : "Add expense"}
        </Button>
      </div>
      {category === "__custom" && (
        <Field id="ex-custom" label="Name the category" error={f.category}>
          <input value={custom} onChange={(e) => setCustom(e.target.value)} className={inputClass} placeholder="e.g. Generator hire"
            {...describe("ex-custom", f.category)} />
        </Field>
      )}
      <FormError message={error && Object.keys(f).length === 0 ? error.message : undefined} />
    </form>
  );
}

function Expenses({ p, onChange }: { p: CostedProjectDetail; onChange: (d: CostedProjectDetail) => void }) {
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(id: number) {
    setBusy(id);
    setError(null);
    try {
      await apiDelete(`/owner/projects/${p.id}/expenses/${id}/`);
      onChange(await apiGet<CostedProjectDetail>(`/owner/projects/${p.id}/`));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  }

  return (
    <div className="space-y-4">
      <ExpenseForm p={p} onSaved={onChange} />
      <FormError message={error ?? undefined} />
      {p.expense_list.length === 0 ? (
        <EmptyNote>No expenses on this project yet.</EmptyNote>
      ) : (
        <ul className="divide-y divide-line">
          {p.expense_list.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: costColour(e.category) }} aria-hidden="true" />
              <span className="flex-1">
                <span className="font-semibold">{e.category_label}</span>
                <span className="block text-xs text-muted">Added {shortDate(e.created_at)}</span>
              </span>
              <span className="font-semibold">{formatLkr(e.amount)}</span>
              {confirming === e.id ? (
                <span className="flex gap-1">
                  <button type="button" className={`${quietButton} text-burgundy`} disabled={busy === e.id} onClick={() => remove(e.id)}>
                    {busy === e.id ? "Removing…" : "Remove"}
                  </button>
                  <button type="button" className={quietButton} onClick={() => setConfirming(null)}>Keep</button>
                </span>
              ) : (
                <button type="button" className={quietButton} onClick={() => setConfirming(e.id)} aria-label={`Remove ${e.category_label} expense of ${formatLkr(e.amount)}`}>
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Cash({ p }: { p: CostedProjectDetail }) {
  const facts = [
    { label: "Invoiced", value: p.invoiced },
    { label: "Received", value: p.received },
    { label: "To collect", value: p.outstanding },
    { label: "Not invoiced yet", value: p.to_invoice },
  ];
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3">
        {facts.map((f) => (
          <div key={f.label} className="rounded-md bg-ivory/70 p-3">
            <dt className="text-xs text-muted">{f.label}</dt>
            <dd className="font-semibold">{formatLkr(f.value)}</dd>
          </div>
        ))}
      </dl>
      {p.invoiced > 0 && (
        <div>
          <div className="mb-1 flex justify-between text-xs text-muted">
            <span>Collected</span><span>{Math.round(pct(p.received, p.invoiced))}% of invoiced</span>
          </div>
          <div className="h-2 rounded-full bg-ivory ring-1 ring-line">
            <span className="block h-full rounded-full bg-wine/80" style={{ width: `${pct(p.received, p.invoiced)}%` }} />
          </div>
        </div>
      )}
      {p.invoices.length === 0 ? (
        <EmptyNote>No client invoices yet.</EmptyNote>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {p.invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>
                <span className="font-semibold">{i.type_label} invoice #{i.id}</span>
                <span className="block text-xs text-muted">
                  {i.due_date ? `Due ${shortDate(i.due_date)}` : "No due date"} · {i.status_label}
                </span>
              </span>
              <span className="text-right">
                <span className="font-semibold">{formatLkr(i.amount)}</span>
                {i.overdue ? (
                  <span className="flex items-center justify-end gap-1 text-xs font-semibold text-burgundy">
                    <AlertTriangle size={12} aria-hidden="true" /> Overdue
                  </span>
                ) : (
                  <span className="block text-xs text-muted">{formatLkr(i.received)} received</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Crew({ p }: { p: CostedProjectDetail }) {
  return (
    <div className="space-y-5">
      <dl className="divide-y divide-line rounded-md bg-ivory/70 px-3 text-sm">
        {[["Planned (role rates)", p.crew_budget], ["Billed by freelancers", p.crew_billed], ["Paid out", p.crew_paid]].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 py-2">
            <dt className="text-muted">{label}</dt>
            <dd className="font-semibold">{formatLkr(value as number)}</dd>
          </div>
        ))}
      </dl>
      {p.over_budget && (
        <p className="rounded-md border border-line border-l-4 border-l-burgundy bg-white p-3 text-sm">
          Crew invoices are {formatLkr(p.crew_billed - p.crew_budget)} over the planned role rates.
        </p>
      )}
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Roles</h3>
        {p.roles.length === 0 ? <EmptyNote>No roles planned.</EmptyNote> : (
          <ul className="divide-y divide-line text-sm">
            {p.roles.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <span className="font-semibold">{r.role}</span>
                  <span className="block text-xs text-muted">{r.people.length ? r.people.join(", ") : "Nobody assigned yet"}</span>
                </span>
                <span>{r.rate === null ? <span className="text-muted">No rate</span> : formatLkr(r.rate)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Freelancer invoices</h3>
        {p.crew.length === 0 ? <EmptyNote>No freelancer invoices yet.</EmptyNote> : (
          <ul className="divide-y divide-line text-sm">
            {p.crew.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <span className="font-semibold">{c.person}</span>
                  <span className="block text-xs text-muted">{c.role} · {c.status.replace(/_/g, " ")}</span>
                </span>
                <span className="text-right">
                  <span className="font-semibold">{formatLkr(c.amount)}</span>
                  <span className="block text-xs text-muted">{c.paid_on ? `Paid ${shortDate(c.paid_on)}` : "Not paid yet"}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function ProjectCostingDetail() {
  const { id } = useParams<{ id: string }>();
  const res = useApi<CostedProjectDetail>(`/owner/projects/${id}/`);

  if (res.state.status === "loading") return <PageLoading label="Loading project" />;
  if (res.state.status === "error") return <PageError error={res.state.error} onRetry={res.retry} />;
  const p = res.state.data;
  const update = (d: CostedProjectDetail) => res.setData(() => d);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link href="/owner/projects" className="inline-flex items-center gap-1 text-sm font-semibold text-burgundy hover:underline">
        <ArrowLeft size={16} aria-hidden="true" /> All projects
      </Link>

      <header className="rounded-lg border border-line bg-gradient-to-br from-white to-ivory p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl text-burgundy">{p.title}</h1>
            <p className="mt-1 text-muted">
              {p.client} · {dateRange(p.start_date, p.end_date)}
              {p.is_large && <span className="ml-2 rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-charcoal ring-1 ring-line">Large project</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <HealthPill health={p.health} />
            {p.quotation && (
              <Link href={`/owner/quotations/${p.quotation.id}`} className="text-sm font-semibold text-burgundy hover:underline">
                Quotation v{p.quotation.version}
              </Link>
            )}
          </div>
        </div>
        <div className="mt-6"><StageStepper p={p} /></div>
      </header>

      <section aria-label="Money at a glance" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Revenue" value={formatLkr(p.revenue)} note={p.quoted ? "Accepted quotation total" : p.invoiced ? "Sum of invoices" : "No quotation or invoice yet"} />
        <KpiCard label="Cost so far" value={formatLkr(p.cost)} note={`${formatLkr(p.crew_billed)} crew, ${formatLkr(p.expenses)} expenses`} />
        <KpiCard label="Profit" value={signed(p.profit)} note={`${percent(p.margin)} margin`} />
        <KpiCard label="Forecast profit" value={signed(p.forecast_profit)}
          note={p.revenue ? `${percent((p.forecast_profit / p.revenue) * 100)} once all crew is paid` : "Once all crew is paid"} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          <Card title="Where the money goes"><CostBreakdown p={p} /></Card>
          <Card title="Expenses"><Expenses p={p} onChange={update} /></Card>
        </div>
        <div className="space-y-6">
          <Card title="Client payments"><Cash p={p} /></Card>
          <Card title="Crew"><Crew p={p} /></Card>
        </div>
      </div>
    </div>
  );
}
