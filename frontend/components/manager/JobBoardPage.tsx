"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { apiPost } from "@/lib/apiClient";
import { fmtDateTime, money, titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";

type Role = { id: number; project_id: number; project: string; role_type: string; rate_min: string | null; rate_max: string | null; status: string; applications: number; invitations: number; deadline: string | null };
type Data = { results: Role[]; postable_roles: { id: number; label: string }[]; postable_projects: { id: number; title: string }[] };

/** Role types freelancers may fill (photo and video kinds only: the backend checks the same rule). */
const NEW_ROLE_TYPES = ["Photographer", "Videographer", "Camera operator", "Drone operator"];

function PostRole({ options, projects, onClose, onDone }: { options: Data["postable_roles"]; projects: Data["postable_projects"]; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<"existing" | "new">(options.length ? "existing" : "new");
  const [role, setRole] = useState("");
  const [project, setProject] = useState("");
  const [roleType, setRoleType] = useState(NEW_ROLE_TYPES[0]);
  const [count, setCount] = useState("1");
  const [lo, setLo] = useState("");
  const [hi, setHi] = useState("");
  const [deadline, setDeadline] = useState("");
  const [requirements, setRequirements] = useState("");
  const act = useAction();
  const guard = useConfirmedSubmit();
  const err = (k: string) => act.fields[k]?.[0];
  const target = mode === "existing" ? { project_role: role } : { project, role_type: roleType, count };
  const ready = mode === "existing" ? Boolean(role) : Boolean(project && roleType && Number(count) >= 1);
  const label = mode === "existing" ? options.find((o) => String(o.id) === role)?.label
    : `${projects.find((p) => String(p.id) === project)?.title}: ${roleType}`;
  async function save() {
    const out = await act.run(() => apiPost("/manager/open-roles/", { ...target, rate_min: lo, rate_max: hi, deadline, requirements }));
    if (out) onDone();
  }
  return (
    <Modal title="Post an open role" onClose={onClose}>
      {options.length === 0 && projects.length === 0 ? <Empty>No role can be posted. Freelancers only work on large projects, and there is no large project still in progress. Tick &ldquo;Hire freelancers&rdquo; on a project first.</Empty> : (
        <div className="space-y-4">
          <FormError message={act.error} />
          {options.length > 0 && projects.length > 0 && (
            <div role="radiogroup" aria-label="Which role" className="flex gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="mode" checked={mode === "existing"} onChange={() => setMode("existing")} className="accent-burgundy" />A role already on a project</label>
              <label className="flex items-center gap-2"><input type="radio" name="mode" checked={mode === "new"} onChange={() => setMode("new")} className="accent-burgundy" />A new role</label>
            </div>
          )}
          {mode === "existing" ? (
            <Field label="Role" htmlFor="role" error={err("project_role")}><Select id="role" value={role} onChange={(e) => setRole(e.target.value)}><option value="">Choose a role…</option>{options.map((o) => (<option key={o.id} value={o.id}>{o.label}</option>))}</Select></Field>
          ) : (
            <>
              <Field label="Project" htmlFor="project" error={err("project")} hint="Large projects only: freelancers cannot work on small ones."><Select id="project" value={project} onChange={(e) => setProject(e.target.value)}><option value="">Choose a project…</option>{projects.map((p) => (<option key={p.id} value={p.id}>{p.title}</option>))}</Select></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Role type" htmlFor="role-type" error={err("role_type") ?? err("project_role")}><Select id="role-type" value={roleType} onChange={(e) => setRoleType(e.target.value)}>{NEW_ROLE_TYPES.map((t) => (<option key={t} value={t}>{t}</option>))}</Select></Field>
                <Field label="People needed" htmlFor="count" error={err("count")}><Input id="count" type="number" min="1" max="50" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
              </div>
              <p className="text-xs text-muted">The role is added to the project and posted together.</p>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Lowest rate (LKR)" htmlFor="lo"><Input id="lo" type="number" rule="money" min="0" value={lo} onChange={(e) => setLo(e.target.value)} /></Field>
            <Field label="Highest rate (LKR)" htmlFor="hi"><Input id="hi" type="number" rule="money" min={lo || "0"} value={hi} onChange={(e) => setHi(e.target.value)} /></Field>
          </div>
          <Field label="Applications close (optional)" htmlFor="deadline" hint="Must be before the work starts."><Input id="deadline" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
          <Field label="Requirements (optional)" htmlFor="req"><Textarea id="req" rule="text" placeholder="e.g. Own full-frame camera, wedding experience" value={requirements} onChange={(e) => setRequirements(e.target.value)} /></Field>
          <p className="text-xs text-muted">Freelancers see the role, date and rate range. The client&apos;s name stays hidden until they are confirmed.</p>
          <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn onClick={(e) => guard.request(e.currentTarget, {
            title: "Post this role on the job board?",
            message: <p>{label} becomes visible to freelancers, who can apply straight away.</p>,
            confirmLabel: "Post role",
          }, save)} disabled={!ready || act.busy}>Post role</Btn></div>
        </div>
      )}
      {guard.modal}
    </Modal>
  );
}

export default function JobBoardPage() {
  const params = useSearchParams();
  const [posting, setPosting] = useState(params.get("post") === "1");
  const [status, setStatus] = useState("open");
  const { data, error, loading, reload } = useApi<Data>(`/manager/open-roles/?status=${status}`);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHead title="Job board" actions={<Btn onClick={() => setPosting(true)}>Post open role</Btn>} />
      <div className="w-48"><label htmlFor="status" className="sr-only">Role status</label><Select id="status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Open</option><option value="filled">Filled</option><option value="closed">Closed</option><option value="cancelled">Cancelled</option></Select></div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (data.results.length === 0 ? <Empty>No {status} roles.</Empty> : (
        <ul className={`grid gap-4 md:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
          {data.results.map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Link href={`/manager/job-board/${r.id}`} className="font-display text-xl text-burgundy hover:underline">{r.role_type}</Link>
                  <p className="text-sm text-muted">{r.project}</p>
                </div>
                <Badge tone={statusTone(r.status)}>{titleCase(r.status)}</Badge>
              </div>
              <p className="mt-2 text-sm">{r.rate_min || r.rate_max ? `${money(r.rate_min)} to ${money(r.rate_max)}` : "Rate not set"}</p>
              {r.deadline && <p className="mt-1 text-xs text-muted">Applications close {fmtDateTime(r.deadline)}</p>}
              <p className="mt-1 text-sm text-muted">{r.applications} application{r.applications === 1 ? "" : "s"} · {r.invitations} invitation{r.invitations === 1 ? "" : "s"}</p>
            </li>
          ))}
        </ul>
      ))}
      {posting && data && <PostRole options={data.postable_roles} projects={data.postable_projects ?? []} onClose={() => setPosting(false)} onDone={() => { setPosting(false); reload(); }} />}
    </div>
  );
}
