"use client";

import { useState } from "react";
import { useAction } from "@/lib/useApiClient";
import { guessRule, type RuleName } from "@/lib/validation";
import { Btn } from "./Btn";
import { useConfirmedSubmit, type ConfirmOptions } from "./ConfirmSubmit";
import { Field, FormError, Input, Select, Textarea } from "./Form";
import { Modal } from "./Modal";

/**
 * A form in a modal, built from a list of fields. Any role can use it.
 *
 *   <FormModal
 *     title="Add equipment" submitLabel="Add"
 *     fields={[
 *       { name: "serial_no", label: "Serial number", required: true },
 *       { name: "daily_rate", label: "Daily rate (LKR)", type: "number", min: 0, half: true },
 *       { name: "kit", label: "Kit (optional)", type: "select", options: [{ value: "", label: "None" }, …], half: true },
 *     ]}
 *     onSubmit={(values) => equipment.create(values)}   // must throw (ApiError) on failure; useResource and api.ts do
 *     onDone={() => setAdding(false)} onClose={() => setAdding(false)}
 *   />
 *
 * Every text field is checked with a regex rule from lib/validation before saving: set `rule` on a field, or leave it
 * out to use the rule its name and type suggest (email, phone, link, money, names, notes…); `rule: false` turns it off.
 * `confirm` (for creating) asks "are you sure?" after the fields pass and before onSubmit runs.
 * Server errors for a field show under that field; any other message (e.g. "detail") shows at the top.
 * The submit button stays disabled until every required field has a value, and while the request runs.
 */
export type FormFieldConfig = {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "time" | "datetime-local" | "email" | "select" | "textarea" | "checkbox";
  required?: boolean;
  hint?: string;
  placeholder?: string;
  options?: { value: string; label: string; disabled?: boolean }[];
  min?: number | string;
  max?: number | string;
  step?: number | string;
  /** Put this field in a two-column row with the next `half` field. */
  half?: boolean;
  /** The regex rule for the value; default: guessed from name and type. false: no rule. */
  rule?: RuleName | false;
};

export type FormValues = Record<string, string | boolean>;

function emptyValues(fields: FormFieldConfig[], initial: FormValues): FormValues {
  const out: FormValues = {};
  for (const f of fields) out[f.name] = initial[f.name] ?? (f.type === "checkbox" ? false : "");
  return out;
}

const ruleOf = (f: FormFieldConfig): RuleName | undefined => (f.rule === false ? undefined : f.rule ?? guessRule(f.name, f.type));

export function FormModal<R = unknown>({
  title, fields, initial = {}, submitLabel = "Save", cancelLabel = "Cancel", wide = false, confirm, onSubmit, onDone, onClose,
}: {
  title: string;
  fields: FormFieldConfig[];
  initial?: FormValues;
  submitLabel?: string;
  cancelLabel?: string;
  wide?: boolean;
  /** Ask before saving (use when creating something). */
  confirm?: ConfirmOptions;
  onSubmit: (values: FormValues) => Promise<R>;
  onDone: (result: R) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<FormValues>(() => emptyValues(fields, initial));
  const act = useAction();
  const guard = useConfirmedSubmit();
  const set = (name: string, value: string | boolean) => setValues((v) => ({ ...v, [name]: value }));

  const names = new Set(fields.map((f) => f.name));
  const fieldError = (name: string) => act.fields[name]?.join(" ");
  // Messages that do not belong to a field in this form (e.g. "detail"), or the whole message if there are no field errors.
  const general = Object.keys(act.fields).length
    ? Object.entries(act.fields).filter(([k]) => !names.has(k)).flatMap(([, m]) => m).join(" ") || undefined
    : act.error;
  const missing = fields.some((f) => f.required && f.type !== "checkbox" && !String(values[f.name] ?? "").trim());

  async function submit() {
    const result = await act.run(() => onSubmit(values));
    if (result !== null) onDone(result as R);
  }

  function control(f: FormFieldConfig) {
    const id = `form-${f.name}`;
    const value = values[f.name];
    const common = { id, name: f.name, "aria-invalid": fieldError(f.name) ? true : undefined } as const;
    if (f.type === "checkbox") {
      return (
        <label key={f.name} className="flex items-center gap-2 text-sm">
          <input {...common} type="checkbox" className="h-4 w-4 accent-burgundy" checked={Boolean(value)} onChange={(e) => set(f.name, e.target.checked)} />
          {f.label}
          {fieldError(f.name) && <span className="text-burgundy" role="alert">{fieldError(f.name)}</span>}
        </label>
      );
    }
    let input;
    if (f.type === "select") {
      input = (
        <Select {...common} value={String(value)} onChange={(e) => set(f.name, e.target.value)}>
          {(f.options ?? []).map((o) => (<option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>))}
        </Select>
      );
    } else if (f.type === "textarea") {
      input = <Textarea {...common} rule={ruleOf(f)} required={f.required} value={String(value)} placeholder={f.placeholder} onChange={(e) => set(f.name, e.target.value)} />;
    } else {
      input = (
        <Input {...common} rule={ruleOf(f)} required={f.required} type={f.type ?? "text"} value={String(value)} placeholder={f.placeholder} min={f.min} max={f.max} step={f.step}
          onChange={(e) => set(f.name, e.target.value)} />
      );
    }
    return <Field key={f.name} label={f.label} htmlFor={id} hint={f.hint} error={fieldError(f.name)}>{input}</Field>;
  }

  // Group consecutive `half` fields into two-column rows.
  const rows: FormFieldConfig[][] = [];
  for (const f of fields) {
    const last = rows[rows.length - 1];
    if (f.half && last && last.length === 1 && last[0].half) last.push(f);
    else rows.push([f]);
  }

  return (
    <Modal title={title} onClose={onClose} wide={wide}>
      <form className="space-y-3" noValidate
        onSubmit={(e) => { e.preventDefault(); if (!missing && !act.busy) guard.request(e.currentTarget, confirm ?? null, submit); }}>
        <FormError message={general} />
        {rows.map((row) => row.length === 2
          ? <div key={row[0].name} className="grid grid-cols-2 gap-3">{row.map(control)}</div>
          : control(row[0]))}
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>{cancelLabel}</Btn>
          <Btn type="submit" disabled={act.busy || missing}>{act.busy ? "Saving…" : submitLabel}</Btn>
        </div>
      </form>
      {guard.modal}
    </Modal>
  );
}
