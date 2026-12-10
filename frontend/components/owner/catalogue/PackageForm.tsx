"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPatch, apiPost } from "@/lib/api";
import type { Package, PackageInput, ServiceTypeOption } from "@/lib/types/catalogue";
import { Field, FormError, describe, inputClass, secondaryButton } from "./ui";

type Props = {
  /** The package to edit, or undefined to add a new one. */
  initial?: Package;
  serviceTypes: ServiceTypeOption[];
  onSaved: (saved: Package) => void;
  onCancel: () => void;
};

export default function PackageForm({ initial, serviceTypes, onSaved, onCancel }: Props) {
  const [values, setValues] = useState<PackageInput>({
    name: initial?.name ?? "",
    service_type: initial?.service_type ?? serviceTypes[0]?.value ?? "Photography",
    description: initial?.description ?? "",
    base_price: initial ? String(Number(initial.base_price)) : "",
    revision_limit: initial?.revision_limit ?? 2,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof PackageInput>(key: K, value: PackageInput[K]) => setValues((v) => ({ ...v, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError(undefined);
    try {
      const saved = initial
        ? await apiPatch<Package>(`/packages/${initial.id}/`, values)
        : await apiPost<Package>("/packages/", values);
      onSaved(saved);
    } catch (err) {
      const error = err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again.");
      setErrors(error.fields);
      setFormError(error.message);
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError message={formError} />

      <Field id="pkg-name" label="Package name" error={errors.name}>
        <input
          {...describe("pkg-name", errors.name)}
          className={inputClass}
          value={values.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="e.g. Wedding Gold"
          required
          autoFocus
        />
      </Field>

      <Field id="pkg-service" label="Service" error={errors.service_type}>
        <select
          {...describe("pkg-service", errors.service_type)}
          className={inputClass}
          value={values.service_type}
          onChange={(e) => set("service_type", e.target.value as PackageInput["service_type"])}
        >
          {serviceTypes.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pkg-price" label="Base price (LKR)" error={errors.base_price}>
          <input
            {...describe("pkg-price", errors.base_price)}
            className={inputClass}
            type="number"
            inputMode="decimal"
            min={0}
            step={500}
            value={values.base_price}
            onChange={(e) => set("base_price", e.target.value)}
            placeholder="50000"
            required
          />
        </Field>
        <Field id="pkg-revisions" label="Revisions included" error={errors.revision_limit} hint="Extra rounds are billable.">
          <input
            {...describe("pkg-revisions", errors.revision_limit, "Extra rounds are billable.")}
            className={inputClass}
            type="number"
            inputMode="numeric"
            min={0}
            max={20}
            value={values.revision_limit}
            onChange={(e) => set("revision_limit", Number(e.target.value))}
            required
          />
        </Field>
      </div>

      <Field id="pkg-description" label="What's included" error={errors.description} hint="Shown on quotations. Optional.">
        <textarea
          {...describe("pkg-description", errors.description, "Shown on quotations. Optional.")}
          className={`${inputClass} min-h-24`}
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
          placeholder="e.g. Full day coverage, two camera operators, 5-minute highlight film"
        />
      </Field>

      <div className="flex flex-wrap justify-end gap-3 pt-2">
        <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : initial ? "Save changes" : "Add package"}</Button>
      </div>
    </form>
  );
}
