"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, Copy, Printer, XCircle } from "lucide-react";
import { FormError, secondaryButton } from "@/components/owner/catalogue/ui";
import { formatDateTime } from "@/components/owner/enquiries/format";
import { formatLkr } from "@/components/owner/format";
import QuotationBuilder from "@/components/owner/quotations/QuotationBuilder";
import QuotationDocument from "@/components/owner/quotations/QuotationDocument";
import QuotePill from "@/components/owner/quotations/QuotePill";
import Modal from "@/components/shared/Modal";
import { PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiDelete, apiGet, apiPost } from "@/lib/api";
import type { AddOn, Package } from "@/lib/types/catalogue";
import type { QuotationWithVersions } from "@/lib/types/quotation";
import { useApi } from "@/lib/useApi";

type Confirm = "accepted" | "rejected" | "delete" | null;

const backLink =
  "inline-flex items-center gap-1.5 text-sm font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy";

/** One quotation version: the builder while it is a draft, otherwise the document and its actions. */
export default function QuotationView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const path = `/quotations/${id}/`;
  const quote = useApi<QuotationWithVersions>(path);
  const packages = useApi<Package[]>("/packages/");
  const addons = useApi<AddOn[]>("/addons/");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [builderKey, setBuilderKey] = useState(0);

  for (const s of [quote, packages, addons]) {
    if (s.state.status === "loading") return <PageLoading label="Loading quotation" />;
    if (s.state.status === "error") return <PageError error={s.state.error} onRetry={s.retry} />;
  }
  if (quote.state.status !== "ready" || packages.state.status !== "ready" || addons.state.status !== "ready") return null;
  const q = quote.state.data;
  const enquiryClosed = q.enquiry.status === "declined" || q.enquiry.status === "accepted";
  const canRevise = !q.can_edit && q.status !== "accepted" && !enquiryClosed;

  /** Fetch again so the versions list and status are current. */
  async function reload() {
    const fresh = await apiGet<QuotationWithVersions>(path).catch(() => null);
    if (fresh) quote.setData(() => fresh);
    setBuilderKey((k) => k + 1);
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await task();
    } catch (err) {
      if (err instanceof ApiError && err.fields.draft_id) {
        router.push(`/owner/quotations/${err.fields.draft_id}`); // a draft already exists: open it
        return;
      }
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  const revise = () =>
    run(async () => {
      const draft = await apiPost<{ id: number }>(`${path}revise/`, {});
      router.push(`/owner/quotations/${draft.id}`);
    });

  const respond = (response: "accepted" | "rejected") =>
    run(async () => {
      await apiPost(`${path}respond/`, { response });
      await reload();
      setNotice(
        response === "accepted"
          ? "Marked as accepted. The enquiry is now won."
          : "Marked as rejected. The enquiry is back in review, so you can make a new version.",
      );
    });

  const approve = () =>
    run(async () => {
      await apiPost(`${path}approve/`, {});
      await reload();
      setNotice(`Approved and sent to ${q.enquiry.client_name}.`);
    });

  const remove = () =>
    run(async () => {
      await apiDelete(path);
      router.push("/owner/quotations");
    });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link href="/owner/quotations" className={`${backLink} print:hidden`}><ArrowLeft size={16} aria-hidden="true" /> Quotations</Link>

      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl text-burgundy">
              {q.can_edit ? "Edit quotation" : "Quotation"} v{q.version}
            </h1>
            <QuotePill status={q.status} label={q.status_label} expired={q.is_expired} />
          </div>
          <p className="text-muted">
            For {q.enquiry.client_name} ·{" "}
            <Link href="/owner/enquiries" className="underline-offset-2 hover:underline">enquiry #{q.enquiry.id}</Link>
            {q.created_by && ` · drafted by ${q.created_by}`}
            {q.sent_at && ` · sent ${formatDateTime(q.sent_at)}`}
            {q.responded_at && ` · answered ${formatDateTime(q.responded_at)}`}
          </p>
        </div>

        {q.versions.length > 1 && (
          <nav aria-label="Versions" className="flex flex-wrap gap-1">
            {q.versions.map((v) => (
              <Link
                key={v.id}
                href={`/owner/quotations/${v.id}`}
                aria-current={v.id === q.id ? "page" : undefined}
                title={`${v.status_label}, ${formatLkr(Number(v.total))}`}
                className={`rounded-md border px-3 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                  v.id === q.id ? "border-burgundy bg-burgundy text-white" : "border-line bg-white hover:bg-ivory"
                }`}
              >
                v{v.version}
              </Link>
            ))}
          </nav>
        )}
      </div>

      <div aria-live="polite" className="space-y-2 print:hidden">
        {notice && <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm">{notice}</p>}
        <FormError message={error ?? undefined} />
      </div>

      {q.can_edit ? (
        <>
          {q.status === "pending_approval" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line border-l-4 border-l-gold bg-white p-4">
              <p>
                <span className="font-semibold">{q.created_by ?? "A manager"} asked for your approval</span> because of a{" "}
                {q.discount_percent}% discount ({formatLkr(Number(q.discount))}
                {q.discount_reason && `: ${q.discount_reason}`}).
              </p>
              <Button disabled={busy} onClick={approve}>{busy ? "Sending…" : "Approve and send"}</Button>
            </div>
          )}
          <QuotationBuilder
            key={`${q.id}-${builderKey}`}
            enquiry={q.enquiry}
            initial={q}
            packages={packages.state.data}
            addons={addons.state.data}
            onSaved={async (_saved, sent, problem) => {
              await reload();
              if (problem) setError(problem);
              else setNotice(sent ? `Sent to ${q.enquiry.client_name}. They have been notified.` : "Draft saved.");
            }}
            onDelete={() => setConfirm("delete")}
          />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 print:hidden">
            {q.status === "sent" && (
              <>
                <Button className="inline-flex items-center gap-2" disabled={busy} onClick={() => setConfirm("accepted")}>
                  <CheckCircle2 size={18} aria-hidden="true" /> Client accepted
                </Button>
                <button type="button" className={secondaryButton} disabled={busy} onClick={() => setConfirm("rejected")}>
                  <XCircle size={16} aria-hidden="true" /> Client rejected
                </button>
              </>
            )}
            {canRevise && (
              <button type="button" className={secondaryButton} disabled={busy} onClick={revise}>
                <Copy size={16} aria-hidden="true" /> {busy ? "Copying…" : "Make a new version"}
              </button>
            )}
            <button type="button" className={secondaryButton} onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Print or save as PDF
            </button>
          </div>
          {q.is_expired && (
            <p className="rounded-md border border-line border-l-4 border-l-burgundy bg-white p-3 text-sm print:hidden">
              This quotation has passed its valid-until date. Make a new version with a fresh date if the client still wants it.
            </p>
          )}
          <div className="mx-auto max-w-4xl">
            <QuotationDocument q={q} />
          </div>
        </>
      )}

      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        size="narrow"
        title={confirm === "delete" ? "Delete this draft?" : confirm === "accepted" ? "Client accepted?" : "Client rejected?"}
      >
        {confirm && (
          <>
            <p>
              {confirm === "delete" && `Version ${q.version} will be removed. Earlier versions are kept.`}
              {confirm === "accepted" && `Record that ${q.enquiry.client_name} accepted ${formatLkr(Number(q.total))}. The enquiry is marked as won.`}
              {confirm === "rejected" && `Record that ${q.enquiry.client_name} turned this quotation down. The enquiry goes back to review so you can offer a new version.`}
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" className={secondaryButton} onClick={() => setConfirm(null)}>Cancel</button>
              <Button
                disabled={busy}
                onClick={() => (confirm === "delete" ? remove() : respond(confirm))}
              >
                {busy ? "Saving…" : confirm === "delete" ? "Delete draft" : confirm === "accepted" ? "Yes, accepted" : "Yes, rejected"}
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
