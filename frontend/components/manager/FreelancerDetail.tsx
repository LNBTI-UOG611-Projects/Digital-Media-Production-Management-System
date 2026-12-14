"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { FormModal } from "@/components/ui/FormModal";
import { Field, FormError, Input, Select } from "@/components/ui/Form";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { apiDelete, apiPatch, apiPost } from "@/lib/apiClient";
import { fmtDate, money, titleCase } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/useApiClient";
import { ActiveToggle, type Licence, LicencesSection, ProfileModal } from "./PeopleModals";

type Item = { id: number; link: string; role_on_item: string; tags: string; verification: string; cited: boolean; average: number | null; reviews: { score: string; reviewer: string }[] };
type Data = {
  id: number; name: string; email: string; phone: string; tier: string; status: string; day_rate: string | null; location: string;
  skills: { name: string; level: number; verified: boolean }[]; rating: number | null; portfolio: Item[]; tiers: string[];
  notes: string; user_id: number; certifications: Licence[]; warnings: string[];
  assignments: { project: string; role: string; status: string; from_time: string }[];
};

function ReviewForm({ item, onSaved }: { item: Item; onSaved: () => void }) {
  const [score, setScore] = useState("4");
  const [verification, setVerification] = useState("verified");
  const act = useAction();
  async function save() {
    const out = await act.run(() => apiPost(`/manager/portfolio-items/${item.id}/review/`, { score, verification }));
    if (out) onSaved();
  }
  return (
    <div className="mt-3 border-t border-line pt-3">
      <FormError message={act.error} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-28"><Field label="Score (0 to 5)" htmlFor={`score-${item.id}`}><Input id={`score-${item.id}`} rule="quantity" type="number" min="0" max="5" step="0.5" value={score} onChange={(e) => setScore(e.target.value)} /></Field></div>
        <div className="w-40"><Field label="Decision" htmlFor={`ver-${item.id}`}>
          <Select id={`ver-${item.id}`} value={verification} onChange={(e) => setVerification(e.target.value)}><option value="verified">Verified</option><option value="unverified">Unverified</option><option value="doubtful">Doubtful</option></Select>
        </Field></div>
        <Btn small onClick={save} disabled={act.busy}>Save review</Btn>
      </div>
    </div>
  );
}

