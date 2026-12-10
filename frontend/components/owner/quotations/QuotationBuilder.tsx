"use client";

import { useState } from "react";
import { Plus, Send, Trash2 } from "lucide-react";
import { Field, FormError, describe, inputClass, quietButton, secondaryButton } from "@/components/owner/catalogue/ui";
import { formatDay } from "@/components/owner/enquiries/format";
import { formatLkr } from "@/components/owner/format";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPatch, apiPost } from "@/lib/api";
import type { AddOn, Package } from "@/lib/types/catalogue";
import type { Quotation, QuotationInput, QuoteEnquiry } from "@/lib/types/quotation";

type Line = {
  key: string;
  kind: "package" | "addon" | "custom";
  refId?: number;
  name: string;
  quantity: string;
  unitPrice: string;
  revisionLimit?: number | null;
};

type Props = {
  enquiry: QuoteEnquiry;
  /** The draft being changed. Leave out to build the next version. */
  initial?: Quotation;
  packages: Package[];
  addons: AddOn[];
  /** Called after a save, or after a save and send. problem says why a saved draft could not be sent. */
  onSaved: (q: Quotation, sent: boolean, problem?: string) => void;
  onDelete?: () => void;
};

const VALID_DAYS = 14;
let nextKey = 0;
const key = () => `l${++nextKey}`;

function isoDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const money = (s: string) => (Number.isFinite(Number(s)) ? Number(s) : 0);

