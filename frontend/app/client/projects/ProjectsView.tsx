"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, CardTitle, EmptyState, Field, Modal, Notice, StatusBadge, fmtDate, inputClass, label } from "@/components/portal/ui";
import { ErrorText, Loaded, useApi } from "@/components/portal/useApi";
import { ApiError } from "@/lib/api";
import {
  PROJECT_STAGES,
  approveDeliverable,
  getProject,
  getProjects,
  rateCrew,
  requestChanges,
  type ClientDeliverable,
  type CrewMember,
  type ProjectDetail,
  type Stage,
} from "@/lib/client";

const TRACKED = PROJECT_STAGES.slice(PROJECT_STAGES.indexOf("confirmed"), PROJECT_STAGES.indexOf("paid") + 1);

export default function ProjectsView() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useApi(getProjects);
  const selectedId = Number(params.get("id")) || list.data?.[0]?.id || 0;

  return (
    <Loaded state={list}>
      {(projects) =>
        projects.length === 0 ? (
          <EmptyState>You have no projects yet. Accept a quotation and your project will appear here.</EmptyState>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
            <nav aria-label="Projects">
              <ul className="space-y-2">
                {projects.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => router.replace(`/client/projects?id=${p.id}`, { scroll: false })}
                      aria-current={p.id === selectedId ? "true" : undefined}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        p.id === selectedId ? "border-burgundy bg-white shadow-sm" : "border-line bg-white/60 hover:border-gold"
                      }`}
                    >
                      <p className="text-sm font-semibold text-charcoal">{p.title}</p>
                      <p className="mt-1 text-xs text-muted">{label(p.stage)}</p>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            {selectedId > 0 && <ProjectPanel key={selectedId} id={selectedId} />}
          </div>
        )
      }
    </Loaded>
  );
}

function ProjectPanel({ id }: { id: number }) {
  const state = useApi(() => getProject(id), [id]);
  const [notice, setNotice] = useState("");

  const patchDeliverable = (d: ClientDeliverable) =>
    state.setData((p) => p && { ...p, deliverables: p.deliverables.map((x) => (x.id === d.id ? d : x)) });
  const patchCrew = (assignmentId: number, rating: number) =>
    state.setData((p) => p && { ...p, crew: p.crew.map((c) => (c.assignment_id === assignmentId ? { ...c, my_rating: rating } : c)) });

  return (
    <div className="min-w-0 space-y-6">
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}
      <Loaded state={state} skeleton={<div className="h-96 animate-pulse rounded-xl border border-line bg-white" />}>
        {(project) => (
          <>
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-bold text-burgundy">{project.title}</h2>
                  <p className="mt-1 text-sm text-muted">
                    {[
                      project.package && `${project.package} package`,
                      project.start_date && project.end_date && `${fmtDate(project.start_date)} – ${fmtDate(project.end_date)}`,
                      `${project.revision_limit} revision rounds included`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <StatusBadge status={project.stage} />
              </div>
              <StageTracker stage={project.stage} />
            </Card>

            <Card>
              <CardTitle>Deliverables</CardTitle>
              {project.deliverables.length === 0 ? (
                <EmptyState>Nothing to review yet. We will notify you when the first proof is ready.</EmptyState>
              ) : (
                <ul className="divide-y divide-line">
                  {project.deliverables.map((d) => (
                    <DeliverableRow key={d.id} d={d} limit={project.revision_limit} onChange={patchDeliverable} onNotice={setNotice} />
                  ))}
                </ul>
              )}
            </Card>

            <CrewCard project={project} onRated={patchCrew} onNotice={setNotice} />

            <Card>
              <CardTitle>Project updates</CardTitle>
              {project.updates.length === 0 ? (
                <p className="text-sm text-muted">No updates from the team yet.</p>
              ) : (
                <ol className="relative space-y-4 border-l-2 border-line pl-5">
                  {project.updates.map((u) => (
                    <li key={u.id} className="relative">
                      <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-gold" aria-hidden="true" />
                      <p className="whitespace-pre-wrap text-sm text-charcoal">{u.body}</p>
                      <p className="text-xs text-muted">
                        {u.author} · {fmtDate(u.created_at)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </>
        )}
      </Loaded>
    </div>
  );
}

function StageTracker({ stage }: { stage: Stage }) {
  const current = TRACKED.indexOf(stage as (typeof TRACKED)[number]);
  if (stage === "enquiry" || stage === "quoted") return <p className="mt-4 text-sm text-muted">Work starts once the quotation is accepted.</p>;
  const done = current === -1; // closed
  return (
    <ol className="mt-6 grid grid-cols-7 gap-1" aria-label="Project stages">
      {TRACKED.map((s, i) => {
        const state = done || i < current ? "done" : i === current ? "current" : "todo";
        return (
          <li key={s} className="text-center" aria-current={state === "current" ? "step" : undefined}>
            <div className={`h-2 rounded-full ${state === "todo" ? "bg-line/70" : state === "current" ? "bg-gold" : "bg-burgundy"}`} />
            <p className={`mt-2 hidden text-xs sm:block ${state === "current" ? "font-semibold text-burgundy" : "text-muted"}`}>{label(s)}</p>
          </li>
        );
      })}
    </ol>
  );
}

function DeliverableRow({
  d,
  limit,
  onChange,
  onNotice,
}: {
  d: ClientDeliverable;
  limit: number;
  onChange: (d: ClientDeliverable) => void;
  onNotice: (m: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const v = d.latest_version;
  const left = limit - d.revisions_used;

  async function run(action: () => Promise<ClientDeliverable>, message: string) {
    setBusy(true);
    setError("");
    try {
      onChange(await action());
      onNotice(message);
      setRejecting(false);
      setComment("");
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.comment ?? err.message) : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function submitChanges() {
    if (comment.trim().length < 10) {
      setError("Please describe the changes you need (at least 10 characters).");
      return;
    }
    run(() => requestChanges(d.id, comment.trim()), `Change request sent for “${d.name}”. The team will upload a new version.`);
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div>
        <p className="font-medium text-charcoal">
          {d.name} <span className="text-sm font-normal text-muted">· {label(d.type)}{v && ` · v${v.version_no}`}</span>
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          {v ? <StatusBadge status={d.status} /> : <Badge>In production</Badge>}
          <span>
            {d.revisions_used} of {limit} revision rounds used
          </span>
        </p>
        {error && !rejecting && <p className="mt-2 text-xs text-red-700">{error}</p>}
      </div>
      {v && (
        <div className="flex flex-wrap gap-2">
          <a href={v.final_link ?? v.proof_link} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-burgundy hover:border-burgundy">
            {v.final_link ? "Download final" : "Open proof"} ↗
          </a>
          {d.can_respond && (
            <>
              <Button disabled={busy} onClick={() => run(() => approveDeliverable(d.id), `“${d.name}” approved. Thank you!`)}>
                Approve
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => setRejecting(true)}>
                Request changes
              </Button>
            </>
          )}
        </div>
      )}

      <Modal open={rejecting} onClose={() => !busy && setRejecting(false)} title={`Request changes: ${d.name}`}>
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {left > 0 ? (
              <>
                You have <b className="text-charcoal">{left}</b> revision round{left === 1 ? "" : "s"} left in your package.
              </>
            ) : (
              <>You have used all {limit} included revision rounds. Further rounds may be charged.</>
            )}
          </p>
          <Field label="What should we change?" htmlFor={`c-${d.id}`} error={error}>
            <textarea
              id={`c-${d.id}`}
              rows={4}
              value={comment}
              onChange={(e) => {
                setComment(e.target.value);
                setError("");
              }}
              placeholder="e.g. At 0:12 the logo appears too late. Please make the music quieter under the voice-over."
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setRejecting(false)}>Cancel</Button>
            <Button disabled={busy} onClick={submitChanges}>{busy ? "Sending…" : "Send request"}</Button>
          </div>
        </div>
      </Modal>
    </li>
  );
}

function CrewCard({ project, onRated, onNotice }: { project: ProjectDetail; onRated: (id: number, n: number) => void; onNotice: (m: string) => void }) {
  const [error, setError] = useState("");
  if (project.crew.length === 0) return null;

  async function rate(c: CrewMember, n: number) {
    setError("");
    const before = c.my_rating;
    onRated(c.assignment_id, n);
    try {
      await rateCrew(c.assignment_id, n);
      onNotice(`Thanks! You rated ${c.name} ${n} out of 5.`);
    } catch (err) {
      onRated(c.assignment_id, before ?? 0);
      setError(err instanceof Error ? err.message : "Could not save your rating.");
    }
  }

  return (
    <Card>
      <CardTitle action={!project.can_rate && <Badge>Rating opens when the work is ready for review</Badge>}>Your crew</CardTitle>
      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {project.crew.map((c) => (
          <li key={c.assignment_id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
            <div>
              <p className="text-sm font-semibold text-charcoal">{c.name}</p>
              <p className="text-xs text-muted">{c.role_type}</p>
            </div>
            <Stars value={c.my_rating} disabled={!project.can_rate} name={c.name} onRate={(n) => rate(c, n)} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Stars({ value, disabled, name, onRate }: { value: number | null; disabled: boolean; name: string; onRate: (n: number) => void }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value || 0;
  return (
    <div className="flex" role="group" aria-label={`Rate ${name}`} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          disabled={disabled}
          onClick={() => onRate(n)}
          onMouseEnter={() => !disabled && setHover(n)}
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          aria-pressed={value === n}
          className={`px-0.5 text-xl leading-none disabled:cursor-not-allowed ${n <= shown ? "text-gold" : "text-line"}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}
