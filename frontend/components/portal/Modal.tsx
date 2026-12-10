"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Native <dialog> modal: Esc and the backdrop close it. */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-charcoal/50"
    >
      <div className="p-6">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="font-display text-xl font-bold text-burgundy">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg px-2 text-2xl leading-none text-muted hover:text-burgundy">
            ×
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
