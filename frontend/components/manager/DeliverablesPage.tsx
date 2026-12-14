"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Field, FormError, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { apiPost } from "@/lib/apiClient";
import { fmtDateTime, titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";
import DeliverableSlots from "./DeliverableSlots";

type Version = {
  id: number; project: string; project_id: number; deliverable: string; type: string; status: string; version_no: number;
  submitted_by: string; submitted_at: string; proof_link: string; final_link: string | null; link_status: string; visibility: string;
  notes: { author: string; text: string }[];
};
type Data = { results: Version[]; pending: number };

export default function DeliverablesPage() {
  const [queue, setQueue] = useState<"pending" | "all" | "slots">("pending");
  const { data, error, loading, reload } = useApi<Data>(queue === "slots" ? null : `/manager/deliverables/?queue=${queue}`);
  const [returning, setReturning] = useState<Version | null>(null);
  const [comments, setComments] = useState("");
  const act = useAction();

  async function decide(v: Version, decision: "approve" | "return") {
    const out = await act.run(() => apiPost(`/manager/deliverables/${v.id}/qc/`, { decision, comments }));
    if (out) { setReturning(null); setComments(""); reload(); }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
     {/* <PageHead title="Deliverables" subtitle="Check every submission before the client sees it" /> */}
      <Tabs label="Deliverable queue" value={queue} onChange={setQueue} tabs={[{ value: "pending", label: "Waiting for your check", count: data?.pending }, { value: "all", label: "All versions" }, { value: "slots", label: "Deliverables by project" }]} />
      {queue === "slots" && <DeliverableSlots />}
      <FormError message={act.error} />
      {queue !== "slots" && error && <ErrorBox message={error} onRetry={reload} />}
      {queue !== "slots" && !data && loading && <Loading />}
      {queue !== "slots" && data && (data.results.length === 0 ? <Empty>Nothing is waiting for a check.</Empty> : (
        <ul className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
          {data.results.map((v) => (
            <li key={v.id} className="rounded-xl border border-line bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-display text-xl text-charcoal">{v.deliverable} <span className="text-base text-muted">v{v.version_no}</span></p>
                  <p className="text-sm text-muted"><Link href={`/manager/projects/${v.project_id}`} className="text-burgundy hover:underline">{v.project}</Link> · {titleCase(v.type)} · from {v.submitted_by}</p>
                </div>
                <div className="flex gap-2"><Badge tone={statusTone(v.visibility === "internal" ? "pending" : v.visibility === "returned" ? "rejected" : "approved")}>{v.visibility === "internal" ? "Needs checking" : v.visibility === "returned" ? "Returned" : "With client"}</Badge></div>
              </div>
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className="text-xs uppercase tracking-wider text-muted">Proof link</dt><dd><a href={v.proof_link} target="_blank" rel="noopener noreferrer" className="break-all text-burgundy hover:underline">{v.proof_link}</a> <Badge tone={statusTone(v.link_status)}>{v.link_status === "ok" ? "Link works" : titleCase(v.link_status)}</Badge></dd></div>
                <div><dt className="text-xs uppercase tracking-wider text-muted">Final link (hidden from the client until paid)</dt><dd>{v.final_link ? <a href={v.final_link} target="_blank" rel="noopener noreferrer" className="break-all text-burgundy hover:underline">{v.final_link}</a> : <span className="text-muted">Not added yet</span>}</dd></div>
              </dl>
              <p className="mt-2 text-xs text-muted">Submitted {fmtDateTime(v.submitted_at)}</p>
              {v.notes.length > 0 && <ul className="mt-2 space-y-1 text-sm">{v.notes.map((n, i) => (<li key={i} className="rounded-lg bg-ivory px-3 py-1.5"><span className="font-semibold">{n.author}:</span> {n.text}</li>))}</ul>}
              {v.visibility === "internal" && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Btn onClick={() => decide(v, "approve")} disabled={act.busy || v.link_status !== "ok"}>Approve for the client</Btn>
                  <Btn variant="danger" onClick={() => { setReturning(v); act.clear(); }}>Return for fixes</Btn>
                  {v.link_status !== "ok" && <p className="self-center text-xs text-burgundy">The proof link does not work. Return it and ask for a new one.</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      ))}
      {returning && (
        <Modal title={`Return ${returning.deliverable} v${returning.version_no}`} onClose={() => setReturning(null)}>
          <div className="space-y-4">
            <FormError message={act.error} />
            <Field label="What needs fixing? (sent to the crew member)" htmlFor="fix"><Textarea id="fix" rule="text" value={comments} onChange={(e) => setComments(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={() => setReturning(null)}>Cancel</Btn><Btn onClick={() => decide(returning, "return")} disabled={act.busy || comments.trim().length < 3}>Return</Btn></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
