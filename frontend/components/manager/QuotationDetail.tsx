"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, Pencil, Printer, Send, XCircle } from "lucide-react";
import QuoteForm from "@/components/manager/QuoteForm";
import { secondaryButton } from "@/components/owner/catalogue/ui";
import { formatDateTime } from "@/components/owner/enquiries/format";
import QuotationDocument from "@/components/owner/quotations/QuotationDocument";
import QuotePill from "@/components/owner/quotations/QuotePill";
import { Button } from "@/components/ui/Button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Field, Input } from "@/components/ui/Form";
import { ErrorBox, Loading } from "@/components/ui/State";
import { apiPost } from "@/lib/apiClient";
import { fmtDateYear, moneyExact, titleCase } from "@/lib/format";
import type { QuotationDetailData } from "@/lib/managerTypes";
import type { Quotation } from "@/lib/types/quotation";
import { useAction, useApi } from "@/lib/useApiClient";

type Dialog = "edit" | "send" | "accepted" | "rejected";

const backLink =
  "inline-flex items-center gap-1.5 text-sm font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy";

/** The manager API's quotation in the shape the shared QuotationDocument reads. Manager quotations carry no discount. */
function asDocument(q: QuotationDetailData): Quotation {
  return {
    id: q.id,
    enquiry: { id: q.enquiry_id, client_name: q.client, service_type: q.service, event_date: q.event_date, budget: null, contact_email: q.contacts[0] ?? null },
    version: q.version,
    status: q.status,
    status_label: titleCase(q.status),
    is_expired: q.expired && q.status === "sent",
    can_edit: q.status === "draft",
    items: q.items.map((i) => ({
      id: i.id,
      kind: i.package ? "package" : i.addon ? "addon" : "custom",
      package: i.package ?? null,
      addon: i.addon ?? null,
      name: i.description,
      description: "",
      quantity: Number(i.quantity),
      unit_price: i.unit_price ?? i.amount,
      amount: i.amount,
      revision_limit: null,
    })),
    subtotal: q.total,
    discount: "0",
    discount_percent: 0,
    discount_reason: "",
    total: q.total,
    expiry: q.expiry,
    notes: q.notes,
    created_by: null,
    sent_at: q.sent_at,
    responded_at: q.responded_at,
    created_at: q.created_at,
    updated_at: q.created_at,
  };
}

/** One quotation, laid out like the owner's view: the client-facing document, its actions, and print / save as PDF. */
export default function QuotationDetail({ id }: { id: string }) {
  const { data, error, reload } = useApi<QuotationDetailData>(`/manager/quotations/${id}/`);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const act = useAction();

  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Loading />;
  const q = data;
  const doc = asDocument(q);
  const open = (d: Dialog) => { act.clear(); setReason(""); setNotice(""); setDialog(d); };
  const close = () => setDialog(null);
  const confirmRun = async (path: string, body: object, message: string) => {
    if (await act.run(() => apiPost(path, body))) { setDialog(null); setNotice(message); reload(); }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link href="/manager/quotations" className={`${backLink} print:hidden`}><ArrowLeft size={16} aria-hidden="true" /> Quotations</Link>

      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl text-burgundy">{q.status === "draft" ? "Draft quotation" : "Quotation"} v{q.version}</h1>
            <QuotePill status={doc.status} label={doc.status_label} expired={doc.is_expired} />
          </div>
          <p className="text-muted">
            For <Link href={`/manager/clients/${q.client_id}`} className="underline-offset-2 hover:underline">{q.client}</Link>
            {" · "}{q.service}
            {q.sent_at && ` · sent ${formatDateTime(q.sent_at)}`}
            {q.responded_at && ` · answered ${formatDateTime(q.responded_at)}`}
          </p>
        </div>
      </div>

      <div aria-live="polite" className="space-y-2 print:hidden">
        {notice && <p role="status" className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm">{notice}</p>}
      </div>

      <div className="flex flex-wrap gap-2 print:hidden">
        {q.status === "draft" && (
          <>
            <Button className="inline-flex items-center gap-2" onClick={() => open("send")}>
              <Send size={18} aria-hidden="true" /> Send to client
            </Button>
            <button type="button" className={secondaryButton} onClick={() => open("edit")}>
              <Pencil size={16} aria-hidden="true" /> Edit draft
            </button>
          </>
        )}
        {q.status === "sent" && (
          <>
            <Button className="inline-flex items-center gap-2" onClick={() => open("accepted")} disabled={q.expired}
              title={q.expired ? "This quotation has expired" : undefined}>
              <CheckCircle2 size={18} aria-hidden="true" /> Client accepted
            </Button>
            <button type="button" className={secondaryButton} onClick={() => open("rejected")}>
              <XCircle size={16} aria-hidden="true" /> Client rejected
            </button>
          </>
        )}
        <button type="button" className={secondaryButton} onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Print or save as PDF
        </button>
      </div>

      {q.status === "draft" && (
        <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm print:hidden">
          This is a draft. The client has not seen it, and the enquiry is only marked as quoted once you send it.
        </p>
      )}
      {q.status === "sent" && q.expired && (
        <p className="rounded-md border border-line border-l-4 border-l-burgundy bg-white p-3 text-sm print:hidden">
          This quotation expired on {fmtDateYear(q.expiry)}. It can only be rejected; make a new quotation with a fresh date instead.
        </p>
      )}
      {q.status === "accepted" && (
        <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm print:hidden">
          {q.project_id
            ? <>This quotation has a project: <Link href={`/manager/projects/${q.project_id}`} className="font-semibold text-burgundy hover:underline">open it</Link>.</>
            : <>Accepted. Create its project from <Link href="/manager/projects" className="font-semibold text-burgundy hover:underline">Projects → New project</Link>.</>}
        </p>
      )}

      <div className="mx-auto max-w-4xl">
        <QuotationDocument q={doc} />
      </div>

      {dialog === "edit" && <QuoteForm quote={q} onClose={close} onDone={(_, sent) => { setDialog(null); setNotice(sent ? "Quotation sent." : "Draft saved."); reload(); }} />}
      {dialog === "send" && (
        <ConfirmModal title="Send this quotation?" confirmLabel="Send" busy={act.busy} error={act.error} onClose={close}
          onConfirm={() => confirmRun(`/manager/quotations/${q.id}/send/`, {}, `Sent to ${q.client}. The enquiry is now marked as quoted.`)}>
          <p>{q.client} gets a notification with the total ({moneyExact(q.total)}) and validity date. After sending, the quotation can no longer be edited.</p>
          {q.contacts.length === 0 && <p className="text-burgundy">This client has no contacts, so nobody will be notified.</p>}
        </ConfirmModal>
      )}
      {(dialog === "accepted" || dialog === "rejected") && (
        <ConfirmModal title={dialog === "accepted" ? "Client accepted?" : "Client rejected?"} confirmLabel={dialog === "accepted" ? "Yes, accepted" : "Yes, rejected"}
          busy={act.busy} error={act.error} onClose={close}
          onConfirm={() => confirmRun(`/manager/quotations/${q.id}/decision/`, { decision: dialog, reason }, `Quotation marked ${dialog}.`)}>
          <p>{dialog === "accepted"
            ? `Record that ${q.client} accepted ${moneyExact(q.total)}. The enquiry is marked as won and the quotation appears under Projects → New project.`
            : `Record that ${q.client} turned this quotation down. This cannot be undone.`}</p>
          <Field label="Note (optional, saved in the activity log)" htmlFor="decision-note"><Input id="decision-note" rule="text" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </ConfirmModal>
      )}
    </div>
  );
}
