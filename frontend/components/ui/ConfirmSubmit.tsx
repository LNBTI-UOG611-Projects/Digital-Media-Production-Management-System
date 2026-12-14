"use client";

import { useState, type ReactNode } from "react";
import { validateWithin } from "@/lib/validation";
import { ConfirmModal } from "./ConfirmModal";

export type ConfirmOptions = { title: string; message?: ReactNode; confirmLabel?: string };

/**
 * Check a form's fields, then ask before creating something. Any role can use it.
 *
 *   const confirm = useConfirmedSubmit();
 *   <form onSubmit={(e) => { e.preventDefault(); confirm.request(e.currentTarget, { title: "Create this project?", confirmLabel: "Create" }, save); }}>
 *   <Btn onClick={(e) => confirm.request(e.currentTarget, { title: "Add this contact?" }, save)}>Add</Btn>
 *   {confirm.modal}
 *
 * `from` is the form, or any element inside the form or modal: every field in it is checked first (required,
 * min/max and the <Input rule> regex rules), and the first problem is shown next to its field. Pass `null` as the
 * options to only check the fields (for edits, which need no confirmation).
 */
export function useConfirmedSubmit() {
  const [pending, setPending] = useState<{ options: ConfirmOptions; action: () => unknown } | null>(null);
  const [busy, setBusy] = useState(false);

  function request(from: Element | null | undefined, options: ConfirmOptions | null, action: () => unknown) {
    const root = from?.closest("form, [role=dialog]") ?? from;
    if (!validateWithin(root)) return;
    if (!options) {
      void action();
      return;
    }
    setPending({ options, action });
  }

  const modal = pending && (
    <ConfirmModal
      title={pending.options.title}
      confirmLabel={pending.options.confirmLabel ?? "Yes, create"}
      busy={busy}
      onClose={() => setPending(null)}
      onConfirm={async () => {
        setBusy(true);
        try {
          await pending.action(); // errors show on the form underneath, as before
        } finally {
          setBusy(false);
          setPending(null);
        }
      }}
    >
      {pending.options.message ?? <p>Please check the details before you continue.</p>}
    </ConfirmModal>
  );

  return { request, modal };
}
