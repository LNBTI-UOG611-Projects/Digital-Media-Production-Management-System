"use client";

import { useState } from "react";
import { Field, FormError, describe, inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPost } from "@/lib/api";
import type { Enquiry } from "@/lib/types/enquiry";

export type ClientOption = { id: number; name: string; type: "individual" | "company"; contact: string; email: string };
type ServiceOption = { value: string; label: string };

type Mode = "existing" | "new";

const detailsHint = "What they asked for, in a line or two. Kept on the enquiry.";

const empty = { client_type: "individual" as "individual" | "company", first_name: "", last_name: "", company_name: "",
  position: "", email: "", phone: "" };

/** Quote a client who phoned or walked in: records their request (as an enquiry added by staff), then the
 *  page opens the quotation builder for it. */
export default function DirectQuoteForm({ clients, services, onCreated }: {
  clients: ClientOption[];
  services: ServiceOption[];
  onCreated: (enquiry: Enquiry) => void;
}) {
  const [mode, setMode] = useState<Mode>(clients.length ? "existing" : "new");
  const [clientId, setClientId] = useState("");
  const [person, setPerson] = useState(empty);
  const [service, setService] = useState(services[0]?.value ?? "");
  const [eventDate, setEventDate] = useState("");
  const [budget, setBudget] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const f = error?.fields ?? {};
  // Errors for the new client come back nested ({new_client: {email: [...]}}); the API helper keeps the first message.
  const nested = f.new_client;
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setPerson((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        ...(mode === "existing" ? { client: clientId ? Number(clientId) : null } : { new_client: person }),
        service_type: service,
        event_date: eventDate || null,
        budget: budget === "" ? null : budget,
        details,
      };
      onCreated(await apiPost<Enquiry>("/enquiries/", body));
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const tab = (m: Mode, label: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      onClick={() => { setMode(m); setError(null); }}
      className={`flex-1 rounded-md px-3 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
        mode === m ? "bg-white text-burgundy shadow-sm ring-1 ring-line" : "text-muted hover:text-charcoal"
      }`}
    >
      {label}
    </button>
  );

  const shownFields = ["client", "new_client", "service_type", "event_date", "budget", "details"];
  const general = error && !shownFields.some((k) => f[k]) ? error.message : undefined;

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <FormError message={general} />

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">Client</legend>
        <div className="flex gap-1 rounded-lg bg-ivory p-1">
          {tab("existing", "Existing client")}
          {tab("new", "New client")}
        </div>

        {mode === "existing" ? (
          <Field id="dq-client" label="Choose the client" error={f.client}>
            <select {...describe("dq-client", f.client)} value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.type === "company" && c.contact ? ` (${c.contact})` : ""}{c.email ? ` · ${c.email}` : ""}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="space-y-3">
            {(f.client || nested) && <FormError message={nested ?? f.client} />}
            <div className="flex gap-4 text-sm">
              {(["individual", "company"] as const).map((t) => (
                <label key={t} className="inline-flex items-center gap-2">
                  <input type="radio" name="dq-type" value={t} checked={person.client_type === t} onChange={set("client_type")} className="accent-burgundy" />
                  {t === "individual" ? "A person" : "A company"}
                </label>
              ))}
            </div>
            {person.client_type === "company" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="dq-company" label="Company name">
                  <input id="dq-company" value={person.company_name} onChange={set("company_name")} className={inputClass} />
                </Field>
                <Field id="dq-position" label="Contact's position (optional)">
                  <input id="dq-position" value={person.position} onChange={set("position")} placeholder="E.g. Marketing manager" className={inputClass} />
                </Field>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="dq-first" label={person.client_type === "company" ? "Contact's first name" : "First name"}>
                <input id="dq-first" value={person.first_name} onChange={set("first_name")} autoComplete="off" className={inputClass} />
              </Field>
              <Field id="dq-last" label="Last name">
                <input id="dq-last" value={person.last_name} onChange={set("last_name")} autoComplete="off" className={inputClass} />
              </Field>
              <Field id="dq-email" label="Email">
                <input id="dq-email" type="email" value={person.email} onChange={set("email")} autoComplete="off" className={inputClass} />
              </Field>
              <Field id="dq-phone" label="Phone (optional)">
                <input id="dq-phone" type="tel" value={person.phone} onChange={set("phone")} autoComplete="off" className={inputClass} />
              </Field>
            </div>
            <p className="text-xs text-muted">
              The quotation is emailed here. They get a client account without a password; set one on the Users page if they want to sign in.
            </p>
          </div>
        )}
      </fieldset>

      <hr className="border-line" />
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">What they want</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id="dq-service" label="Service" error={f.service_type}>
            <select {...describe("dq-service", f.service_type)} value={service} onChange={(e) => setService(e.target.value)} className={inputClass}>
              {services.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </Field>
          <Field id="dq-date" label="Event date (optional)" error={f.event_date}>
            <input {...describe("dq-date", f.event_date)} type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className={inputClass} />
          </Field>
          <Field id="dq-budget" label="Budget in LKR (optional)" error={f.budget}>
            <input {...describe("dq-budget", f.budget)} type="number" min="0" step="1000" inputMode="numeric" value={budget}
              onChange={(e) => setBudget(e.target.value)} className={inputClass} />
          </Field>
        </div>
        <Field id="dq-details" label="Notes on the request (optional)" error={f.details} hint={detailsHint}>
          <textarea {...describe("dq-details", f.details, detailsHint)} rows={3} value={details} onChange={(e) => setDetails(e.target.value)}
            placeholder="E.g. Called on Monday: 3-hour product shoot at their Colombo office." className={inputClass} />
        </Field>
      </fieldset>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <button type="reset" className={secondaryButton} onClick={() => { setPerson(empty); setClientId(""); setEventDate(""); setBudget(""); setDetails(""); setError(null); }}>
          Clear
        </button>
        <Button type="submit" disabled={busy || !service || (mode === "existing" ? !clientId : !person.first_name.trim() || !person.email.trim())}>
          {busy ? "Starting…" : "Continue to the quotation"}
        </Button>
      </div>
    </form>
  );
}
