"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { requestNotes, type BookingRow } from "@/components/manager/BookingsPage";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Combobox } from "@/components/ui/Combobox";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { apiPost } from "@/lib/apiClient";
import { fmtDate, money } from "@/lib/format";
import { SHOW_TEMPLATE_PICKER } from "@/lib/manager";
import type { ClientOptions, ProjectRow, Stage } from "@/lib/managerTypes";
import { useAction, useApi } from "@/lib/useApiClient";

type Quotes = { results: { id: number; client: string; service: string; total: string; event_date: string | null }[]; templates: { id: number; name: string }[] };

function FromQuotation({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { data, error, loading } = useApi<Quotes>("/manager/projects/quotations/");
  const [quotation, setQuotation] = useState("");
  const [template, setTemplate] = useState("");
  const [title, setTitle] = useState("");
  const [large, setLarge] = useState(false);
  const act = useAction();
  const guard = useConfirmedSubmit();

  async function save() {
    const out = await act.run(() => apiPost<{ id: number }>("/manager/projects/from-quotation/", { quotation, template: template || null, title, is_large: large }));
    if (out) { onClose(); router.push(`/manager/projects/${out.id}`); }
  }

  return (
    <>
      {loading && <Loading />}
      {error && <ErrorBox message={error} />}
      {data && data.results.length === 0 && <Empty>No accepted quotations are waiting for a project. Use &ldquo;Without a quotation&rdquo; for a walk-in or repeat client.</Empty>}
      {data && data.results.length > 0 && (
        <div className="space-y-4">
          <FormError message={act.error} />
          <Field label="Accepted quotation" htmlFor="q">
            <Select id="q" value={quotation} onChange={(e) => setQuotation(e.target.value)}>
              <option value="">Choose a quotation…</option>
              {data.results.map((q) => (<option key={q.id} value={q.id}>{q.client}: {q.service} ({money(q.total)})</option>))}
            </Select>
          </Field>
          {SHOW_TEMPLATE_PICKER && (
            <Field label="Template (optional)" htmlFor="t">
              <Select id="t" value={template} onChange={(e) => setTemplate(e.target.value)}>
                <option value="">No template</option>
                {data.templates.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
              </Select>
            </Field>
          )}
          <Field label="Project title (optional)" htmlFor="title" hint="Leave empty to use the client and service name.">
            <Input id="title" rule="title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={large} onChange={(e) => setLarge(e.target.checked)} className="h-4 w-4 accent-burgundy" />
            Hire freelancers
          </label>
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
            <Btn onClick={(e) => {
              const q = data.results.find((x) => String(x.id) === quotation);
              guard.request(e.currentTarget, {
                title: "Create this project?",
                message: <p>A project is created from the accepted quotation{q ? ` for ${q.client}: ${q.service} (${money(q.total)})` : ""}, with the client&apos;s date, location and brief.</p>,
                confirmLabel: "Create project",
              }, save);
            }} disabled={!quotation || act.busy}>{act.busy ? "Creating…" : "Create project"}</Btn>
          </div>
        </div>
      )}
      {guard.modal}
    </>
  );
}

/** A walk-in or repeat client: no quotation. The project starts at "Quoted", so the deposit is still needed to confirm it. */
function WithoutQuotation({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const { data, error, loading } = useApi<ClientOptions>(`/manager/projects/clients/?${new URLSearchParams({ q: search.trim() })}`);
  const [form, setForm] = useState({ client: "", title: "", start_date: "", end_date: "", location: "", budget: "", notes: "", template: "", is_large: false });
  // The chosen client's open bookings / quotation requests. The project must be made from one of them ("<id>") or marked separate.
  const requests = useApi<{ results: BookingRow[] }>(form.client ? `/manager/bookings/?client=${form.client}&show=open` : null);
  const openRequests = (requests.data?.results ?? []).filter((r) => r.can_make_project);
  const [source, setSource] = useState("");
  const act = useAction();
  const guard = useConfirmedSubmit();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const err = (k: string) => act.fields[k]?.[0];

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const linked = openRequests.find((r) => String(r.id) === source);
    guard.request(e.currentTarget, {
      title: "Create this project?",
      message: <p>&ldquo;{form.title}&rdquo; is created without a quotation{linked ? `, from ${linked.request_type_label.toLowerCase()} #${linked.id} (which is marked accepted)` : ""}. It starts at Quoted.</p>,
      confirmLabel: "Create project",
    }, save);
  }

  async function save() {
    const link = openRequests.length > 0 && source !== "separate" ? { enquiry: Number(source) } : { no_request: true };
    const out = await act.run(() => apiPost<{ id: number }>("/manager/projects/", { ...form, client: Number(form.client), template: form.template || null, ...link }));
    if (out) { onClose(); router.push(`/manager/projects/${out.id}`); }
  }

  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      <FormError message={act.error} />
      <Field label="Client" htmlFor="client" error={err("client")} hint={form.client ? undefined : "Type a company or contact name, then choose from the list."}>
        <Combobox
          id="client" required placeholder="Search clients…" loading={loading}
          value={form.client} onChange={(client) => { setForm({ ...form, client }); setSource(""); }}
          query={search} onQueryChange={setSearch} emptyText="No clients match"
          options={(data?.results ?? []).map((c) => ({
            value: String(c.id), label: c.name,
            detail: `${c.contact ? `${c.contact} · ` : ""}${c.projects} past project${c.projects === 1 ? "" : "s"}`,
          }))}
        />
      </Field>
      {error && <ErrorBox message={error} />}
      {openRequests.length > 0 && (
        <fieldset className="space-y-2 rounded-xl border border-burgundy bg-peach/20 p-4">
          <legend className="px-1 text-sm font-semibold text-charcoal">This client has {openRequests.length} open request{openRequests.length === 1 ? "" : "s"}. Is this project one of them?</legend>
          {openRequests.map((r) => (
            <label key={r.id} className="flex items-start gap-2 text-sm">
              <input type="radio" name="np-source" value={r.id} checked={source === String(r.id)} className="mt-1 h-4 w-4 accent-burgundy"
                onChange={() => {
                  setSource(String(r.id));
                  // fill in what is still empty from the request
                  setForm((f) => ({ ...f, title: f.title || `${r.client.name}: ${r.service}`, start_date: f.start_date || (r.event_date ?? ""),
                    location: f.location || r.location, budget: f.budget || (r.budget ?? ""), notes: f.notes || requestNotes(r) }));
                }} />
              <span>
                Yes, {r.request_type_label.toLowerCase()} #{r.id}: <span className="font-semibold">{r.service}</span>
                <span className="block text-xs text-muted">Sent {fmtDate(r.created_at)}{r.event_date ? ` · date ${fmtDate(r.event_date)}` : ""}{r.budget ? ` · budget ${money(r.budget)}` : ""}. It will be marked accepted and linked to the project.</span>
              </span>
            </label>
          ))}
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="np-source" value="separate" checked={source === "separate"} onChange={() => setSource("separate")} className="mt-1 h-4 w-4 accent-burgundy" />
            <span>No, this is a separate job<span className="block text-xs text-muted">The requests stay open on the Bookings page.</span></span>
          </label>
        </fieldset>
      )}
      <Field label="Project title" htmlFor="np-title" error={err("title")}><Input id="np-title" rule="title" value={form.title} onChange={set("title")} required /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start date" htmlFor="np-start" error={err("start_date")}><Input id="np-start" type="date" value={form.start_date} onChange={set("start_date")} /></Field>
        <Field label="End date" htmlFor="np-end" error={err("end_date")}><Input id="np-end" type="date" value={form.end_date} onChange={set("end_date")} /></Field>
        <Field label="Location" htmlFor="np-loc"><Input id="np-loc" rule="title" value={form.location} onChange={set("location")} /></Field>
        <Field label="Budget (LKR)" htmlFor="np-budget" error={err("budget")}><Input id="np-budget" rule="money" type="number" min="0" step="0.01" value={form.budget} onChange={set("budget")} /></Field>
      </div>
      {SHOW_TEMPLATE_PICKER && data && data.templates.length > 0 && (
        <Field label="Template (optional)" htmlFor="np-t">
          <Select id="np-t" value={form.template} onChange={set("template")}>
            <option value="">No template</option>
            {data.templates.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
          </Select>
        </Field>
      )}
      <Field label="Notes" htmlFor="np-notes"><Textarea id="np-notes" rule="text" value={form.notes} onChange={set("notes")} /></Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.is_large} onChange={(e) => setForm({ ...form, is_large: e.target.checked })} className="h-4 w-4 accent-burgundy" />
        Hire freelancers
      </label>
      <p className="text-xs text-muted">There is no quotation, so the project starts at Quoted and you write the deposit invoice yourself (the suggestion is half the budget). It needs a paid deposit, or the owner&apos;s waiver, to be confirmed.</p>
      <div className="flex justify-end gap-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn type="submit" disabled={!form.client || !form.title.trim() || act.busy || requests.loading || (openRequests.length > 0 && !source)}>{act.busy ? "Creating…" : "Create project"}</Btn>
      </div>
      {guard.modal}
    </form>
  );
}

function NewProject({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<"quote" | "direct">("quote");
  return (
    <Modal title="New project" onClose={onClose} wide>
      <div className="space-y-4">
        <Tabs label="How the project starts" value={mode} onChange={setMode}
          tabs={[{ value: "quote", label: "From a quotation" }, { value: "direct", label: "Without a quotation" }]} />
        {mode === "quote" ? <FromQuotation onClose={onClose} /> : <WithoutQuotation onClose={onClose} />}
      </div>
    </Modal>
  );
}

export default function ProjectsPage() {
  const [stage, setStage] = useState("");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const path = `/manager/projects/?${new URLSearchParams({ ...(stage ? { stage } : {}), ...(q ? { q } : {}) })}`;
  const { data, error, loading, reload } = useApi<{ results: ProjectRow[]; stages: Stage[] }>(path);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHead title="Projects" subtitle="Every job from quotation to payment" actions={<Btn onClick={() => setCreating(true)}>New project</Btn>} />
      <div className="flex flex-wrap gap-3">
        <div className="w-full sm:w-72">
          <label htmlFor="search" className="sr-only">Search projects</label>
          <Input id="search" placeholder="Search by title or client" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="w-full sm:w-56">
          <label htmlFor="stage" className="sr-only">Filter by stage</label>
          <Select id="stage" value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">All active stages</option>
            {data?.stages.map((s) => (<option key={s.value} value={s.value}>{s.label}</option>))}
          </Select>
        </div>
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (
        <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
          {data.results.length === 0 ? (
            <Empty>No projects match.</Empty>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-line bg-white">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-ivory text-left text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3">Project</th><th scope="col" className="px-4 py-3">Client</th>
                    <th scope="col" className="px-4 py-3">Stage</th><th scope="col" className="px-4 py-3">Dates</th><th scope="col" className="px-4 py-3">Crew</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((p) => (
                    <tr key={p.id} className="border-t border-line hover:bg-ivory">
                      <td className="px-4 py-3">
                        <Link href={`/manager/projects/${p.id}`} className="font-semibold text-burgundy hover:underline">{p.title}</Link>
                        {p.is_large && <span className="ml-2"><Badge tone="info">Large</Badge></span>}
                      </td>
                      <td className="px-4 py-3">{p.client}<span className="block text-xs text-muted">{p.client_type === "company" ? "Company" : "Individual"}</span></td>
                      <td className="px-4 py-3"><Badge tone={statusTone(p.stage)}>{p.stage_label}</Badge></td>
                      <td className="px-4 py-3 text-muted">{fmtDate(p.start_date)}{p.end_date && p.end_date !== p.start_date ? ` to ${fmtDate(p.end_date)}` : ""}</td>
                      <td className="px-4 py-3">{p.roles_total === 0 ? <span className="text-muted">No roles yet</span> : <span className={p.roles_filled < p.roles_total ? "font-semibold text-burgundy" : ""}>{p.roles_filled} of {p.roles_total} filled</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {creating && <NewProject onClose={() => { setCreating(false); reload(); }} />}
    </div>
  );
}
