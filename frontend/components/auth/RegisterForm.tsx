"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { RegisterError, registerClient, type RegisterInput } from "@/lib/auth";
import { Field, FormAlert, PHONE_RE, PasswordFields, SignUpDone, SubmitButton, TermsCheckbox, accountErrors, fieldProps } from "./formParts";

type Values = RegisterInput & { confirm: string; agree: boolean };
type Errors = Partial<Record<keyof Values, string>>;

const empty: Values = {
  client_type: "individual", first_name: "", last_name: "", company_name: "", email: "", phone: "",
  username: "", password: "", confirm: "", agree: false,
};

function validate(v: Values): Errors {
  const e: Errors = accountErrors(v);
  if (v.client_type === "company" && !v.company_name.trim()) e.company_name = "Enter your company or business name.";
  if (v.phone && !PHONE_RE.test(v.phone)) e.phone = "Enter a valid phone number.";
  return e;
}

export default function RegisterForm() {
  const router = useRouter();
  const [v, setV] = useState<Values>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((p) => ({ ...p, [k]: val }));
  const props = (k: keyof Values) => fieldProps(k, errors[k]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    const found = validate(v);
    setErrors(found);
    if (Object.keys(found).length) return;
    setLoading(true);
    try {
      const { confirm: _c, agree: _a, ...payload } = v;
      void _c; void _a;
      await registerClient({ ...payload, company_name: v.client_type === "company" ? v.company_name.trim() : "" });
      setDone(true);
    } catch (err) {
      if (err instanceof RegisterError && Object.keys(err.fields).length) setErrors(err.fields as Errors);
      else setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <SignUpDone title="Account created" onContinue={() => router.push("/login")}>
        <p>Welcome to Lova Marketing, {v.first_name}. You can sign in now.</p>
      </SignUpDone>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <FormAlert message={formError} />

      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold text-charcoal">I am registering as</legend>
        <div className="grid grid-cols-2 gap-3">
          {([
            { value: "individual", title: "Individual", note: "Personal or private" },
            { value: "company", title: "Company", note: "Business or organisation" },
          ] as const).map((o) => (
            <label
              key={o.value}
              className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 focus-within:ring-2 focus-within:ring-peach ${
                v.client_type === o.value ? "border-burgundy bg-peach/30" : "border-line bg-white"
              }`}
            >
              <input type="radio" name="client_type" value={o.value} checked={v.client_type === o.value} onChange={() => set("client_type", o.value)} className="h-4 w-4 accent-burgundy" />
              <span>
                <span className="block text-sm font-semibold text-charcoal">{o.title}</span>
                <span className="block text-xs text-muted">{o.note}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="first_name" label="First name" error={errors.first_name}>
          <input id="first_name" autoComplete="given-name" value={v.first_name} onChange={(e) => set("first_name", e.target.value)} {...props("first_name")} />
        </Field>
        <Field id="last_name" label="Last name" error={errors.last_name}>
          <input id="last_name" autoComplete="family-name" value={v.last_name} onChange={(e) => set("last_name", e.target.value)} {...props("last_name")} />
        </Field>
      </div>

      {v.client_type === "company" && (
        <Field id="company_name" label="Company or business name" error={errors.company_name}>
          <input id="company_name" autoComplete="organization" value={v.company_name} onChange={(e) => set("company_name", e.target.value)} {...props("company_name")} />
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="email" label="Email" error={errors.email}>
          <input id="email" type="email" autoComplete="email" value={v.email} onChange={(e) => set("email", e.target.value)} placeholder="you@company.com" {...props("email")} />
        </Field>
        <Field id="phone" label="Phone (optional)" error={errors.phone}>
          <input id="phone" type="tel" autoComplete="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+94 77 123 4567" {...props("phone")} />
        </Field>
      </div>

      <Field id="username" label="Username" error={errors.username} hint="You will use this to sign in.">
        <input id="username" autoComplete="username" value={v.username} onChange={(e) => set("username", e.target.value)} {...props("username")} />
      </Field>

      <PasswordFields password={v.password} confirm={v.confirm} onPassword={(x) => set("password", x)} onConfirm={(x) => set("confirm", x)} errors={errors} />

      <TermsCheckbox checked={v.agree} onChange={(x) => set("agree", x)} error={errors.agree} />

      <SubmitButton busy={loading} busyText="Creating account…">Create account</SubmitButton>
    </form>
  );
}
