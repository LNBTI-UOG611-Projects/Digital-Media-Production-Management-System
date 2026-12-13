"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { RegisterError, freelancerSkills, registerFreelancer } from "@/lib/auth";
import { Field, FormAlert, PHONE_RE, PasswordFields, SignUpDone, SubmitButton, TermsCheckbox, accountErrors, fieldProps, inputClass } from "./formParts";

const MAX_SKILLS = 8;
const MAX_LINKS = 5;
const LEVELS = ["Beginner", "Developing", "Capable", "Strong", "Expert"];

type Values = {
  first_name: string; last_name: string; email: string; phone: string; location: string; day_rate: string;
  skills: Record<string, number>; // skill name -> level 1-5
  portfolio: string[];
  username: string; password: string; confirm: string; agree: boolean;
};
type Errors = Partial<Record<keyof Values, string>>;

const empty: Values = {
  first_name: "", last_name: "", email: "", phone: "", location: "", day_rate: "", skills: {}, portfolio: [""],
  username: "", password: "", confirm: "", agree: false,
};

function isUrl(s: string) {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// Step 1: who they are and their sign-in. Step 2: their work. The terms are agreed on the last step.
const STEP1: (keyof Values)[] = ["first_name", "last_name", "email", "phone", "location", "username", "password", "confirm"];

function validateStep1(v: Values): Errors {
  const e: Errors = accountErrors({ ...v, agree: true });
  if (!PHONE_RE.test(v.phone)) e.phone = "Enter a valid phone number.";
  if (!v.location.trim()) e.location = "Enter the city or area you work from.";
  return e;
}

function validateStep2(v: Values): Errors {
  const e: Errors = {};
  if (!v.agree) e.agree = "Please accept the terms to continue.";
  if (v.day_rate && !(Number(v.day_rate) >= 0)) e.day_rate = "Enter a day rate of 0 or more, or leave it empty.";
  if (!Object.keys(v.skills).length) e.skills = "Choose at least one skill.";
  const links = v.portfolio.map((l) => l.trim()).filter(Boolean);
  if (!links.length) e.portfolio = "Add at least one link to your work.";
  else if (links.some((l) => !isUrl(l))) e.portfolio = "Each link must start with http:// or https://.";
  return e;
}

function Steps({ step }: { step: 1 | 2 }) {
  const steps = ["You & your account", "Your work"];
  return (
    <ol className="flex items-center gap-3 text-sm" aria-label="Application steps">
      {steps.map((label, i) => {
        const n = i + 1;
        const state = n < step ? "done" : n === step ? "current" : "next";
        return (
          <li key={label} className="flex flex-1 items-center gap-2" aria-current={state === "current" ? "step" : undefined}>
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
              state === "next" ? "border border-line bg-white text-muted" : "bg-burgundy text-white"}`}>
              {state === "done" ? "✓" : n}
            </span>
            <span className={state === "next" ? "text-muted" : "font-semibold text-charcoal"}>{label}</span>
            {n < steps.length && <span aria-hidden="true" className={`h-px flex-1 ${state === "done" ? "bg-burgundy" : "bg-line"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 border-t border-line pt-5 first:border-0 first:pt-0">
      <div>
        <h2 className="text-lg font-bold text-charcoal">{title}</h2>
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export default function FreelancerRegisterForm() {
  const router = useRouter();
  const [v, setV] = useState<Values>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [skillList, setSkillList] = useState<string[] | null>(null);
  const [skillsError, setSkillsError] = useState("");

  useEffect(() => {
    freelancerSkills().then(setSkillList).catch((e: Error) => setSkillsError(e.message));
  }, []);

  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((p) => ({ ...p, [k]: val }));
  const props = (k: keyof Values) => fieldProps(k, errors[k]);
  const chosen = Object.keys(v.skills);

  function toggleSkill(name: string) {
    setV((p) => {
      const skills = { ...p.skills };
      if (name in skills) delete skills[name];
      else if (Object.keys(skills).length < MAX_SKILLS) skills[name] = 3;
      return { ...p, skills };
    });
  }

  const setLink = (i: number, val: string) => set("portfolio", v.portfolio.map((l, j) => (j === i ? val : l)));
  const removeLink = (i: number) => set("portfolio", v.portfolio.length > 1 ? v.portfolio.filter((_, j) => j !== i) : [""]);

  function goTo(n: 1 | 2) {
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    if (step === 1) {
      const found = validateStep1(v);
      setErrors(found);
      if (Object.keys(found).length) setFormError("Please fix the highlighted fields.");
      else goTo(2);
      return;
    }
    const found = validateStep2(v);
    setErrors(found);
    if (Object.keys(found).length) {
      setFormError("Please fix the highlighted fields.");
      return;
    }
    setLoading(true);
    try {
      await registerFreelancer({
        first_name: v.first_name.trim(), last_name: v.last_name.trim(), email: v.email.trim(), phone: v.phone.trim(),
        username: v.username.trim(), password: v.password, location: v.location.trim(), day_rate: v.day_rate || null,
        skills: Object.entries(v.skills).map(([name, level]) => ({ name, level })),
        portfolio: v.portfolio.map((l) => l.trim()).filter(Boolean),
      });
      setDone(true);
    } catch (err) {
      if (err instanceof RegisterError && Object.keys(err.fields).length) {
        setErrors(err.fields as Errors);
        // A taken username or email is on step 1: go back there so it can be fixed.
        const onStep1 = Object.keys(err.fields).some((k) => STEP1.includes(k as keyof Values));
        if (onStep1) goTo(1);
        setFormError(onStep1 ? "Please fix the highlighted fields. Your skills and links are kept." : err.message);
      } else setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <SignUpDone title="Application sent" onContinue={() => router.push("/login")}>
        <p>Thank you, {v.first_name}. Our managers will review your skills and portfolio.</p>
        <p className="mt-1">You can sign in now to see where your application stands. Once you are approved, you will be able to apply for jobs.</p>
      </SignUpDone>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <Steps step={step} />
      <FormAlert message={formError} />

      {step === 1 && (
        <>
          <Section title="About you">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="first_name" label="First name" error={errors.first_name}>
                <input id="first_name" autoComplete="given-name" value={v.first_name} onChange={(e) => set("first_name", e.target.value)} {...props("first_name")} />
              </Field>
              <Field id="last_name" label="Last name" error={errors.last_name}>
                <input id="last_name" autoComplete="family-name" value={v.last_name} onChange={(e) => set("last_name", e.target.value)} {...props("last_name")} />
              </Field>
              <Field id="email" label="Email" error={errors.email}>
                <input id="email" type="email" autoComplete="email" value={v.email} onChange={(e) => set("email", e.target.value)} placeholder="you@example.com" {...props("email")} />
              </Field>
              <Field id="phone" label="Phone" error={errors.phone} hint="We call to confirm bookings.">
                <input id="phone" type="tel" autoComplete="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+94 77 123 4567" {...props("phone")} />
              </Field>
              <Field id="location" label="Based in" error={errors.location} hint="City or area you work from.">
                <input id="location" autoComplete="address-level2" value={v.location} onChange={(e) => set("location", e.target.value)} placeholder="Colombo" {...props("location")} />
              </Field>
            </div>
          </Section>

          <Section title="Your account">
            <Field id="username" label="Username" error={errors.username} hint="You will use this to sign in.">
              <input id="username" autoComplete="username" value={v.username} onChange={(e) => set("username", e.target.value)} {...props("username")} />
            </Field>
            <PasswordFields password={v.password} confirm={v.confirm} onPassword={(x) => set("password", x)} onConfirm={(x) => set("confirm", x)} errors={errors} />
          </Section>

          <SubmitButton busy={false} busyText="">Next: your work →</SubmitButton>
        </>
      )}

      {step === 2 && (
        <>
          <Section title="Your skills" note={`Choose up to ${MAX_SKILLS} and rate yourself honestly. Our managers verify skills before booking.`}>
            <fieldset aria-describedby={errors.skills ? "skills-error" : undefined}>
              <legend className="sr-only">Skills</legend>
              {!skillList && !skillsError && <p className="text-sm text-muted">Loading skills…</p>}
              {skillsError && <p className="text-sm text-burgundy">{skillsError} Refresh the page to try again.</p>}
              {skillList && (
                <div className="flex flex-wrap gap-2">
                  {skillList.map((name) => {
                    const on = name in v.skills;
                    const full = !on && chosen.length >= MAX_SKILLS;
                    return (
                      <label key={name}
                        className={`flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-peach ${
                          on ? "border-burgundy bg-peach/30 text-burgundy" : "border-line bg-white text-charcoal"} ${full ? "cursor-not-allowed opacity-50" : ""}`}>
                        <input type="checkbox" className="sr-only" checked={on} disabled={full} onChange={() => toggleSkill(name)} />
                        {on && <span aria-hidden="true">✓</span>}
                        {name}
                      </label>
                    );
                  })}
                </div>
              )}
              {errors.skills && <p id="skills-error" className="mt-2 text-sm text-burgundy">{errors.skills}</p>}
            </fieldset>
            {chosen.length > 0 && (
              <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
                {chosen.map((name) => (
                  <li key={name} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <label htmlFor={`level-${name}`} className="text-sm font-semibold text-charcoal">{name}</label>
                    <select id={`level-${name}`} value={v.skills[name]} onChange={(e) => set("skills", { ...v.skills, [name]: Number(e.target.value) })}
                      className="rounded-xl border border-line bg-white px-3 py-1.5 text-sm text-charcoal focus:border-burgundy focus:outline-none focus:ring-2 focus:ring-peach">
                      {LEVELS.map((label, i) => (<option key={label} value={i + 1}>{i + 1} · {label}</option>))}
                    </select>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Your work" note="Links to a portfolio, showreel, Instagram, Behance, YouTube or similar.">
            <div className="space-y-2">
              {v.portfolio.map((link, i) => (
                <div key={i} className="flex gap-2">
                  <label htmlFor={`link-${i}`} className="sr-only">Portfolio link {i + 1}</label>
                  <input id={`link-${i}`} type="url" inputMode="url" value={link} onChange={(e) => setLink(i, e.target.value)} placeholder="https://"
                    className={`${inputClass} ${errors.portfolio ? "border-burgundy" : "border-line focus:border-burgundy"}`}
                    aria-invalid={!!errors.portfolio} aria-describedby={errors.portfolio ? "portfolio-error" : undefined} />
                  {(v.portfolio.length > 1 || link) && (
                    <button type="button" onClick={() => removeLink(i)} aria-label={`Remove link ${i + 1}`}
                      className="shrink-0 rounded-2xl border border-line px-4 text-muted hover:border-burgundy hover:text-burgundy focus:outline-none focus-visible:ring-2 focus-visible:ring-peach">
                      ✕
                    </button>
                  )}
                </div>
              ))}
              {errors.portfolio && <p id="portfolio-error" className="text-sm text-burgundy">{errors.portfolio}</p>}
              {v.portfolio.length < MAX_LINKS && (
                <button type="button" onClick={() => set("portfolio", [...v.portfolio, ""])} className="text-sm font-semibold text-burgundy underline-offset-2 hover:underline">
                  + Add another link
                </button>
              )}
            </div>
          </Section>

          <Section title="Your rate">
            <div className="sm:w-1/2">
              <Field id="day_rate" label="Day rate in LKR (optional)" error={errors.day_rate} hint="What you usually charge for a full day.">
                <input id="day_rate" type="number" min="0" step="500" inputMode="numeric" value={v.day_rate} onChange={(e) => set("day_rate", e.target.value)} placeholder="25000" {...props("day_rate")} />
              </Field>
            </div>
          </Section>

          <TermsCheckbox checked={v.agree} onChange={(x) => set("agree", x)} error={errors.agree} />

          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            <button type="button" onClick={() => { setFormError(""); setErrors({}); goTo(1); }} disabled={loading}
              className="rounded-full border border-line bg-white px-6 py-3.5 font-semibold text-charcoal hover:border-burgundy hover:text-burgundy focus:outline-none focus-visible:ring-2 focus-visible:ring-peach disabled:opacity-60 sm:w-40">
              ← Back
            </button>
            <div className="flex-1">
              <SubmitButton busy={loading} busyText="Sending application…">Send application</SubmitButton>
            </div>
          </div>
        </>
      )}
    </form>
  );
}
