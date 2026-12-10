"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPatch, apiPost } from "@/lib/api";
import type { AddOn, AddOnInput } from "@/lib/types/catalogue";
import { Field, FormError, describe, inputClass, secondaryButton } from "./ui";

type Props = {
  /** The add-on to edit, or undefined to add a new one. */
  initial?: AddOn;
  onSaved: (saved: AddOn) => void;
  onCancel: () => void;
};

export default function AddOnForm({ initial, onSaved, onCancel }: Props) {
  const [values, setValues] = useState<AddOnInput>({
    name: initial?.name ?? "",
    description: initial?.description ?? "",
    price: initial ? String(Number(initial.price)) : "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof AddOnInput>(key: K, value: AddOnInput[K]) => setValues((v) => ({ ...v, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError(undefined);
    try {
      const saved = initial
        ? await apiPatch<AddOn>(`/addons/${initial.id}/`, values)
        : await apiPost<AddOn>("/addons/", values);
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

      <Field id="addon-name" label="Add-on name" error={errors.name}>
        <input
          {...describe("addon-name", errors.name)}
          className={inputClass}
          value={values.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="e.g. Drone footage"
          required
          autoFocus
        />
      </Field>

      <Field id="addon-price" label="Price (LKR)" error={errors.price}>
        <input
          {...describe("addon-price", errors.price)}
          className={inputClass}
          type="number"
          inputMode="decimal"
          min={0}
          step={500}
          value={values.price}
          onChange={(e) => set("price", e.target.value)}
          placeholder="25000"
          required
        />
      </Field>

      <Field id="addon-description" label="Description" error={errors.description} hint="Optional.">
        <textarea
          {...describe("addon-description", errors.description, "Optional.")}
          className={`${inputClass} min-h-20`}
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </Field>

      <div className="flex flex-wrap justify-end gap-3 pt-2">
        <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : initial ? "Save changes" : "Add add-on"}</Button>
      </div>
    </form>
  );
}
