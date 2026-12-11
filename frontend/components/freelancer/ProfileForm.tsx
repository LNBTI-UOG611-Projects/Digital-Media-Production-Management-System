"use client";

import { useState } from "react";
import { Field, FormError, describe, inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPatch } from "@/lib/api";
import type { MyProfile, ProfileInput } from "@/lib/types/portfolio";

type Props = {
  profile: MyProfile;
  onSaved: (p: MyProfile) => void;
  onCancel: () => void;
};

const FIELDS: { key: keyof ProfileInput; label: string; type: string; autoComplete: string; hint?: string; max: number }[] = [
  { key: "first_name", label: "First name", type: "text", autoComplete: "given-name", max: 150 },
  { key: "last_name", label: "Last name", type: "text", autoComplete: "family-name", max: 150 },
  { key: "email", label: "Email", type: "email", autoComplete: "email", hint: "The studio sends job news here.", max: 254 },
  { key: "phone", label: "Phone", type: "tel", autoComplete: "tel", hint: "For example +94 77 123 4567.", max: 20 },
  { key: "location", label: "Location", type: "text", autoComplete: "address-level2", hint: "The town or city you work from.", max: 255 },
];

/** Edit the details a freelancer keeps up to date: name, email, phone and location. */
export default function ProfileForm({ profile, onSaved, onCancel }: Props) {
  const [values, setValues] = useState<ProfileInput>({
    first_name: profile.first_name,
    last_name: profile.last_name,
    email: profile.email,
    phone: profile.phone,
    location: profile.location,
  });
  const [errors, setErrors] = useState<Partial<Record<keyof ProfileInput, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      onSaved(await apiPatch<MyProfile>("/freelancer/profile/", values));
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields as typeof errors);
      else setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key} className={f.key === "email" || f.key === "location" ? "sm:col-span-2" : undefined}>
            <Field id={`pf-${f.key}`} label={f.label} error={errors[f.key]} hint={f.hint}>
              <input
                {...describe(`pf-${f.key}`, errors[f.key], f.hint)}
                type={f.type}
                autoComplete={f.autoComplete}
                maxLength={f.max}
                required={f.key === "first_name" || f.key === "email"}
                value={values[f.key]}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                className={inputClass}
              />
            </Field>
          </div>
        ))}
      </div>
      <p className="text-sm text-muted">Your tier, day rate and skills are set by the studio. Ask your manager to change them.</p>
      <FormError message={error ?? undefined} />
      <div className="flex justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}
