import type { ReactNode } from "react";

export function Card({
  id, title, action, children, className = "",
}: { id?: string; title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`rounded-xl border border-line bg-white p-5 ${className}`}>
      {(title || action) && (
        <header className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="font-display text-lg text-charcoal">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
