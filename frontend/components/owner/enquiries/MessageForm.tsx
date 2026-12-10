"use client";

import { useState } from "react";
import { Field, FormError, describe, inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { Button } from "@/components/ui/Button";
import { ApiError } from "@/lib/api";
import type { Enquiry } from "@/lib/types/enquiry";

type Props = {
  id: string;
  label: string;
  hint: string;
  placeholder?: string;
  initial?: string;
  submitLabel: string;
  /** The field the server reports errors under, e.g. "message" or "reason". */
  field: string;
  send: (text: string) => Promise<Enquiry>;
  onDone: (enquiry: Enquiry) => void;
  onCancel: () => void;
};

/** A message box for a question to the client or the reason an enquiry is declined. */
export default function MessageForm({ id, label, hint, placeholder, initial = "", submitLabel, field, send, onDone, onCancel }: Props) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fieldError = error?.fields[field] ?? error?.fields.status;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await send(text));
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <FormError message={error && !fieldError ? error.message : undefined} />
      <Field id={id} label={label} hint={hint} error={fieldError}>
        <textarea
          {...describe(id, fieldError, hint)}
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          maxLength={2000}
          required
          className={inputClass}
        />
      </Field>
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button>
        <Button type="submit" disabled={busy || !text.trim()}>{busy ? "Sending…" : submitLabel}</Button>
      </div>
    </form>
  );
}
