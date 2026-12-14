"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Card, Field, inputClass, lkr } from "@/components/portal/ui";
import { ErrorText, Loaded, fieldErrors, useApi } from "@/components/portal/useApi";
import { sendRequest } from "@/lib/client";
import { todayISO } from "@/lib/dates";
import { getAddOns, getPackages, type AddOn, type Package } from "@/lib/public";

// The services packages are sold for (Package.ServiceType in the backend), in menu order.
const SERVICE_ORDER = ["Photography", "Videography", "Voice-over", "Presenting"];

/** The services that have at least one package, so every service in the menu has packages to choose from. */
function servicesOf(packages: Package[]): string[] {
  const offered = new Set(packages.map((p) => p.service_type));
  return [...SERVICE_ORDER.filter((s) => offered.has(s)), ...[...offered].filter((s) => !SERVICE_ORDER.includes(s))];
}

/** The package picked first for a service: the second cheapest (a middle option) when there is one. */
function defaultPackage(packages: Package[], service: string): number {
  const forService = packages.filter((p) => p.service_type === service);
  return forService[Math.min(1, forService.length - 1)].id;
}

const KINDS = [
  { value: "quotation", title: "Request a quotation", text: "Get a detailed price before you commit." },
  { value: "booking", title: "Book a service", text: "You know what you need. Reserve the dates." },
  { value: "inquiry", title: "General inquiry", text: "Ask us anything about our services." },
] as const;
type Kind = (typeof KINDS)[number]["value"];

const STEPS = ["What you need", "Creative brief", "Review and send"];

type Errors = Partial<Record<string, string>>;

// API field -> form field, and the step that shows it (so a server error takes the client back to the right step).
const API_FIELDS: Record<string, [string, number]> = {
  message: ["message", 0], package: ["form", 0], addons: ["form", 0], service_type: ["form", 0],
  title: ["title", 1], brief: ["objective", 1], event_date: ["date", 1], budget: ["budget", 1], reference_links: ["references", 1],
};

export default function RequestForm() {
  const catalogue = useApi(async () => {
    const [packages, addons] = await Promise.all([getPackages(), getAddOns()]);
    return { packages, addons };
  });
  return (
    <Loaded state={catalogue}>
      {({ packages, addons }) =>
        packages.length === 0 ? (
          <Card>No packages are available yet. Please check back soon.</Card>
        ) : (
          <Form packages={packages} addons={addons} />
        )
      }
    </Loaded>
  );
}

