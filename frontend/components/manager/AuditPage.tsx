"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { DataTable } from "@/components/ui/DataTable";
import { Field, Input, Select } from "@/components/ui/Form";
import { PageHead } from "@/components/ui/PageHead";
import { fmtDateTime, titleCase } from "@/lib/format";
import { useApi } from "@/lib/useApiClient";

type Kind = "override" | "cancel" | "delete" | "decision";
type Entry = {
  id: number; at: string; kind: Kind; kind_label: string; action: string; summary: string; reason: string; entity: string;
  project_id: number | null; project_title: string | null; user: { id: number; name: string; role: string } | null;
};
type AuditList = { count: number; next: string | null; previous: string | null; results: Entry[]; kinds: { value: Kind; label: string }[] };
type ProjectOption = { id: number; title: string; stage: string };

const KIND_TONE: Record<Kind, Tone> = { override: "warn", cancel: "bad", delete: "neutral", decision: "info" };
const PAGE = 50;

/** Read-only audit trail: overrides, cancellations, deletes and decisions. Filter by date range, kind and project. */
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

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHead title="Audit log" subtitle="Overrides, cancellations, deletes and decisions: who did what, and why" />

      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4" onSubmit={(e) => e.preventDefault()} aria-label="Filter the audit log">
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

      {list.data && list.data.count > PAGE && (
        <nav aria-label="Audit log pages" className="flex items-center justify-between gap-3 text-sm">
          <Btn variant="outline" small disabled={!list.data.previous || list.loading} onClick={() => setPage((p) => p - 1)}>Newer</Btn>
          <span className="text-muted">Page {page} of {pages} · {list.data.count} entries</span>
          <Btn variant="outline" small disabled={!list.data.next || list.loading} onClick={() => setPage((p) => p + 1)}>Older</Btn>
        </nav>
      )}
    </div>
  );
}
