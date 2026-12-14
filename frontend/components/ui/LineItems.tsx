"use client";
// An editable list of priced lines (description x quantity x unit price) with a live total. Any role can use it.
//
//   const [lines, setLines] = useState<Line[]>([blankLine()]);
//   <LineItems lines={lines} onChange={setLines} errors={act.fields.items} catalog={packages} />
//   apiPost(url, { items: toPayload(lines) })
//
// The total shown here is only a preview: the server works out the real amounts.

import { Btn } from "./Btn";
import { controlClass, Input } from "./Form";
import { moneyExact as money } from "@/lib/format";

export type Line = { key: number; description: string; quantity: string; unit_price: string; package?: number | null; addon?: number | null };
export type CatalogEntry = { kind: "package" | "addon"; id: number; name: string; price: string };

let nextKey = 1;
export const blankLine = (patch: Partial<Line> = {}): Line => ({ key: nextKey++, description: "", quantity: "1", unit_price: "", ...patch });

/** Lines from the API ({description, quantity, unit_price}) into editable lines. */
export const toLines = (items: { description: string; quantity: string | number; unit_price: string | number | null; package?: number | null; addon?: number | null }[]): Line[] =>
  items.map((i) => blankLine({ description: i.description, quantity: String(Number(i.quantity)), unit_price: i.unit_price === null ? "" : String(i.unit_price), package: i.package ?? null, addon: i.addon ?? null }));

/** What to send to the API. */
export const toPayload = (lines: Line[]) =>
  lines.map(({ description, quantity, unit_price, package: pkg, addon }) => ({ description, quantity, unit_price, ...(pkg ? { package: pkg } : {}), ...(addon ? { addon } : {}) }));

export const lineAmount = (l: Line) => {
  const q = Number(l.quantity);
  const p = Number(l.unit_price);
  return Number.isFinite(q) && Number.isFinite(p) ? Math.round(q * p * 100) / 100 : 0;
};
export const linesTotal = (lines: Line[]) => Math.round(lines.reduce((sum, l) => sum + lineAmount(l), 0) * 100) / 100;

export function LineItems({ lines, onChange, errors, catalog = [], label = "Line items" }: {
  lines: Line[]; onChange: (lines: Line[]) => void; errors?: string[]; catalog?: CatalogEntry[]; label?: string;
}) {
  const update = (key: number, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: number) => onChange(lines.length > 1 ? lines.filter((l) => l.key !== key) : [blankLine()]);
  const addFromCatalog = (value: string) => {
    const entry = catalog.find((c) => `${c.kind}:${c.id}` === value);
    if (!entry) return;
    const line = blankLine({ description: entry.name, unit_price: String(Number(entry.price)), [entry.kind]: entry.id });
    const empty = lines.length === 1 && !lines[0].description && !lines[0].unit_price;
    onChange(empty ? [line] : [...lines, line]);
  };

  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-semibold text-charcoal">{label}</legend>
      <div className="hidden grid-cols-[1fr_5rem_8rem_7rem_2rem] gap-2 px-1 text-xs uppercase tracking-wider text-muted sm:grid">
        <span>Description</span><span>Qty</span><span>Unit price</span><span className="text-right">Amount</span><span />
      </div>
      <ul className="space-y-2">
        {lines.map((l, n) => (
          <li key={l.key} className="grid grid-cols-2 gap-2 rounded-xl border border-line p-2 sm:grid-cols-[1fr_5rem_8rem_7rem_2rem] sm:items-center sm:border-0 sm:p-0">
            <label className="sr-only" htmlFor={`line-d-${l.key}`}>Line {n + 1} description</label>
            <Input id={`line-d-${l.key}`} rule="title" required className="col-span-2 sm:col-span-1" placeholder="e.g. Videographer, full day" value={l.description}
              onChange={(e) => update(l.key, { description: e.target.value })} />
            <label className="sr-only" htmlFor={`line-q-${l.key}`}>Line {n + 1} quantity</label>
            <Input id={`line-q-${l.key}`} rule="quantity" required type="number" min="0.01" step="0.01" value={l.quantity}
              onChange={(e) => update(l.key, { quantity: e.target.value })} />
            <label className="sr-only" htmlFor={`line-p-${l.key}`}>Line {n + 1} unit price (LKR)</label>
            <Input id={`line-p-${l.key}`} rule="money" required type="number" min="0" step="0.01" placeholder="LKR" value={l.unit_price}
              onChange={(e) => update(l.key, { unit_price: e.target.value })} />
            <span className="self-center text-right text-sm font-semibold text-charcoal">{money(lineAmount(l))}</span>
            <button type="button" onClick={() => remove(l.key)} aria-label={`Remove line ${n + 1}`}
              className="justify-self-end rounded-md p-1 text-muted hover:bg-ivory hover:text-burgundy focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy">✕</button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <Btn small variant="outline" onClick={() => onChange([...lines, blankLine()])}>Add line</Btn>
          {catalog.length > 0 && (
            <>
              <label className="sr-only" htmlFor="line-catalog">Add a package or add-on</label>
              <select id="line-catalog" className={`${controlClass} !w-56 !py-1.5 text-xs`} value="" onChange={(e) => addFromCatalog(e.target.value)}>
                <option value="">Add a package or add-on…</option>
                {catalog.map((c) => (<option key={`${c.kind}:${c.id}`} value={`${c.kind}:${c.id}`}>{c.name} ({money(c.price)})</option>))}
              </select>
            </>
          )}
        </div>
        <p className="text-sm">Total <span className="ml-2 font-display text-xl text-burgundy">{money(linesTotal(lines))}</span></p>
      </div>
      {errors && errors.length > 0 && (
        <ul role="alert" className="space-y-0.5 text-sm text-burgundy">{errors.map((e) => (<li key={e}>{e}</li>))}</ul>
      )}
    </fieldset>
  );
}
