"use client";

import Link from "next/link";
import { useState } from "react";
import QuoteForm from "@/components/manager/QuoteForm";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Form";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { PageHead } from "@/components/ui/PageHead";
import { ErrorBox, Loading } from "@/components/ui/State";
import { apiPost } from "@/lib/apiClient";
import { fmtDate, fmtDateYear, moneyExact, titleCase } from "@/lib/format";
import type { QuotationDetailData } from "@/lib/managerTypes";
import { useAction, useApi } from "@/lib/useApiClient";

type Dialog = "edit" | "send" | "accepted" | "rejected";

export default function QuotationDetail({ id }: { id: string }) {
  const { data, error, reload } = useApi<QuotationDetailData>(`/manager/quotations/${id}/`);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const act = useAction();

  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Loading />;
  const q = data;
  const open = (d: Dialog) => { act.clear(); setReason(""); setNotice(""); setDialog(d); };
  const close = () => setDialog(null);
  const confirmRun = async (path: string, body: object, message: string) => {
    if (await act.run(() => apiPost(path, body))) { setDialog(null); setNotice(message); reload(); }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <p className="text-sm"><Link href="/manager/quotations" className="text-burgundy hover:underline">← All quotations</Link></p>
      <PageHead
        title={q.service}
        subtitle={`Q-${String(q.id).padStart(5, "0")} · ${q.client}${q.event_date ? ` · event ${fmtDate(q.event_date)}` : ""}`}
        actions={(
          <>
            <Badge tone={statusTone(q.status)}>{titleCase(q.status)}</Badge>
            {q.status === "draft" && <Btn variant="outline" onClick={() => open("edit")}>Edit</Btn>}
            {q.status === "draft" && <Btn onClick={() => open("send")}>Send to client</Btn>}
            {q.status === "sent" && <Btn variant="outline" onClick={() => open("rejected")}>Mark rejected</Btn>}
            {q.status === "sent" && <Btn onClick={() => open("accepted")} disabled={q.expired} title={q.expired ? "This quotation has expired" : undefined}>Mark accepted</Btn>}
          </>
        )}
      />
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">{notice}</p>}
      {q.status === "sent" && q.expired && <p className="rounded-xl border border-burgundy bg-peach/30 px-4 py-2 text-sm text-burgundy">This quotation expired on {fmtDateYear(q.expiry)}. It can only be rejected; make a new quotation instead.</p>}
      {q.status === "accepted" && (
        <p className="rounded-xl border border-line bg-ivory px-4 py-2 text-sm">
          {q.project_id
            ? <>This quotation has a project: <Link href={`/manager/projects/${q.project_id}`} className="font-semibold text-burgundy hover:underline">open it</Link>.</>
            : <>Accepted. Create its project from <Link href="/manager/projects" className="font-semibold text-burgundy hover:underline">Projects → New project</Link>.</>}
        </p>
      )}

      <Card title="Lines">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-muted">
              <tr><th scope="col" className="py-2">Description</th><th scope="col" className="py-2 text-right">Qty</th><th scope="col" className="py-2 text-right">Unit price</th><th scope="col" className="py-2 text-right">Amount</th></tr>
            </thead>
            <tbody>
              {q.items.map((i) => (
                <tr key={i.id} className="border-t border-line">
                  <td className="py-2">{i.description}</td><td className="py-2 text-right">{Number(i.quantity)}</td>
                  <td className="py-2 text-right">{moneyExact(i.unit_price)}</td><td className="py-2 text-right font-semibold">{moneyExact(i.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="border-t-2 border-charcoal"><td colSpan={3} className="py-2 text-right font-semibold">Total</td><td className="py-2 text-right font-display text-xl text-burgundy">{moneyExact(q.total)}</td></tr></tfoot>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">Valid until {fmtDateYear(q.expiry)}</p>
      </Card>

      {dialog === "edit" && <QuoteForm quote={q} onClose={close} onDone={(_, sent) => { setDialog(null); setNotice(sent ? "Quotation sent." : "Draft saved."); reload(); }} />}
      {dialog === "send" && (
        <ConfirmModal title="Send this quotation?" confirmLabel="Send" busy={act.busy} error={act.error} onClose={close}
          onConfirm={() => confirmRun(`/manager/quotations/${q.id}/send/`, {}, "Quotation sent.")}>
          <p>{q.client} gets a notification with the total ({moneyExact(q.total)}) and validity date. After sending, the quotation can no longer be edited.</p>
          {q.contacts.length === 0 && <p className="text-burgundy">This client has no contacts, so nobody will be notified.</p>}
        </ConfirmModal>
      )}
      {(dialog === "accepted" || dialog === "rejected") && (
        <ConfirmModal title={dialog === "accepted" ? "Mark as accepted?" : "Mark as rejected?"} confirmLabel={dialog === "accepted" ? "Mark accepted" : "Mark rejected"}
          busy={act.busy} error={act.error} onClose={close}
          onConfirm={() => confirmRun(`/manager/quotations/${q.id}/decision/`, { decision: dialog, reason }, `Quotation marked ${dialog}.`)}>
          <p>{dialog === "accepted" ? "The client has agreed. The quotation will appear under Projects → New project." : "The client said no. This cannot be undone."}</p>
          <Field label="Note (optional, saved in the activity log)" htmlFor="decision-note"><Input id="decision-note" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </ConfirmModal>
      )}
    </div>
  );
}
