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
type Data = { results: Role[]; postable_roles: { id: number; label: string }[] };

function PostRole({ options, onClose, onDone }: { options: Data["postable_roles"]; onClose: () => void; onDone: () => void }) {
  const [role, setRole] = useState("");
  const [lo, setLo] = useState("");
  const [hi, setHi] = useState("");
  const [deadline, setDeadline] = useState("");
  const [requirements, setRequirements] = useState("");
  const act = useAction();
  const guard = useConfirmedSubmit();
  async function save() {
    const out = await act.run(() => apiPost("/manager/open-roles/", { project_role: role, rate_min: lo, rate_max: hi, deadline, requirements }));
    if (out) onDone();
  }
  return (
    <Modal title="Post an open role" onClose={onClose}>
      {options.length === 0 ? <Empty>No role can be posted. Roles must be photo or video roles on a large project, and still unfilled.</Empty> : (
        <div className="space-y-4">
          <FormError message={act.error} />
          <Field label="Role" htmlFor="role"><Select id="role" value={role} onChange={(e) => setRole(e.target.value)}><option value="">Choose a role…</option>{options.map((o) => (<option key={o.id} value={o.id}>{o.label}</option>))}</Select></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Lowest rate (LKR)" htmlFor="lo"><Input id="lo" type="number" rule="money" min="0" value={lo} onChange={(e) => setLo(e.target.value)} /></Field>
            <Field label="Highest rate (LKR)" htmlFor="hi"><Input id="hi" type="number" rule="money" min={lo || "0"} value={hi} onChange={(e) => setHi(e.target.value)} /></Field>
          </div>
          <Field label="Applications close (optional)" htmlFor="deadline" hint="Must be before the work starts."><Input id="deadline" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
          <Field label="Requirements (optional)" htmlFor="req"><Textarea id="req" rule="text" placeholder="e.g. Own full-frame camera, wedding experience" value={requirements} onChange={(e) => setRequirements(e.target.value)} /></Field>
          <p className="text-xs text-muted">Freelancers see the role, date and rate range. The client&apos;s name stays hidden until they are confirmed.</p>
          <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn onClick={(e) => guard.request(e.currentTarget, {
            title: "Post this role on the job board?",
            message: <p>{options.find((o) => String(o.id) === role)?.label} becomes visible to freelancers, who can apply straight away.</p>,
            confirmLabel: "Post role",
          }, save)} disabled={!role || act.busy}>Post role</Btn></div>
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
      <PageHead title="Job board" subtitle="Large-project roles that freelancers can request" actions={<Btn onClick={() => setPosting(true)}>Post open role</Btn>} />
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
      {posting && data && <PostRole options={data.postable_roles} onClose={() => setPosting(false)} onDone={() => { setPosting(false); reload(); }} />}
    </div>
  );
}
