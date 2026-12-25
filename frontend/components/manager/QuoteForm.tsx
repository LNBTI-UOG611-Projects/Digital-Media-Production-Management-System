"use client";

import { useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Field, FormError, Input, Select } from "@/components/ui/Form";
import { blankLine, LineItems, toLines, toPayload, type CatalogEntry, type Line } from "@/components/ui/LineItems";
import { Modal } from "@/components/ui/Modal";
import { ErrorBox, Loading } from "@/components/ui/State";
import { apiPatch, apiPost } from "@/lib/apiClient";
import type { QuotationDetailData, QuotationOptions } from "@/lib/managerTypes";
import { useAction, useApi } from "@/lib/useApiClient";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** A client's booking or quotation request that the new quotation answers. */
export type QuoteRequest = { id: number; request_type_label: string; client: { id: number; name: string }; service: string; event_date: string | null };

/**
 * Create a draft quotation (quote omitted) or edit a draft. "Save & send" saves, then sends it to the client.
 * With `request`, the draft answers that client request (client fixed, service and date filled in) instead of starting a new one.
 * onDone gets the id and whether it was sent.
 */
export default function QuoteForm({ quote, clientId, request, onClose, onDone }: {
  quote?: QuotationDetailData; clientId?: string; request?: QuoteRequest; onClose: () => void; onDone: (id: number, sent: boolean) => void;
}) {
  const { data, error, loading } = useApi<QuotationOptions>("/manager/quotations/options/");
  const [client, setClient] = useState(String(quote?.client_id ?? request?.client.id ?? clientId ?? ""));
  const [service, setService] = useState(quote?.service ?? request?.service ?? "");
  const [eventDate, setEventDate] = useState(quote?.event_date ?? request?.event_date ?? "");
  const [expiry, setExpiry] = useState(quote?.expiry ?? inDays(14));
  const [lines, setLines] = useState<Line[]>(() => (quote ? toLines(quote.items) : [blankLine()]));
  const [confirmSend, setConfirmSend] = useState(false);
  // Set once a new draft is saved, so a retry after a failed send edits that draft instead of making another.
  const [savedId, setSavedId] = useState<number | undefined>(quote?.id);
  const act = useAction();
  const guard = useConfirmedSubmit();
  const catalog: CatalogEntry[] = data ? [
    ...data.packages.map((p) => ({ kind: "package" as const, id: p.id, name: p.name, price: p.price })),
    ...data.addons.map((a) => ({ kind: "addon" as const, id: a.id, name: a.name, price: a.price })),
  ] : [];

  async function save(send: boolean) {
    const body = { service_type: service, event_date: eventDate, expiry, items: toPayload(lines) };
    const out = await act.run(async () => {
      const saved = savedId
        ? await apiPatch<{ id: number }>(`/manager/quotations/${savedId}/`, body)
        : await apiPost<{ id: number }>("/manager/quotations/", request ? { ...body, enquiry: request.id } : { ...body, client: client ? Number(client) : null });
      setSavedId(saved.id);
      if (send) await apiPost(`/manager/quotations/${saved.id}/send/`);
      return saved;
    });
    if (out) onDone(out.id, send);
    else setConfirmSend(false);
  }

  // Closing after a new draft was saved (but not sent) still opens that draft.
  const close = () => (savedId && !quote ? onDone(savedId, false) : onClose());
  const ready = !act.busy && Boolean(client) && Boolean(service.trim());
  const sendError = savedId && !quote && act.error ? " The draft was saved; fix the problem and try again." : "";

  return (
    <Modal title={quote ? "Edit draft quotation" : request ? `Quote ${request.request_type_label.toLowerCase()} #${request.id}` : "New quotation"} onClose={close} wide>
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} />}
      {data && (
        <form className="space-y-4" noValidate onSubmit={(e) => {
          e.preventDefault();
          // A new draft is a new quotation: check the fields, then confirm. Saving an existing draft only checks.
          guard.request(e.currentTarget, savedId ? null : { title: "Save this quotation as a draft?", message: <p>The draft is saved for {data.clients.find((c) => String(c.id) === client)?.name ?? request?.client.name ?? "the client"}. The client does not see it until you send it.</p>, confirmLabel: "Save draft" }, () => save(false));
        }}>
          <FormError message={act.error ? act.error + sendError : undefined} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Client" htmlFor="qf-client" error={act.fields.client?.[0]} hint={quote || request ? "The client cannot be changed." : data.clients.length === 0 ? "Add a client first." : undefined}>
              <Select id="qf-client" value={client} onChange={(e) => setClient(e.target.value)} disabled={Boolean(quote || request)} required>
                <option value="">Choose a client…</option>
                {data.clients.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
                {quote && !data.clients.some((c) => c.id === quote.client_id) && <option value={quote.client_id}>{quote.client}</option>}
                {request && !data.clients.some((c) => c.id === request.client.id) && <option value={request.client.id}>{request.client.name}</option>}
              </Select>
            </Field>
            <Field label="Service" htmlFor="qf-service" error={act.fields.service_type?.[0]}>
              <Input id="qf-service" rule="title" placeholder="e.g. Wedding videography" value={service} onChange={(e) => setService(e.target.value)} required />
            </Field>
            <Field label="Event date (optional)" htmlFor="qf-event" error={act.fields.event_date?.[0]}>
              <Input id="qf-event" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
            </Field>
            <Field label="Valid until" htmlFor="qf-expiry" error={act.fields.expiry?.[0]}>
              <Input id="qf-expiry" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} required />
            </Field>
          </div>
          <LineItems lines={lines} onChange={setLines} errors={act.fields.items} catalog={catalog} label="Items" />
          {confirmSend ? (
            <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-burgundy bg-peach/20 px-4 py-3">
              <p className="mr-auto text-sm text-charcoal">Send to the client now? They are notified, and the quotation can no longer be edited.</p>
              <Btn variant="ghost" onClick={() => setConfirmSend(false)} disabled={act.busy}>Back</Btn>
              <Btn onClick={() => save(true)} disabled={!ready}>{act.busy ? "Sending…" : "Send now"}</Btn>
            </div>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <Btn variant="ghost" onClick={close}>Cancel</Btn>
              <Btn type="submit" variant="outline" disabled={!ready}>{act.busy ? "Saving…" : quote ? "Save draft" : "Save as draft"}</Btn>
              <Btn onClick={(e) => guard.request(e.currentTarget, null, () => { act.clear(); setConfirmSend(true); })} disabled={!ready}>Save &amp; send</Btn>
            </div>
          )}
        </form>
      )}
      {guard.modal}
    </Modal>
  );
}
