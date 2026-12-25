"use client";

import Link from "next/link";
import { Printer } from "lucide-react";
import { useState } from "react";
import { flushSync } from "react-dom";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { DataTable } from "@/components/ui/DataTable";
import { Field, FormError, Input, Select } from "@/components/ui/Form";
import { PageHead } from "@/components/ui/PageHead";
import { apiGet } from "@/lib/apiClient";
import { fmtDateTime, fmtDateYear, titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";

type Kind = "override" | "cancel" | "delete" | "decision";
type Entry = {
  id: number; at: string; kind: Kind; kind_label: string; action: string; summary: string; reason: string; entity: string;
  project_id: number | null; project_title: string | null; user: { id: number; name: string; role: string } | null;
};
type AuditList = { count: number; next: string | null; previous: string | null; results: Entry[]; kinds: { value: Kind; label: string }[] };
type ProjectOption = { id: number; title: string; stage: string };

const KIND_TONE: Record<Kind, Tone> = { override: "warn", cancel: "bad", delete: "neutral", decision: "info" };
const PAGE = 50;
const PRINT_PAGE = 200; // the API's largest page
const PRINT_MAX_PAGES = 25; // print at most 5,000 entries

/** Read-only audit trail: overrides, cancellations, deletes and decisions. Filter by date range, kind and project, and print what matches. */
export default function AuditPage() {
  const [kind, setKind] = useState("");
  const [project, setProject] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({ page: String(page) });
  if (kind) params.set("action", kind);
  if (project) params.set("project", project);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const list = useApi<AuditList>(`/manager/audit/?${params}`);
  const projects = useApi<{ results: ProjectOption[] }>("/manager/audit/projects/");

  const filtered = (fn: (v: string) => void) => (v: string) => { fn(v); setPage(1); };
  const clear = () => { setKind(""); setProject(""); setFrom(""); setTo(""); setPage(1); };
  const pages = list.data ? Math.max(1, Math.ceil(list.data.count / PAGE)) : 1;
  const badRange = from && to && to < from;

  // Printing covers every entry matching the filters, not only the page on screen: load them all, then print.
  const printing = useAction();
  const [printRows, setPrintRows] = useState<{ rows: Entry[]; total: number } | null>(null);
  const printAll = () => printing.run(async () => {
    const q = new URLSearchParams(params);
    q.set("page_size", String(PRINT_PAGE));
    const rows: Entry[] = [];
    let total = 0;
    for (let p = 1; p <= PRINT_MAX_PAGES; p++) {
      q.set("page", String(p));
      const res = await apiGet<AuditList>(`/manager/audit/?${q}`);
      rows.push(...res.results);
      total = res.count;
      if (!res.next) break;
    }
    flushSync(() => setPrintRows({ rows, total })); // render the print table before the dialog opens
    window.print(); // blocks until the print dialog closes
    setPrintRows(null);
  });

  const kindLabel = list.data?.kinds.find((k) => k.value === kind)?.label;
  const projectTitle = projects.data?.results.find((p) => String(p.id) === project)?.title;
  const filterSummary = [
    kindLabel ? `${kindLabel}s` : "All actions",
    projectTitle ?? "All projects",
    from || to ? `${from ? fmtDateYear(from) : "the start"} to ${to ? fmtDateYear(to) : "today"}` : "All dates",
  ].join(" · ");

  return (
    <div className="mx-auto max-w-6xl space-y-5 print:max-w-none">
      <div className="space-y-2 print:hidden">
        <PageHead
          title="Audit log"
          actions={(
            <Btn variant="outline" onClick={printAll} disabled={printing.busy || !list.data || list.data.count === 0 || !!badRange}>
              <Printer size={16} aria-hidden="true" /> {printing.busy ? "Preparing…" : "Print or save as PDF"}
            </Btn>
          )}
        />
        <FormError message={printing.error} />
      </div>

      <form className="print:hidden flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4" onSubmit={(e) => e.preventDefault()} aria-label="Filter the audit log">
        <Field label="Action" htmlFor="audit-kind">
          <Select id="audit-kind" value={kind} onChange={(e) => filtered(setKind)(e.target.value)} className="!w-44">
            <option value="">All four kinds</option>
            {(list.data?.kinds ?? []).map((k) => (<option key={k.value} value={k.value}>{k.label}s</option>))}
          </Select>
        </Field>
        <Field label="Project" htmlFor="audit-project">
          <Select id="audit-project" value={project} onChange={(e) => filtered(setProject)(e.target.value)} className="!w-56">
            <option value="">All projects</option>
            {(projects.data?.results ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.title}{p.stage === "cancelled" ? " (cancelled)" : ""}</option>
            ))}
          </Select>
        </Field>
        <Field label="From" htmlFor="audit-from">
          <Input id="audit-from" type="date" value={from} max={to || undefined} onChange={(e) => filtered(setFrom)(e.target.value)} className="!w-40" />
        </Field>
        <Field label="To" htmlFor="audit-to" error={badRange ? "Before the start date" : undefined}>
          <Input id="audit-to" type="date" value={to} min={from || undefined} onChange={(e) => filtered(setTo)(e.target.value)} className="!w-40" aria-invalid={!!badRange} />
        </Field>
        <Btn variant="ghost" onClick={clear} disabled={!kind && !project && !from && !to}>Clear filters</Btn>
      </form>

      <div className="print:hidden">
      <DataTable<Entry>
        label="Audit log"
        rows={list.data?.results}
        rowKey={(e) => e.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        empty={kind || project || from || to ? "Nothing matches these filters." : "Nothing has been overridden, cancelled, deleted or decided yet."}
        minWidthClass="min-w-[880px]"
        columns={[
          { key: "at", header: "When", className: "whitespace-nowrap text-muted", render: (e) => <time dateTime={e.at}>{fmtDateTime(e.at)}</time> },
          { key: "kind", header: "Action", render: (e) => <Badge tone={KIND_TONE[e.kind]}>{e.kind_label}</Badge> },
          { key: "what", header: "What happened", render: (e) => <span className="text-charcoal">{e.summary}</span> },
          { key: "reason", header: "Reason", render: (e) => (e.reason ? <span className="text-charcoal">{e.reason}</span> : <span className="text-muted">None given</span>) },
          {
            key: "who", header: "Who",
            render: (e) => (e.user
              ? <span><span className="block text-charcoal">{e.user.name}</span><span className="block text-xs text-muted">{titleCase(e.user.role)}</span></span>
              : <span className="text-muted">Unknown (account removed)</span>),
          },
          {
            key: "about", header: "About",
            render: (e) => (e.project_id
              ? <Link href={`/manager/projects/${e.project_id}`} className="font-semibold text-burgundy hover:underline">{e.project_title ?? `Project ${e.project_id}`}</Link>
              : <span className="text-muted">{titleCase(e.entity)}</span>),
          },
        ]}
      />
      </div>

      {list.data && list.data.count > PAGE && (
        <nav aria-label="Audit log pages" className="print:hidden flex items-center justify-between gap-3 text-sm">
          <Btn variant="outline" small disabled={!list.data.previous || list.loading} onClick={() => setPage((p) => p - 1)}>Newer</Btn>
          <span className="text-muted">Page {page} of {pages} · {list.data.count} entries</span>
          <Btn variant="outline" small disabled={!list.data.next || list.loading} onClick={() => setPage((p) => p + 1)}>Older</Btn>
        </nav>
      )}

      {printRows && <AuditPrint rows={printRows.rows} total={printRows.total} filters={filterSummary} />}
    </div>
  );
}