function Form({ packages, addons }: { packages: Package[]; addons: AddOn[] }) {
  const params = useSearchParams();
  const fromLink = packages.find((p) => p.id === Number(params.get("package")));
  const services = servicesOf(packages);
  const firstService = fromLink?.service_type ?? services[0];

  const [step, setStep] = useState(0);
  const [sent, setSent] = useState<{ id: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [kind, setKind] = useState<Kind>("quotation");
  const [form, setForm] = useState({
    service: firstService,
    packageId: fromLink?.id ?? defaultPackage(packages, firstService),
    addons: [] as number[],
    title: "",
    objective: "",
    audience: "",
    tone: "",
    languages: "Sinhala, English",
    date: "",
    budget: "",
    references: "",
    message: "",
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined }));
  };

  const pkg = packages.find((p) => p.id === Number(form.packageId))!;
  const chosenAddons = addons.filter((a) => form.addons.includes(a.id));
  const estimate = Number(pkg.base_price) + chosenAddons.reduce((s, a) => s + Number(a.price), 0);
  const isInquiry = kind === "inquiry";

  function validate(s: number): Errors {
    const e: Errors = {};
    if (s === 0 && isInquiry && form.message.trim().length < 10) e.message = "Please write your question (at least 10 characters).";
    if (s === 1) {
      if (!form.title.trim()) e.title = "Give your project a short name.";
      if (form.objective.trim().length < 20) e.objective = "Tell us a little more (at least 20 characters).";
      if (kind === "booking" && !form.date) e.date = "Choose a preferred date.";
      else if (form.date && form.date < todayISO()) e.date = "This date has already passed.";
      if (form.budget && !(Number(form.budget.replace(/,/g, "")) >= 0)) e.budget = "Enter the budget as a number, e.g. 150000.";
      if (form.references && !/^https?:\/\//.test(form.references.trim())) e.references = "Enter a full link starting with https://";
    }
    return e;
  }

  async function next(e: FormEvent) {
    e.preventDefault();
    const found = validate(step);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (!isInquiry && step < 2) {
      setStep(step + 1);
      return;
    }
    setSending(true);
    try {
      const res = await sendRequest(
        isInquiry
          ? { request_type: "inquiry", service_type: "General question", message: form.message.trim() }
          : {
              request_type: kind,
              service_type: form.service,
              package: pkg.id,
              addons: form.addons,
              title: form.title.trim(),
              brief: form.objective.trim(),
              audience: form.audience.trim(),
              tone: form.tone.trim(),
              languages: form.languages.trim(),
              event_date: form.date || null,
              budget: form.budget ? form.budget.replace(/,/g, "") : null,
              reference_links: form.references.trim(),
            },
      );
      setSent({ id: res.id });
    } catch (err) {
      const raw = fieldErrors(err, "Your request could not be sent. Please try again.");
      const mapped: Errors = {};
      let back = step;
      for (const [key, message] of Object.entries(raw)) {
        const [field, at] = API_FIELDS[key] ?? ["form", step];
        mapped[field] = mapped[field] ?? message;
        back = Math.min(back, at);
      }
      setErrors(mapped);
      if (!isInquiry) setStep(back);
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <Card className="mx-auto max-w-xl text-center">
        <p className="text-5xl" aria-hidden="true">🎬</p>
        <h2 className="mt-3 font-display text-2xl font-bold text-burgundy">{isInquiry ? "Question sent" : "Request sent"}</h2>
        <p className="mt-2 text-muted">
          {isInquiry
            ? `Thanks! We have your question (#${sent.id}) and will reply soon.`
            : `Thanks! Your ${kind === "booking" ? "booking" : "quotation"} request is #${sent.id}. Our team will accept or decline it, usually within one working day, and you will get a notification either way. Once accepted, your quotation will appear under Quotations.`}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/client" className="rounded-lg bg-burgundy px-4 py-2 text-sm font-semibold text-white hover:bg-wine">
            Back to dashboard
          </Link>
          <Button
            variant="secondary"
            onClick={() => {
              setSent(null);
              setStep(0);
            }}
          >
            Send another
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <form onSubmit={next} noValidate className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <div className="min-w-0">
        {errors.form && <div className="mb-5"><ErrorText>{errors.form}</ErrorText></div>}
        {!isInquiry && (
          <ol className="mb-6 flex gap-2" aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s} aria-current={i === step ? "step" : undefined} className="flex-1">
                <div className={`h-1.5 rounded-full ${i <= step ? "bg-burgundy" : "bg-line"}`} />
                <p className={`mt-2 text-xs ${i === step ? "font-semibold text-burgundy" : "text-muted"}`}>
                  {i + 1}. {s}
                </p>
              </li>
            ))}
          </ol>
        )}

        {step === 0 && (
          <Card className="space-y-6">
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-charcoal">What would you like to do?</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {KINDS.map((k) => (
                  <label key={k.value} className={`cursor-pointer rounded-xl border p-4 ${kind === k.value ? "border-burgundy bg-ivory" : "border-line hover:border-gold"}`}>
                    <input type="radio" name="kind" value={k.value} checked={kind === k.value} onChange={() => setKind(k.value)} className="sr-only" />
                    <span className="block font-semibold text-charcoal">{k.title}</span>
                    <span className="mt-1 block text-xs text-muted">{k.text}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {isInquiry ? (
              <Field label="Your question" htmlFor="message" error={errors.message}>
                <textarea id="message" rows={5} value={form.message} onChange={set("message")} className={inputClass} />
              </Field>
            ) : (
              <>
                <Field label="Service" htmlFor="service">
                  <select
                    id="service"
                    value={form.service}
                    onChange={(e) => {
                      // Only this service's packages are shown, so pick one of them.
                      const service = e.target.value;
                      setForm((f) => ({ ...f, service, packageId: defaultPackage(packages, service) }));
                      setErrors((er) => ({ ...er, service: undefined, package: undefined }));
                    }}
                    className={inputClass}
                  >
                    {services.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </Field>

                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-charcoal">Package</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {packages.filter((p) => p.service_type === form.service).map((p) => (
                      <label key={p.id} className={`cursor-pointer rounded-xl border p-4 ${pkg.id === p.id ? "border-burgundy bg-ivory" : "border-line hover:border-gold"}`}>
                        <input type="radio" name="package" checked={pkg.id === p.id} onChange={() => setForm((f) => ({ ...f, packageId: p.id }))} className="sr-only" />
                        <span className="block font-semibold text-charcoal">{p.name}</span>
                        <span className="block font-display text-lg font-bold text-burgundy">from {lkr(Number(p.base_price))}</span>
                        <span className="block text-xs text-muted">{p.revision_limit} revision rounds</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-charcoal">Add-ons (optional)</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {addons.map((a) => (
                      <label key={a.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={form.addons.includes(a.id)}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, addons: e.target.checked ? [...f.addons, a.id] : f.addons.filter((x) => x !== a.id) }))
                            }
                            className="h-4 w-4 accent-burgundy"
                          />
                          {a.name}
                        </span>
                        <span className="text-muted">+{lkr(Number(a.price))}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
          </Card>
        )}

        {step === 1 && (
          <Card className="space-y-4">
            <p className="text-sm text-muted">The creative brief helps our team understand your idea. Fill in what you know; we will help with the rest.</p>
            <Field label="Project name" htmlFor="title" error={errors.title}>
              <input id="title" value={form.title} onChange={set("title")} placeholder="e.g. New Year radio advert" className={inputClass} />
            </Field>
            <Field label="What do you want to achieve?" htmlFor="objective" error={errors.objective}>
              <textarea id="objective" rows={4} value={form.objective} onChange={set("objective")} placeholder="The message, the product and what viewers should do after watching." className={inputClass} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Target audience" htmlFor="audience">
                <input id="audience" value={form.audience} onChange={set("audience")} placeholder="e.g. Young families in Colombo" className={inputClass} />
              </Field>
              <Field label="Tone and style" htmlFor="tone">
                <input id="tone" value={form.tone} onChange={set("tone")} placeholder="e.g. Warm, funny, premium" className={inputClass} />
              </Field>
              <Field label="Languages" htmlFor="languages">
                <input id="languages" value={form.languages} onChange={set("languages")} className={inputClass} />
              </Field>
              <Field label={kind === "booking" ? "Preferred date" : "Needed by (optional)"} htmlFor="date" error={errors.date}>
                <input id="date" type="date" min={todayISO()} value={form.date} onChange={set("date")} className={inputClass} />
              </Field>
              <Field label="Budget (optional)" htmlFor="budget" error={errors.budget}>
                <input id="budget" inputMode="numeric" value={form.budget} onChange={set("budget")} placeholder="LKR" className={inputClass} />
              </Field>
              <Field label="Reference link (optional)" htmlFor="references" error={errors.references} hint="An example you like, or a folder with your logo and assets.">
                <input id="references" type="url" value={form.references} onChange={set("references")} placeholder="https://" className={inputClass} />
              </Field>
            </div>
          </Card>
        )}

        {step === 2 && (
          <Card>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
              {[
                ["Request", KINDS.find((k) => k.value === kind)!.title],
                ["Service", form.service],
                ["Package", pkg.name],
                ["Add-ons", chosenAddons.map((a) => a.name).join(", ") || "None"],
                ["Project name", form.title],
                ["Objective", form.objective],
                ["Audience", form.audience || "–"],
                ["Tone", form.tone || "–"],
                ["Languages", form.languages || "–"],
                ["Date", form.date || "Flexible"],
                ["Budget", form.budget ? `LKR ${form.budget}` : "–"],
                ["Reference", form.references || "–"],
              ].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{k}</dt>
                  <dd className="whitespace-pre-wrap break-words text-charcoal">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}

        <div className="mt-6 flex justify-between gap-3">
          {step > 0 ? (
            <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>
              ← Back
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={sending}>
            {sending ? "Sending…" : isInquiry ? "Send question" : step === 2 ? "Send request" : "Continue →"}
          </Button>
        </div>
      </div>

      {!isInquiry && (
        <aside className="h-fit rounded-xl border border-line bg-white p-5 lg:sticky lg:top-24">
          <h2 className="font-semibold text-charcoal">Estimate</h2>
          <ul className="mt-3 space-y-1 text-sm">
            <li className="flex justify-between gap-2">
              <span>{pkg.name} package</span>
              <span>{lkr(Number(pkg.base_price))}</span>
            </li>
            {chosenAddons.map((a) => (
              <li key={a.id} className="flex justify-between gap-2 text-muted">
                <span>{a.name}</span>
                <span>{lkr(Number(a.price))}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex justify-between border-t border-line pt-3 font-semibold">
            <span>From</span>
            <span className="text-burgundy">{lkr(estimate)}</span>
          </p>
          <p className="mt-2 text-xs text-muted">This is a starting price. Your final quotation depends on the brief.</p>
        </aside>
      )}
    </form>
  );
}
