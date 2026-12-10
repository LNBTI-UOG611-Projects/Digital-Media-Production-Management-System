"use client";

import { useState, type FormEvent } from "react";
import { Button, Card, EmptyState, Field, Modal, Notice, PageHeader, StatusBadge, fmtDate, inputClass, label } from "@/components/portal/ui";
import { ErrorText, Loaded, useApi } from "@/components/portal/useApi";
import { ApiError } from "@/lib/api";
import { getDeliverables, submitVersion, type Deliverable } from "@/lib/employee";

const isLink = (v: string) => /^https?:\/\/\S+\.\S+/.test(v.trim());
const LOCKED = ["approved", "final", "delivered"];

export default function DeliverablesPage() {
  const state = useApi(getDeliverables);
  const [target, setTarget] = useState<Deliverable | null>(null);
  const [proof, setProof] = useState("");
  const [final, setFinal] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");

  function open(d: Deliverable) {
    setTarget(d);
    setProof("");
    setFinal("");
    setErrors({});
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!isLink(proof)) found.proof_link = "Enter a full link starting with https://";
    if (final && !isLink(final)) found.final_link = "Enter a full link starting with https://";
    setErrors(found);
    if (Object.keys(found).length) return;

    const d = target!;
    setSending(true);
    try {
      const version = await submitVersion(d.id, { proof_link: proof.trim(), ...(final.trim() && { final_link: final.trim() }) });
      state.setData((all) =>
        all && all.map((x) => (x.id === d.id ? { ...x, status: "in_review", latest_version: version, version_count: x.version_count + 1 } : x)),
      );
      setNotice(`Version ${version.version_no} of “${d.name}” submitted. Your manager has been told it is ready for review.`);
      setTarget(null);
    } catch (err) {
      setErrors(err instanceof ApiError ? { ...err.fields, form: err.message } : { form: "Could not submit. Please try again." });
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <PageHeader title="Deliverables" subtitle="Submit links to your work. Each submission becomes a new version for review." />
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}

      <Loaded state={state}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState>No deliverables on your projects yet.</EmptyState>
          ) : (
            <ul className="space-y-4">
              {items.map((d) => {
                const v = d.latest_version;
                return (
                  <li key={d.id}>
                    <Card>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-charcoal">
                            {d.name} <span className="text-sm font-normal text-muted">· {label(d.type)}</span>
                          </p>
                          <p className="text-sm text-muted">{d.project_title}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={d.status} />
                          {!LOCKED.includes(d.status) && (
                            <Button onClick={() => open(d)}>{v ? "Submit new version" : "Submit first version"}</Button>
                          )}
                        </div>
                      </div>

                      {v ? (
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                          <span>
                            <span className="font-medium">Latest: v{v.version_no}</span>
                            <span className="text-muted">
                              {" "}
                              · {fmtDate(v.created_at)} by {v.submitted_by_name} · {d.version_count} version{d.version_count === 1 ? "" : "s"} in total
                            </span>
                            {v.link_status !== "ok" && <span className="ml-2 text-xs font-semibold text-red-700">Link problem: {label(v.link_status)}</span>}
                          </span>
                          <span className="flex gap-4">
                            <a href={v.proof_link} target="_blank" rel="noreferrer" className="text-burgundy hover:underline">Proof ↗</a>
                            {v.final_link && (
                              <a href={v.final_link} target="_blank" rel="noreferrer" className="text-burgundy hover:underline">Final ↗</a>
                            )}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-4 text-sm text-muted">No versions yet.</p>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>

      <Modal open={!!target} onClose={() => !sending && setTarget(null)} title={`Submit: ${target?.name ?? ""}`}>
        <form onSubmit={submit} noValidate className="space-y-4">
          {errors.form && !errors.proof_link && !errors.final_link && <ErrorText>{errors.form}</ErrorText>}
          <Field label="Proof link" htmlFor="proof" error={errors.proof_link} hint="A watermarked or low-res preview the client can view (Frame.io, Drive, Vimeo…).">
            <input id="proof" type="url" value={proof} onChange={(e) => setProof(e.target.value)} placeholder="https://" className={inputClass} />
          </Field>
          <Field label="Final file link (optional)" htmlFor="final" error={errors.final_link} hint="Only shared with the client after approval and payment.">
            <input id="final" type="url" value={final} onChange={(e) => setFinal(e.target.value)} placeholder="https://" className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={sending} onClick={() => setTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={sending}>{sending ? "Submitting…" : "Submit version"}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