/** Print-only version of the log: a plain, full-width table of every matching entry. */
function AuditPrint({ rows, total, filters }: { rows: Entry[]; total: number; filters: string }) {
  return (
    <section className="hidden print:block text-[11px] text-black">
      <h1 className="font-display text-2xl">Audit log</h1>
      <p className="mt-1">{filters}</p>
      <p className="mb-3 text-[10px]">
        {rows.length < total ? `First ${rows.length} of ${total} entries` : `${total} ${total === 1 ? "entry" : "entries"}`} · printed {fmtDateTime(new Date().toISOString())}
      </p>
      <table className="w-full border-collapse">
        <thead className="table-header-group">
          <tr className="border-b-2 border-black text-left">
            <th className="py-1 pr-2">When</th>
            <th className="py-1 pr-2">Action</th>
            <th className="py-1 pr-2">What happened</th>
            <th className="py-1 pr-2">Reason</th>
            <th className="py-1 pr-2">Who</th>
            <th className="py-1">About</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className="break-inside-avoid border-b border-gray-300 align-top">
              <td className="whitespace-nowrap py-1 pr-2">{fmtDateTime(e.at)}</td>
              <td className="py-1 pr-2">{e.kind_label}</td>
              <td className="py-1 pr-2">{e.summary}</td>
              <td className="py-1 pr-2">{e.reason || "None given"}</td>
              <td className="py-1 pr-2">{e.user ? `${e.user.name} (${titleCase(e.user.role)})` : "Unknown (account removed)"}</td>
              <td className="py-1">{e.project_id ? (e.project_title ?? `Project ${e.project_id}`) : titleCase(e.entity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
