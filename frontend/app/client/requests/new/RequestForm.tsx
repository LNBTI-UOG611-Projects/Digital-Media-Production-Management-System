"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Card, Field, inputClass, lkr } from "@/components/portal/ui";
import { Loaded, useApi } from "@/components/portal/useApi";
import { getAddOns, getPackages, type AddOn, type Package } from "@/lib/public";

const services = ["Photography", "Videography", "Voice-over", "Presenting", "TV commercial", "Radio advert", "Event coverage"];

const KINDS = [
  { value: "quotation", title: "Request a quotation", text: "Get a detailed price before you commit." },
  { value: "booking", title: "Book a service", text: "You know what you need. Reserve the dates." },
  { value: "inquiry", title: "General inquiry", text: "Ask us anything about our services." },
] as const;
type Kind = (typeof KINDS)[number]["value"];

const STEPS = ["What you need", "Creative brief", "Review and send"];

type Errors = Partial<Record<string, string>>;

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

  const [step, setStep] = useState(0);
  const [sent, setSent] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [kind, setKind] = useState<Kind>("quotation");
  const [form, setForm] = useState({
    service: services[0],
    packageId: fromLink?.id ?? packages[Math.min(1, packages.length - 1)].id,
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
      if (form.references && !/^https?:\/\//.test(form.references.trim())) e.references = "Enter a full link starting with https://";
    }
    return e;
  }

  function next(e: FormEvent) {
    e.preventDefault();
    const found = validate(step);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (isInquiry || step === 2) setSent(true);
    else setStep(step + 1);
  }

  if (sent) {
    return (
      <Card className="mx-auto max-w-xl text-center">
        <p className="text-5xl" aria-hidden="true">🎬</p>
        <h2 className="mt-3 font-display text-2xl font-bold text-burgundy">Your request is ready</h2>
        <p className="mt-2 text-muted">
          Sending requests online is not switched on yet, so this request was <b>not sent</b>. Please contact us directly with these
          details for now. Once it is switched on, quotations will appear under Quotations.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/client" className="rounded-lg bg-burgundy px-4 py-2 text-sm font-semibold text-white hover:bg-wine">
            Back to dashboard
          </Link>
          <Button
            variant="secondary"
            onClick={() => {
              setSent(false);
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
        <p className="mb-5 rounded-lg bg-peach/30 px-3 py-2 text-xs text-wine">
          Preview: packages and prices are live, but sending a request online is not switched on yet.
        </p>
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
                  <select id="service" value={form.service} onChange={set("service")} className={inputClass}>
                    {services.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </Field>

                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-charcoal">Package</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {packages.map((p) => (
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
                <input id="date" type="date" value={form.date} onChange={set("date")} className={inputClass} />
              </Field>
              <Field label="Budget (optional)" htmlFor="budget">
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
          <Button type="submit">{isInquiry ? "Send question" : step === 2 ? "Send request" : "Continue →"}</Button>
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
