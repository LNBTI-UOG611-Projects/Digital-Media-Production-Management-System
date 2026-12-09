"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Input, Select } from "./Form";
import { Empty, ErrorBox, Loading } from "./State";

/**
 * A themed table with loading, error and empty states. Any role can use it.
 *
 *   <DataTable
 *     label="Equipment" rows={data?.items} rowKey={(i) => i.id} loading={loading} error={error} onRetry={reload}
 *     empty="No equipment yet." minWidthClass="min-w-[760px]"
 *     columns={[{ key: "item", header: "Item", render: (i) => i.serial_no }, …]}
 *     search={{ value: q, onChange: setQ, placeholder: "Search…" }}
 *     filters={[{ key: "status", label: "Status", value: st, onChange: setSt, options: [{ value: "", label: "All" }, …] }]}
 *     onRowClick={(i) => router.push(`/manager/equipment/${i.id}`)}
 *     rowActions={(i) => [{ label: "Retire", onClick: () => retire(i), danger: true }]}
 *   />
 *
 * Search and filters are controlled: the page decides whether they filter on the server (query string) or locally.
 * Clicks on buttons, links and form controls inside a row do not trigger onRowClick.
 */
export type Column<T> = {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** Extra classes for the cell, e.g. "text-muted" or "text-right". */
  className?: string;
};

export type TableFilter = {
  key: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
};

export type RowAction = { label: string; onClick: () => void; danger?: boolean; disabled?: boolean };

const INTERACTIVE = "a,button,input,select,textarea,label,[role=menu]";

function ActionsMenu({ actions, label }: { actions: RowAction[]; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative inline-block text-left">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className="rounded-md px-2 py-1 text-muted hover:bg-ivory hover:text-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {open && (
        <ul role="menu" className="absolute right-0 z-20 mt-1 min-w-40 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-lg">
          {actions.map((a) => (
            <li key={a.label} role="none">
              <button
                type="button"
                role="menuitem"
                disabled={a.disabled}
                onClick={() => { setOpen(false); a.onClick(); }}
                className={`block w-full px-4 py-2 text-left text-sm hover:bg-ivory focus:bg-ivory focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${a.danger ? "text-burgundy" : "text-charcoal"}`}
              >
                {a.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DataTable<T>({
  label, rows, columns, rowKey, loading = false, error, onRetry, empty = "Nothing here yet.",
  search, filters = [], onRowClick, rowActions, minWidthClass = "min-w-[640px]",
}: {
  /** Names the table for screen readers. */
  label: string;
  /** undefined while nothing has loaded yet. */
  rows?: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  empty?: ReactNode;
  search?: { value: string; onChange: (value: string) => void; placeholder?: string };
  filters?: TableFilter[];
  onRowClick?: (row: T) => void;
  rowActions?: (row: T) => RowAction[];
  /** A Tailwind min-width class, written out in full (e.g. "min-w-[760px]"), so narrow screens scroll sideways. */
  minWidthClass?: string;
}) {
  const toolbar = (search || filters.length > 0) && (
    <div className="flex flex-wrap items-end gap-3">
      {search && (
        <div className="min-w-56 flex-1">
          <label htmlFor={`${label}-search`} className="sr-only">Search {label}</label>
          <Input id={`${label}-search`} type="search" value={search.value} placeholder={search.placeholder ?? "Search…"} onChange={(e) => search.onChange(e.target.value)} />
        </div>
      )}
      {filters.map((f) => (
        <div key={f.key}>
          <label htmlFor={`${label}-${f.key}`} className="sr-only">{f.label}</label>
          <Select id={`${label}-${f.key}`} value={f.value} onChange={(e) => f.onChange(e.target.value)} className="!w-auto">
            {f.options.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
          </Select>
        </div>
      ))}
    </div>
  );

  let body: ReactNode;
  if (error && !rows) body = <ErrorBox message={error} onRetry={onRetry} />;
  else if (!rows) body = loading ? <Loading /> : null;
  else if (rows.length === 0) body = <>{error && <ErrorBox message={error} onRetry={onRetry} />}<Empty>{empty}</Empty></>;
  else {
    const clickRow = (row: T, target: EventTarget) => {
      if (onRowClick && !(target instanceof Element && target.closest(INTERACTIVE))) onRowClick(row);
    };
    body = (
      <>
        {error && <ErrorBox message={error} onRetry={onRetry} />}
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className={`w-full ${minWidthClass} text-sm`} aria-label={label} aria-busy={loading || undefined}>
            <thead className="bg-ivory text-left text-xs uppercase tracking-wider text-muted">
              <tr>
                {columns.map((c) => (<th key={c.key} scope="col" className="px-4 py-3">{c.header}</th>))}
                {rowActions && <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className={`border-t border-line ${onRowClick ? "cursor-pointer hover:bg-ivory/60 focus:bg-ivory/60 focus:outline-none" : ""}`}
                  onClick={onRowClick ? (e) => clickRow(row, e.target) : undefined}
                  onKeyDown={onRowClick ? (e) => { if (e.key === "Enter" && e.target === e.currentTarget) onRowClick(row); } : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                >
                  {columns.map((c) => (<td key={c.key} className={`px-4 py-3 ${c.className ?? ""}`}>{c.render(row)}</td>))}
                  {rowActions && <td className="px-4 py-3 text-right"><ActionsMenu actions={rowActions(row)} label={`Actions for row ${rowKey(row)}`} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  return toolbar ? <div className="space-y-3">{toolbar}{body}</div> : <>{body}</>;
}
