import { formatLkr } from "@/components/owner/format";
import { formatDay } from "@/components/owner/enquiries/format";
import type { Quotation } from "@/lib/types/quotation";

const KIND_LABEL = { package: "Package", addon: "Add-on", custom: "Other" } as const;

/** A quotation laid out as the client would read it. Also used for printing. */
export default function QuotationDocument({ q }: { q: Quotation }) {
  const discount = Number(q.discount);
  return (
    <article className="rounded-lg border border-line bg-white p-6 sm:p-10 print:border-0 print:p-0" aria-label={`Quotation version ${q.version}`}>
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-line pb-6">
        <div>
          <p className="font-display text-3xl text-burgundy">Lova Marketing</p>
          <p className="text-sm text-muted">Photography, film and voice</p>
        </div>
        <div className="text-right text-sm">
          <p className="font-display text-xl">Quotation</p>
          <p>Ref Q-{q.enquiry.id}-v{q.version}</p>
          <p className="text-muted">Issued {formatDay(q.sent_at ?? q.created_at)}</p>
          <p className="text-muted">Valid until {formatDay(q.expiry)}</p>
        </div>
      </header>

      <div className="grid gap-4 py-6 sm:grid-cols-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted">Prepared for</p>
          <p className="font-semibold">{q.enquiry.client_name}</p>
          {q.enquiry.contact_email && <p className="text-sm">{q.enquiry.contact_email}</p>}
        </div>
        <div className="sm:text-right">
          <p className="text-xs uppercase tracking-wide text-muted">Service</p>
          <p className="font-semibold">{q.enquiry.service_type}</p>
          <p className="text-sm">Event date: {formatDay(q.enquiry.event_date)}</p>
        </div>
      </div>

      <table className="w-full text-sm">
        <caption className="sr-only">Quotation lines</caption>
        <thead>
          <tr className="border-b-2 border-charcoal text-left">
            <th scope="col" className="py-2 pr-3 font-semibold">Item</th>
            <th scope="col" className="py-2 px-3 text-right font-semibold">Qty</th>
            <th scope="col" className="py-2 px-3 text-right font-semibold">Unit price</th>
            <th scope="col" className="py-2 pl-3 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {q.items.map((i) => (
            <tr key={i.id} className="border-b border-line align-top">
              <td className="py-3 pr-3">
                <p className="font-semibold">{i.name}</p>
                <p className="text-xs text-muted">
                  {KIND_LABEL[i.kind]}
                  {i.revision_limit !== null && `, ${i.revision_limit} revision${i.revision_limit === 1 ? "" : "s"} included`}
                  {i.kind !== "custom" && i.description && `, ${i.description}`}
                </p>
              </td>
              <td className="py-3 px-3 text-right tabular-nums">{i.quantity}</td>
              <td className="py-3 px-3 text-right tabular-nums">{formatLkr(Number(i.unit_price))}</td>
              <td className="py-3 pl-3 text-right tabular-nums">{formatLkr(Number(i.amount))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto mt-4 max-w-xs space-y-1 text-sm tabular-nums">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatLkr(Number(q.subtotal))}</dd></div>
        {discount > 0 && (
          <div className="flex justify-between">
            <dt>Discount{q.discount_reason && <span className="text-muted"> ({q.discount_reason})</span>}</dt>
            <dd>−{formatLkr(discount)}</dd>
          </div>
        )}
        <div className="flex justify-between border-t-2 border-charcoal pt-2 text-base font-bold">
          <dt>Total</dt><dd>{formatLkr(Number(q.total))}</dd>
        </div>
      </dl>

      {q.notes && (
        <section className="mt-8 border-t border-line pt-4" aria-label="Notes and terms">
          <p className="text-xs uppercase tracking-wide text-muted">Notes and terms</p>
          <p className="mt-1 whitespace-pre-line text-sm">{q.notes}</p>
        </section>
      )}
    </article>
  );
}
