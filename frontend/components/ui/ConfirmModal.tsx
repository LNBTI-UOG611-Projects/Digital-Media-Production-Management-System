"use client";

import { useState, type ReactNode } from "react";
import { Btn } from "./Btn";
import { Field, FormError, Textarea } from "./Form";
import { validateWithin } from "@/lib/validation";
import { Modal } from "./Modal";

/**
 * A yes/no dialog for destructive or important actions. Any role can use it.
 *
 *   <ConfirmModal title="Delete task?" confirmLabel="Delete" busy={act.busy} error={act.error}
 *     onConfirm={remove} onClose={() => setDeleting(null)}>This cannot be undone.</ConfirmModal>
 *
 * With `reason`, it asks for a reason and only enables the button once it is long enough;
 * the reason is passed to onConfirm:
 *
 *   <ConfirmModal title="Cancel invoice?" reason={{ label: "Reason" }} onConfirm={(why) => cancel(why)} … />
 *
 * Other extra inputs (a checkbox…) can go in children; use confirmDisabled until they are valid. Every field in the
 * dialog (including <Input rule> regex rules) is checked before onConfirm runs.
 */
export function ConfirmModal({
  title, children, confirmLabel = "Confirm", busy = false, error, confirmDisabled = false, reason, onConfirm, onClose,
}: {
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  error?: string;
  confirmDisabled?: boolean;
  reason?: { label: string; placeholder?: string; minLength?: number; hint?: string };
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [why, setWhy] = useState("");
  const tooShort = reason ? why.trim().length < (reason.minLength ?? 3) : false;
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        <FormError message={error} />
        {children && <div className="space-y-3 text-sm text-charcoal">{children}</div>}
        {reason && (
          <Field label={reason.label} htmlFor="confirm-reason" hint={reason.hint ?? `At least ${reason.minLength ?? 3} characters.`}>
            <Textarea id="confirm-reason" rule="text" value={why} placeholder={reason.placeholder} onChange={(e) => setWhy(e.target.value)} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>Go back</Btn>
          <Btn onClick={(e) => { if (validateWithin(e.currentTarget.closest("[role=dialog]"))) onConfirm(why.trim()); }} disabled={busy || confirmDisabled || tooShort}>{busy ? "Working…" : confirmLabel}</Btn>
        </div>
      </div>
    </Modal>
  );
}
