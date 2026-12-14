"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { FormModal } from "@/components/ui/FormModal";
import { Field, FormError, Input } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { apiPatch, apiPost } from "@/lib/apiClient";
import { fmtDateTime, fmtRange, money, titleCase, toInputDateTime } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";

type Applicant = {
  id: number; freelancer_id: number; name: string; tier: string; proposed_rate: string | null; match_score: string | null; status: string;
  rating: number | null; skills: { name: string; level: number; verified: boolean }[]; available: boolean; cited: { link: string; role_on_item: string; verification: string }[];
};
type Data = {
  id: number; project_id: number; project: string; role_type: string; rate_min: string | null; rate_max: string | null; status: string;
  deadline: string | null; requirements: string;
  window: { from_time: string; to_time: string }; applicants: Applicant[];
  invitations: { id: number; name: string; status: string; expires_at: string }[]; can_invite: { id: number; name: string; tier: string }[];
};

export default function OpenRoleDetail({ id }: { id: string }) {
  const { data, error, loading, reload } = useApi<Data>(`/manager/open-roles/${id}/`);
  const act = useAction();
  const [rejecting, setRejecting] = useState<Applicant | null>(null);
  const [reason, setReason] = useState("");
  const [inviting, setInviting] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: "cancel-role" } | { kind: "withdraw"; a: Applicant } | { kind: "uninvite"; inv: Data["invitations"][number] } | null>(null);
  const confirmAct = useAction();
  const guard = useConfirmedSubmit();

  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Loading />;
  const open = data.status === "open";

  async function decide(a: Applicant, action: string, extra: object = {}) {
    const out = await act.run(() => apiPost(`/manager/applications/${a.id}/decision/`, { action, ...extra }));
    if (out) { setRejecting(null); setReason(""); reload(); }
  }
  async function sendInvites() {
    const out = await act.run(() => apiPost(`/manager/open-roles/${id}/invite/`, { freelancers: picked }));
    if (out) { setInviting(false); setPicked([]); reload(); }
  }
  async function doConfirm(reason: string) {
    if (!confirm) return;
    const call = confirm.kind === "cancel-role" ? () => apiPost(`/manager/open-roles/${id}/cancel/`, { reason })
      : confirm.kind === "withdraw" ? () => apiPost(`/manager/applications/${confirm.a.id}/withdraw-offer/`, { reason })
        : () => apiPost(`/manager/invitations/${confirm.inv.id}/cancel/`);
    if (await confirmAct.run(call)) { setConfirm(null); reload(); }
  }
  async function setStatus(status: string) {
    const out = await act.run(() => apiPatch(`/manager/open-roles/${id}/`, { status }));
    if (out) reload();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <p className="text-sm"><Link href="/manager/job-board" className="text-burgundy hover:underline">← Job board</Link></p>
      <PageHead
        title={data.role_type}
        subtitle={`${data.project} · ${fmtRange(data.window.from_time, data.window.to_time)} · ${money(data.rate_min)} to ${money(data.rate_max)}`}
        actions={<>
          <Badge tone={statusTone(data.status)}>{titleCase(data.status)}</Badge>
          {open && <Btn variant="outline" onClick={() => setInviting(true)}>Invite freelancers</Btn>}
          {(data.status === "open" || data.status === "closed") && <Btn variant="outline" onClick={() => setEditing(true)}>Edit details</Btn>}
          {data.status === "open" && <Btn variant="danger" onClick={() => setStatus("closed")} disabled={act.busy} title="Waiting applicants and invitees are told">Close role</Btn>}
          {data.status === "closed" && <Btn onClick={() => setStatus("open")} disabled={act.busy}>Reopen</Btn>}
          {(data.status === "open" || data.status === "closed") && <Btn variant="ghost" onClick={() => { confirmAct.clear(); setConfirm({ kind: "cancel-role" }); }}>Cancel role</Btn>}
        </>}
      />
      {(data.deadline || data.requirements) && (
        <Card>
          {data.deadline && <p className="text-sm"><span className="font-semibold">Applications close:</span> {fmtDateTime(data.deadline)}</p>}
          {data.requirements && <p className="mt-1 whitespace-pre-line text-sm"><span className="font-semibold">Requirements:</span> {data.requirements}</p>}
        </Card>
      )}
      <FormError message={act.error} />

      <Card title="Applicants, best match first">
        {loading && <p className="text-xs text-muted" role="status">Updating…</p>}
        {data.applicants.length === 0 ? <Empty>Nobody has applied yet. You can invite freelancers instead.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-muted">
                <tr><th scope="col" className="py-2 pr-3">Freelancer</th><th scope="col" className="py-2 pr-3">Match</th><th scope="col" className="py-2 pr-3">Rate asked</th><th scope="col" className="py-2 pr-3">Rating</th><th scope="col" className="py-2 pr-3">Dates</th><th scope="col" className="py-2 pr-3">Work shown</th><th scope="col" className="py-2">Action</th></tr>
              </thead>
              <tbody>
                {data.applicants.map((a) => {
                  const over = a.proposed_rate && data.rate_max && Number(a.proposed_rate) > Number(data.rate_max);
                  const done = a.status === "accepted" || a.status === "rejected";
                  return (
                    <tr key={a.id} className="border-t border-line align-top">
                      <td className="py-3 pr-3"><p className="font-semibold text-charcoal">{a.name}</p><p className="text-xs text-muted">{titleCase(a.tier)}</p><div className="mt-1"><Badge tone={statusTone(a.status)}>{titleCase(a.status)}</Badge></div></td>
                      <td className="py-3 pr-3 font-bold text-burgundy">{a.match_score ? `${Math.round(Number(a.match_score))}%` : "–"}</td>
                      <td className="py-3 pr-3">{money(a.proposed_rate)}{over && <span className="block text-xs text-burgundy">Above the range</span>}</td>
                      <td className="py-3 pr-3">{a.rating ?? "–"}</td>
                      <td className="py-3 pr-3">{a.available ? <Badge tone="good">Free</Badge> : <Badge tone="bad">Booked</Badge>}</td>
                      <td className="py-3 pr-3">
                        {a.cited.length === 0 ? <span className="text-muted">None cited</span> : (
                          <ul className="space-y-1">{a.cited.map((c, i) => (<li key={i}><a href={c.link} target="_blank" rel="noopener noreferrer" className="text-burgundy hover:underline">{c.role_on_item || "Sample"}</a> <Badge tone={statusTone(c.verification)}>{titleCase(c.verification)}</Badge></li>))}</ul>
                        )}
                      </td>
                      <td className="py-3">
                        {open && !done && (
                          <div className="flex flex-wrap gap-1">
                            {a.status === "submitted" && <Btn small variant="outline" onClick={() => decide(a, "shortlist")} disabled={act.busy}>Shortlist</Btn>}
                            {a.status !== "offered" && <Btn small variant="outline" onClick={() => decide(a, "offer")} disabled={act.busy}>Offer</Btn>}
                            {a.status === "offered" && <Btn small variant="ghost" onClick={() => { confirmAct.clear(); setConfirm({ kind: "withdraw", a }); }}>Withdraw offer</Btn>}
                            <Btn small onClick={() => decide(a, "confirm")} disabled={act.busy} title="Use when the freelancer has said yes">Confirm</Btn>
                            <Btn small variant="danger" onClick={() => { setRejecting(a); act.clear(); }}>Reject</Btn>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Invitations">
        {data.invitations.length === 0 ? <Empty>No invitations sent.</Empty> : (
          <ul className="divide-y divide-line text-sm">{data.invitations.map((i) => (<li key={i.id} className="flex items-center justify-between gap-3 py-2"><span>{i.name}</span><span className="text-xs text-muted">Expires {fmtDateTime(i.expires_at)}</span><span className="flex items-center gap-2"><Badge tone={statusTone(i.status)}>{titleCase(i.status)}</Badge>{i.status === "pending" && <Btn small variant="ghost" onClick={() => { confirmAct.clear(); setConfirm({ kind: "uninvite", inv: i }); }}>Cancel</Btn>}</span></li>))}</ul>
        )}
      </Card>

      {editing && (
        <FormModal title="Edit posting" initial={{ rate_min: data.rate_min ?? "", rate_max: data.rate_max ?? "", deadline: data.deadline ? toInputDateTime(data.deadline) : "", requirements: data.requirements }}
          fields={[
            { name: "rate_min", label: "Lowest rate (LKR)", type: "number", min: 0, half: true },
            { name: "rate_max", label: "Highest rate (LKR)", type: "number", min: 0, half: true },
            { name: "deadline", label: "Applications close", type: "datetime-local", hint: "Must be in the future and before the work starts. Leave empty for no deadline." },
            { name: "requirements", label: "Requirements", type: "textarea" },
          ]}
          onSubmit={(v) => apiPatch(`/manager/open-roles/${id}/`, v)} onDone={() => { setEditing(false); reload(); }} onClose={() => setEditing(false)} />
      )}
      {confirm?.kind === "cancel-role" && (
        <ConfirmModal title="Cancel this role?" confirmLabel="Cancel role" busy={confirmAct.busy} error={confirmAct.error} reason={{ label: "Reason (sent to applicants and invitees)" }} onConfirm={doConfirm} onClose={() => setConfirm(null)}>
          Everyone still waiting is turned down and told. A cancelled role cannot be reopened.
        </ConfirmModal>
      )}
      {confirm?.kind === "withdraw" && (
        <ConfirmModal title={`Withdraw the offer to ${confirm.a.name}?`} confirmLabel="Withdraw offer" busy={confirmAct.busy} error={confirmAct.error} reason={{ label: "Reason (sent to the freelancer)" }} onConfirm={doConfirm} onClose={() => setConfirm(null)}>
          Their application goes back to the shortlist, so you can offer again later.
        </ConfirmModal>
      )}
      {confirm?.kind === "uninvite" && (
        <ConfirmModal title={`Cancel the invitation to ${confirm.inv.name}?`} confirmLabel="Cancel invitation" busy={confirmAct.busy} error={confirmAct.error} onConfirm={doConfirm} onClose={() => setConfirm(null)}>
          They are told the invitation was withdrawn.
        </ConfirmModal>
      )}
      {rejecting && (
        <Modal title={`Reject ${rejecting.name}`} onClose={() => setRejecting(null)}>
          <div className="space-y-4">
            <FormError message={act.error} />
            <Field label="Reason (sent to the freelancer)" htmlFor="why"><Input id="why" rule="text" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={() => setRejecting(null)}>Cancel</Btn><Btn onClick={() => decide(rejecting, "reject", { reason })} disabled={act.busy || reason.trim().length < 3}>Reject</Btn></div>
          </div>
        </Modal>
      )}
      {inviting && (
        <Modal title="Invite freelancers" onClose={() => setInviting(false)}>
          {data.can_invite.length === 0 ? <Empty>Nobody else is eligible. Freelancers must be on probation, approved or preferred.</Empty> : (
            <div className="space-y-4">
              <FormError message={act.error} />
              <ul className="max-h-72 space-y-2 overflow-y-auto">
                {data.can_invite.map((f) => (
                  <li key={f.id}><label className="flex items-center gap-3 rounded-lg border border-line px-3 py-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-burgundy" checked={picked.includes(f.id)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, f.id] : p.filter((x) => x !== f.id))} /><span className="font-semibold">{f.name}</span><span className="text-muted">{titleCase(f.tier)}</span></label></li>
                ))}
              </ul>
              <p className="text-xs text-muted">Each invitation lasts 24 hours. The first person to accept gets the role.</p>
              <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={() => setInviting(false)}>Cancel</Btn><Btn onClick={(e) => guard.request(e.currentTarget, {
                title: `Send ${picked.length} invitation${picked.length === 1 ? "" : "s"}?`,
                message: <p>{data.can_invite.filter((f) => picked.includes(f.id)).map((f) => f.name).join(", ")} {picked.length === 1 ? "is" : "are"} invited and told straight away. The first to accept gets the role.</p>,
                confirmLabel: "Send",
              }, sendInvites)} disabled={act.busy || picked.length === 0}>Send {picked.length || ""} invitation{picked.length === 1 ? "" : "s"}</Btn></div>
            </div>
          )}
        </Modal>
      )}
      {guard.modal}
    </div>
  );
}