export default function FreelancerDetail({ id }: { id: string }) {
  const { data, error, loading, reload } = useApi<Data>(`/manager/freelancers/${id}/`);
  const session = useSession();
  const [tier, setTier] = useState("");
  const [reason, setReason] = useState("");
  const act = useAction();
  const [editing, setEditing] = useState(false);
  const [itemForm, setItemForm] = useState<{ item?: Item } | null>(null);
  const [removing, setRemoving] = useState<Item | null>(null);
  const removeAct = useAction();

  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Loading />;
  const chosen = tier || data.tier;
  const needsReason = chosen === "suspended" || chosen === "blacklisted";
  const locked = data.tier === "blacklisted" && session?.role !== "owner";

  async function removeItem() {
    if (removing && (await removeAct.run(() => apiDelete(`/manager/portfolio-items/${removing.id}/`)))) { setRemoving(null); reload(); }
  }

  async function saveTier() {
    const out = await act.run(() => apiPost(`/manager/freelancers/${id}/tier/`, { tier: chosen, reason }));
    if (out) { setTier(""); setReason(""); reload(); }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <p className="text-sm"><Link href="/manager/freelancers" className="text-burgundy hover:underline">← All freelancers</Link></p>
      <PageHead title={data.name} subtitle={`${data.email}${data.phone ? ` · ${data.phone}` : ""} · ${data.location || "No location"} · ${money(data.day_rate)} a day${data.rating !== null ? ` · Rating ${data.rating}/5` : ""}`} actions={<>
        <Badge tone={statusTone(data.tier)}>{titleCase(data.tier)}</Badge>
        {data.status === "inactive" && <Badge tone="bad">Inactive</Badge>}
        <Btn variant="outline" onClick={() => setEditing(true)}>Edit rate, skills and notes</Btn>
        <ActiveToggle kind="freelancers" id={data.id} name={data.name} status={data.status} onDone={reload} />
      </>} />
      {data.notes && <p className="whitespace-pre-line rounded-lg bg-ivory px-4 py-3 text-sm"><span className="font-semibold">Notes: </span>{data.notes}</p>}

      <Card title="Skills">
        {data.skills.length === 0 ? <Empty>No skills listed.</Empty> : <ul className="flex flex-wrap gap-2">{data.skills.map((s) => (<li key={s.name}><Badge tone={s.verified ? "good" : "neutral"}>{s.name} · level {s.level}{s.verified ? " ✓ verified" : " (not verified)"}</Badge></li>))}</ul>}
      </Card>

      <Card><LicencesSection userId={data.user_id} licences={data.certifications} warnings={data.warnings} onChange={reload} /></Card>

      <Card title="Portfolio review" action={<Btn small variant="outline" onClick={() => setItemForm({})}>Add portfolio item</Btn>}>
        {loading && <p className="text-xs text-muted" role="status">Updating…</p>}
        {data.portfolio.length === 0 && <Empty>This freelancer has not added any work yet.</Empty>}
        <ul className="space-y-3">
          {data.portfolio.map((i) => (
            <li key={i.id} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <a href={i.link} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-burgundy hover:underline">{i.link}</a>
                  <p className="text-sm text-muted">{i.role_on_item || "Role not stated"}{i.tags ? ` · ${i.tags}` : ""}</p>
                  {i.reviews.length > 0 && <p className="text-xs text-muted">Average {i.average}/5 from {i.reviews.length} review{i.reviews.length > 1 ? "s" : ""} ({i.reviews.map((r) => `${r.reviewer}: ${r.score}`).join(", ")})</p>}
                </div>
                <div className="flex items-center gap-1">
                  <Badge tone={statusTone(i.verification)}>{titleCase(i.verification)}</Badge>
                  <Btn small variant="ghost" onClick={() => setItemForm({ item: i })}>Edit</Btn>
                  <Btn small variant="ghost" onClick={() => { removeAct.clear(); setRemoving(i); }} disabled={i.cited} title={i.cited ? "Cited in a job application, so it is kept" : undefined}>Remove</Btn>
                </div>
              </div>
              <ReviewForm item={i} onSaved={reload} />
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Change status">
        <FormError message={act.error} />
        {locked ? <p className="text-sm text-burgundy">This freelancer is blacklisted. Only the owner can reinstate them.</p> : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-48"><Field label="Tier" htmlFor="tier"><Select id="tier" value={chosen} onChange={(e) => setTier(e.target.value)}>{data.tiers.map((t) => (<option key={t} value={t}>{titleCase(t)}</option>))}</Select></Field></div>
            {needsReason && <div className="min-w-[16rem] flex-1"><Field label="Reason (saved in the activity log)" htmlFor="reason"><Input id="reason" rule="text" value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>}
            <Btn onClick={saveTier} disabled={act.busy || chosen === data.tier || (needsReason && reason.trim().length < 3)}>Save</Btn>
          </div>
        )}
      </Card>

      {editing && <ProfileModal kind="freelancers" id={data.id} name={data.name} initial={data} onClose={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />}
      {itemForm && (
        <FormModal title={itemForm.item ? "Edit portfolio item" : "Add portfolio item"} submitLabel={itemForm.item ? "Save" : "Add"}
          confirm={itemForm.item ? undefined : { title: `Add this item to ${data.name}'s portfolio?`, message: <p>It is added as unverified until it is reviewed.</p>, confirmLabel: "Add item" }}
          initial={itemForm.item ? { link: itemForm.item.link, role_on_item: itemForm.item.role_on_item, tags: itemForm.item.tags } : {}}
          fields={[
            { name: "link", label: "Link", required: true, placeholder: "https://", hint: itemForm.item ? "A new link goes back to unverified." : undefined },
            { name: "role_on_item", label: "Their role on it", placeholder: "e.g. Director of photography" },
            { name: "tags", label: "Tags", placeholder: "wedding, drone, corporate" },
          ]}
          onSubmit={(v) => (itemForm.item ? apiPatch(`/manager/portfolio-items/${itemForm.item.id}/`, v) : apiPost("/manager/portfolio-items/", { ...v, freelancer: data.id }))}
          onDone={() => { setItemForm(null); reload(); }} onClose={() => setItemForm(null)} />
      )}
      {removing && (
        <ConfirmModal title="Remove this portfolio item?" confirmLabel="Remove" busy={removeAct.busy} error={removeAct.error} onConfirm={removeItem} onClose={() => setRemoving(null)}>
          <span className="break-all">{removing.link}</span> and its reviews will be deleted.
        </ConfirmModal>
      )}

      <Card title="Work history">
        {data.assignments.length === 0 ? <Empty>No jobs with Lova yet.</Empty> : <ul className="divide-y divide-line text-sm">{data.assignments.map((a, i) => (<li key={i} className="py-2">{a.project} · {a.role} · <span className="text-muted">{fmtDate(a.from_time)}</span> <Badge tone={statusTone(a.status)}>{titleCase(a.status)}</Badge></li>))}</ul>}
      </Card>
    </div>
  );
}
