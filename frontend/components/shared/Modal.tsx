"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Narrow dialogs suit confirmations; wide suits forms. */
  size?: "narrow" | "wide";
};

/** A modal built on <dialog>: the browser traps focus and closes it on Escape. */
export default function Modal({ open, title, onClose, children, size = "wide" }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault(); // Escape: let the parent decide
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()} // click on the backdrop
      className={`m-auto w-[calc(100%-2rem)] rounded-lg border border-line bg-white p-0 text-charcoal shadow-xl backdrop:bg-charcoal/50 ${
        size === "narrow" ? "max-w-md" : "max-w-xl"
      }`}
    >
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 id={titleId} className="font-display text-2xl text-burgundy">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-md p-1 text-muted hover:bg-ivory hover:text-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