export default function QuotationBuilder({ enquiry, initial, packages, addons, onSaved, onDelete }: Props) {
  const [lines, setLines] = useState<Line[]>(() =>
    (initial?.items ?? []).map((i) => ({
      key: key(),
      kind: i.kind,
      refId: i.package ?? i.addon ?? undefined,
      name: i.name,
      quantity: String(i.quantity),
      unitPrice: String(Number(i.unit_price)),
      revisionLimit: i.revision_limit,
    })),
  );
  const [discount, setDiscount] = useState(initial ? String(Number(initial.discount)) : "0");
  const [reason, setReason] = useState(initial?.discount_reason ?? "");
  const [expiry, setExpiry] = useState(() => {
    if (initial?.expiry) return initial.expiry;
    const d = new Date();
    d.setDate(d.getDate() + VALID_DAYS);
    return isoDate(d);
  });
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [pickPackage, setPickPackage] = useState("");
  const [pickAddon, setPickAddon] = useState("");
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const today = isoDate(new Date());
  const subtotal = lines.reduce((sum, l) => sum + money(l.unitPrice) * (parseInt(l.quantity) || 0), 0);
  const discountValue = money(discount);
  const total = subtotal - discountValue;
  const percent = subtotal ? Math.round((discountValue / subtotal) * 1000) / 10 : 0;
  const budget = enquiry.budget ? Number(enquiry.budget) : null;
  const pendingApproval = initial?.status === "pending_approval";

  const activePackages = packages.filter((p) => p.is_active);
  const sameService = activePackages.filter((p) => p.service_type === enquiry.service_type);
  const otherServices = activePackages.filter((p) => p.service_type !== enquiry.service_type);
  const activeAddons = addons.filter((a) => a.is_active);

  function update(k: string, change: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...change } : l)));
  }

  function addPackage() {
    const p = packages.find((x) => x.id === Number(pickPackage));
    if (!p) return;
    setLines((ls) => [...ls, { key: key(), kind: "package", refId: p.id, name: p.name, quantity: "1", unitPrice: String(Number(p.base_price)), revisionLimit: p.revision_limit }]);
    setPickPackage("");
  }

  function addAddon() {
    const a = addons.find((x) => x.id === Number(pickAddon));
    if (!a) return;
    const existing = lines.find((l) => l.kind === "addon" && l.refId === a.id);
    if (existing) update(existing.key, { quantity: String((parseInt(existing.quantity) || 0) + 1) });
    else setLines((ls) => [...ls, { key: key(), kind: "addon", refId: a.id, name: a.name, quantity: "1", unitPrice: String(Number(a.price)) }]);
    setPickAddon("");
  }

  function payload(): QuotationInput {
    return {
      enquiry: enquiry.id,
      items: lines.map((l) => {
        const quantity = parseInt(l.quantity) || 0;
        if (l.kind === "package") return { package: l.refId, quantity };
        if (l.kind === "addon") return { addon: l.refId, quantity };
        return { description: l.name, unit_price: l.unitPrice || "0", quantity };
      }),
      discount: discount || "0",
      discount_reason: reason,
      expiry: expiry || null,
      notes,
    };
  }

  async function save(send: boolean) {
    setBusy(send ? "send" : "save");
    setError(null);
    let saved: Quotation | null = null;
    try {
      saved = initial
        ? await apiPatch<Quotation>(`/quotations/${initial.id}/`, payload())
        : await apiPost<Quotation>("/quotations/", payload());
      if (send) saved = await apiPost<Quotation>(`/quotations/${saved.id}/send/`, {});
      onSaved(saved, send);
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again.");
      // Saved, but sending was refused: the page keeps the saved draft and says why it was not sent.
      if (saved) onSaved(saved, false, `Your draft was saved but not sent. ${e.message}`);
      else setError(e);
    } finally {
      setBusy(null);
    }
  }

  const f = error?.fields ?? {};
  const general = error && !f.discount && !f.discount_reason && !f.expiry && !f.notes ? f.items ?? f.enquiry ?? error.message : undefined;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem] xl:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        {/* Lines */}
        <section className="rounded-lg border border-line bg-white" aria-labelledby="lines-h">
          <div className="border-b border-line p-5">
            <h2 id="lines-h" className="font-display text-xl text-burgundy">What you are quoting</h2>
            <p className="text-sm text-muted">Packages and add-ons use the price list. Use a discount to lower the total.</p>
          </div>

          {lines.length === 0 ? (
            <p className="p-5 text-sm text-muted">No lines yet. Start with a {enquiry.service_type.toLowerCase()} package below.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <caption className="sr-only">Quotation lines</caption>
                <thead>
                  <tr className="border-b border-line text-left text-muted">
                    <th scope="col" className="px-5 py-2 font-semibold">Item</th>
                    <th scope="col" className="w-20 px-2 py-2 font-semibold">Qty</th>
                    <th scope="col" className="w-36 px-2 py-2 text-right font-semibold">Unit price</th>
                    <th scope="col" className="w-32 px-2 py-2 text-right font-semibold">Amount</th>
                    <th scope="col" className="w-12 px-2 py-2"><span className="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, n) => {
                    const label = l.name || `line ${n + 1}`;
                    return (
                      <tr key={l.key} className="border-b border-line last:border-0 align-middle">
                        <td className="px-5 py-2">
                          {l.kind === "custom" ? (
                            <input
                              aria-label={`Description for line ${n + 1}`}
                              value={l.name}
                              onChange={(e) => update(l.key, { name: e.target.value })}
                              placeholder="E.g. Travel to Kandy"
                              maxLength={255}
                              className={inputClass}
                            />
                          ) : (
                            <>
                              <p className="font-semibold">{l.name}</p>
                              <p className="text-xs text-muted">
                                {l.kind === "package" ? "Package" : "Add-on"}
                                {l.revisionLimit != null && `, ${l.revisionLimit} revision${l.revisionLimit === 1 ? "" : "s"}`}
                              </p>
                            </>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={99}
                            aria-label={`Quantity of ${label}`}
                            value={l.quantity}
                            onChange={(e) => update(l.key, { quantity: e.target.value })}
                            className={`${inputClass} px-2`}
                          />
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {l.kind === "custom" ? (
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step="0.01"
                              aria-label={`Unit price of ${label} in LKR`}
                              value={l.unitPrice}
                              onChange={(e) => update(l.key, { unitPrice: e.target.value })}
                              className={`${inputClass} text-right`}
                            />
                          ) : (
                            formatLkr(money(l.unitPrice))
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-semibold tabular-nums">
                          {formatLkr(money(l.unitPrice) * (parseInt(l.quantity) || 0))}
                        </td>
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                            aria-label={`Remove ${label}`}
                            className={quietButton}
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Add lines */}
          <div className="grid gap-3 border-t border-line bg-ivory/50 p-5 md:grid-cols-2">
            <div className="flex gap-2">
              <label className="min-w-0 flex-1">
                <span className="mb-1 block text-xs font-semibold text-muted">Package</span>
                <select value={pickPackage} onChange={(e) => setPickPackage(e.target.value)} className={inputClass}>
                  <option value="">Choose a package</option>
                  {sameService.length > 0 && (
                    <optgroup label={`${enquiry.service_type} (this enquiry)`}>
                      {sameService.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}, {formatLkr(Number(p.base_price))}</option>
                      ))}
                    </optgroup>
                  )}
                  {otherServices.length > 0 && (
                    <optgroup label="Other services">
                      {otherServices.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.service_type}), {formatLkr(Number(p.base_price))}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              <button type="button" className={`${secondaryButton} self-end`} onClick={addPackage} disabled={!pickPackage}>
                <Plus size={16} aria-hidden="true" /> Add
              </button>
            </div>
            <div className="flex gap-2">
              <label className="min-w-0 flex-1">
                <span className="mb-1 block text-xs font-semibold text-muted">Add-on</span>
                <select value={pickAddon} onChange={(e) => setPickAddon(e.target.value)} className={inputClass}>
                  <option value="">Choose an add-on</option>
                  {activeAddons.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}, {formatLkr(Number(a.price))}</option>
                  ))}
                </select>
              </label>
              <button type="button" className={`${secondaryButton} self-end`} onClick={addAddon} disabled={!pickAddon}>
                <Plus size={16} aria-hidden="true" /> Add
              </button>
            </div>
            <div className="md:col-span-2">
              <button
                type="button"
                className={quietButton}
                onClick={() => setLines((ls) => [...ls, { key: key(), kind: "custom", name: "", quantity: "1", unitPrice: "" }])}
              >
                <Plus size={16} aria-hidden="true" /> Add a custom line (travel, extra crew, hire…)
              </button>
            </div>
          </div>
        </section>

        {/* Notes */}
        <section className="rounded-lg border border-line bg-white p-5">
          <Field id="q-notes" label="Notes and terms for the client" error={f.notes} hint="Printed at the bottom of the quotation.">
            <textarea
              {...describe("q-notes", f.notes, "Printed at the bottom of the quotation.")}
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="E.g. A 50% deposit confirms the booking. The balance is due on delivery."
              className={inputClass}
            />
          </Field>
        </section>
      </div>

      {/* Summary */}
      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start" aria-label="Quotation summary">
        <section className="rounded-lg border border-line border-t-4 border-t-burgundy bg-white p-5">
          <p className="text-xs uppercase tracking-wide text-muted">Enquiry #{enquiry.id}</p>
          <p className="font-display text-xl text-burgundy">{enquiry.client_name}</p>
          <p className="text-sm text-muted">
            {enquiry.service_type} · {formatDay(enquiry.event_date)}
          </p>

          <dl className="mt-4 space-y-2 text-sm tabular-nums">
            <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatLkr(subtotal)}</dd></div>
          </dl>

          <div className="mt-3 space-y-3">
            <Field id="q-discount" label="Discount (LKR)" error={f.discount} hint={discountValue > 0 ? `${percent}% of the subtotal` : undefined}>
              <input
                {...describe("q-discount", f.discount, discountValue > 0 ? "x" : undefined)}
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className={`${inputClass} text-right`}
              />
            </Field>
            {discountValue > 0 && (
              <Field id="q-reason" label="Reason for the discount" error={f.discount_reason} hint="Shown to the client.">
                <input
                  {...describe("q-reason", f.discount_reason, "x")}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="E.g. Returning client"
                  maxLength={255}
                  className={inputClass}
                />
              </Field>
            )}
          </div>

          <div className="mt-4 flex items-baseline justify-between border-t-2 border-charcoal pt-3">
            <span className="font-semibold">Total</span>
            <span className="font-display text-2xl tabular-nums">{formatLkr(Math.max(total, 0))}</span>
          </div>
          {budget !== null && lines.length > 0 && (
            <p className={`mt-1 text-right text-sm ${total > budget ? "font-semibold text-burgundy" : "text-muted"}`}>
              {total > budget
                ? `${formatLkr(total - budget)} over the client's budget`
                : total === budget
                  ? "Exactly the client's budget"
                  : `${formatLkr(budget - total)} under the client's budget`}
            </p>
          )}

          <div className="mt-4">
            <Field id="q-expiry" label="Valid until" error={f.expiry}>
              <input
                {...describe("q-expiry", f.expiry)}
                type="date"
                min={today}
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
        </section>

        <div aria-live="polite"><FormError message={general} /></div>

        {pendingApproval && (
          <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm">
            This version is waiting for approval. Saving a change makes it a draft again.
          </p>
        )}

        <div className="flex flex-col gap-2">
          <Button
            className="inline-flex items-center justify-center gap-2"
            disabled={busy !== null || lines.length === 0}
            onClick={() => save(true)}
          >
            <Send size={18} aria-hidden="true" />
            {busy === "send" ? "Sending…" : "Save and send to client"}
          </Button>
          <button
            type="button"
            className={`${secondaryButton} justify-center`}
            disabled={busy !== null || lines.length === 0}
            onClick={() => save(false)}
          >
            {busy === "save" ? "Saving…" : "Save draft"}
          </button>
          {onDelete && (
            <button type="button" className={`${quietButton} justify-center text-burgundy`} disabled={busy !== null} onClick={onDelete}>
              <Trash2 size={16} aria-hidden="true" /> Delete this draft
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
