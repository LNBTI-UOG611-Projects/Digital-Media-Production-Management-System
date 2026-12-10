"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, CardTitle, DemoBanner, EmptyState, Field, Modal, Notice, StatusBadge, fmtDate, inputClass, label } from "@/components/portal/ui";
import { PROJECT_STAGES, projects as initialProjects, type Deliverable, type Project } from "@/lib/mock/client";

export default function ProjectsView() {
  const router = useRouter();
  const params = useSearchParams();
  const [projects, setProjects] = useState(initialProjects);
  const [notice, setNotice] = useState("");
  const selectedId = Number(params.get("id")) || projects[0].id;
  const project = projects.find((p) => p.id === selectedId) ?? projects[0];

  function update(fn: (p: Project) => Project, message: string) {
    setProjects((all) => all.map((p) => (p.id === project.id ? fn(p) : p)));
    setNotice(message);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <nav aria-label="Projects">
        <ul className="space-y-2">
          {projects.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => {
                  setNotice("");
                  router.replace(`/client/projects?id=${p.id}`, { scroll: false });
                }}
                aria-current={p.id === project.id ? "true" : undefined}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  p.id === project.id ? "border-burgundy bg-white shadow-sm" : "border-line bg-white/60 hover:border-gold"
                }`}
              >
                <p className="text-sm font-semibold text-charcoal">{p.title}</p>
                <p className="mt-1 text-xs text-muted">{label(p.stage)}</p>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 space-y-6">
        <DemoBanner />
        {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}

        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-burgundy">{project.title}</h2>
              <p className="mt-1 text-sm text-muted">
                {project.package} package · {fmtDate(project.start_date)} – {fmtDate(project.end_date)} · Project manager: {project.manager}
              </p>
            </div>
            <StatusBadge status={project.stage} />
          </div>
          <StageTracker stage={project.stage} />
        </Card>

        {project.script && <ScriptCard key={project.id} project={project} update={update} />}

        <Card>
          <CardTitle>Deliverables</CardTitle>
          {project.deliverables.length === 0 ? (
            <EmptyState>Nothing to review yet. We will notify you when the first proof is ready.</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {project.deliverables.map((d) => (
                <DeliverableRow key={d.id} d={d} limit={project.revision_limit} update={update} />
              ))}
            </ul>
          )}
        </Card>

        <CrewCard project={project} update={update} />

        <Card>
          <CardTitle>Project updates</CardTitle>
          <ol className="relative space-y-4 border-l-2 border-line pl-5">
            {project.updates.map((u) => (
              <li key={u.when + u.text} className="relative">
                <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-gold" aria-hidden="true" />
                <p className="text-sm text-charcoal">{u.text}</p>
                <p className="text-xs text-muted">{fmtDate(u.when)}</p>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

type Update = (fn: (p: Project) => Project, message: string) => void;

function StageTracker({ stage }: { stage: Project["stage"] }) {
  const current = PROJECT_STAGES.indexOf(stage);
  return (
    <ol className="mt-6 grid grid-cols-7 gap-1" aria-label="Project stages">
      {PROJECT_STAGES.map((s, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo";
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

function DeliverableRow({ d, limit, update }: { d: Deliverable; limit: number; update: Update }) {
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const left = limit - d.revisions_used;

  function setStatus(status: Deliverable["status"], extra: Partial<Deliverable> = {}) {
    return (p: Project) => ({ ...p, deliverables: p.deliverables.map((x) => (x.id === d.id ? { ...x, status, ...extra } : x)) });
  }

  function submitChanges() {
    if (comment.trim().length < 10) {
      setError("Please describe the changes you need (at least 10 characters).");
      return;
    }
    update(setStatus("changes requested", { revisions_used: d.revisions_used + 1 }), `Revision request sent for “${d.name}”. The team will upload a new version.`);
    setRejecting(false);
    setComment("");
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div>
        <p className="font-medium text-charcoal">
          {d.name} <span className="text-sm font-normal text-muted">· v{d.version_no}</span>
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          <StatusBadge status={d.status} />
          <span>
            {d.revisions_used} of {limit} revision rounds used
          </span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={d.final_link ?? d.proof_link} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-burgundy hover:border-burgundy">
          {d.final_link ? "Download final" : "Open proof"} ↗
        </a>
        {d.status === "review" && (
          <>
            <Button onClick={() => update(setStatus("approved"), `“${d.name}” approved. Thank you!`)}>Approve</Button>
            <Button variant="danger" onClick={() => setRejecting(true)}>
              Request changes
            </Button>
          </>
        )}
      </div>

      <Modal open={rejecting} onClose={() => setRejecting(false)} title={`Request changes: ${d.name}`}>
        {left <= 0 ? (
          <p className="text-sm text-charcoal">
            You have used all {limit} revision rounds in your package. Extra rounds may be charged. Please contact your project manager.
          </p>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              You have <b className="text-charcoal">{left}</b> revision round{left === 1 ? "" : "s"} left.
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
              <Button variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button>
              <Button onClick={submitChanges}>Send request</Button>
            </div>
          </div>
        )}
      </Modal>
    </li>
  );
}

function ScriptCard({ project, update }: { project: Project; update: Update }) {
  const script = project.script!;
  const [voice, setVoice] = useState<number | null>(script.chosen_voice);
  const locked = script.status === "approved";

  return (
    <Card>
      <CardTitle action={<StatusBadge status={script.status} />}>Script and voice casting</CardTitle>
      <a href={script.link} target="_blank" rel="noreferrer" className="text-sm font-semibold text-burgundy hover:underline">
        Read the latest script ↗
      </a>
      <fieldset className="mt-4" disabled={locked}>
        <legend className="mb-2 text-sm font-medium text-charcoal">{locked ? "Chosen voice" : "Choose a voice"}</legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {script.voices.map((v) => (
            <label
              key={v.id}
              className={`flex cursor-pointer gap-3 rounded-xl border p-3 has-[:disabled]:cursor-default ${voice === v.id ? "border-burgundy bg-ivory" : "border-line"}`}
            >
              <input type="radio" name={`voice-${project.id}`} checked={voice === v.id} onChange={() => setVoice(v.id)} className="mt-1 accent-burgundy" />
              <span>
                <span className="block text-sm font-semibold text-charcoal">{v.name}</span>
                <span className="block text-xs text-muted">{v.style}</span>
                <a href={v.sample} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-burgundy hover:underline">
                  ▶ Listen to sample
                </a>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {!locked && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            disabled={voice === null}
            onClick={() =>
              update(
                (p) => ({ ...p, script: { ...script, status: "approved", chosen_voice: voice } }),
                "Script approved and voice confirmed. We will book the recording session.",
              )
            }
          >
            Approve script and voice
          </Button>
          <Button
            variant="danger"
            onClick={() => update((p) => ({ ...p, script: { ...script, status: "changes requested" } }), "We have let the writer know you would like changes to the script.")}
          >
            Request script changes
          </Button>
        </div>
      )}
    </Card>
  );
}

function CrewCard({ project, update }: { project: Project; update: Update }) {
  const canRate = ["review", "delivered", "paid"].includes(project.stage);
  return (
    <Card>
      <CardTitle action={!canRate && <Badge>Rating opens after delivery</Badge>}>Your crew</CardTitle>
      <ul className="grid gap-3 sm:grid-cols-2">
        {project.crew.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
            <div>
              <p className="text-sm font-semibold text-charcoal">{c.name}</p>
              <p className="text-xs text-muted">{c.role}</p>
            </div>
            <Stars
              value={c.rating}
              disabled={!canRate}
              name={c.name}
              onRate={(n) =>
                update(
                  (p) => ({ ...p, crew: p.crew.map((x) => (x.id === c.id ? { ...x, rating: n } : x)) }),
                  `Thanks! You rated ${c.name} ${n} out of 5.`,
                )
              }
            />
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
          onMouseEnter={() => setHover(n)}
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
