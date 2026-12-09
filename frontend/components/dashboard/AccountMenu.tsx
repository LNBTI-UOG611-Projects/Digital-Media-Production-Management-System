"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./icons";

/** The header's account button for every role: who is signed in, a link to their profile page, and sign out. */
export default function AccountMenu({ name, roleLabel, profileHref, onSignOut }: { name: string; roleLabel: string; profileHref: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const initials = name.split(" ").filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "?";

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => { if (!wrapper.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const item = "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm hover:bg-ivory focus:bg-ivory focus:outline-none";

  return (
    <div ref={wrapper} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account menu for ${name}`}
        className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-burgundy text-sm font-semibold text-white" aria-hidden="true">{initials}</span>
        <span className="hidden text-left leading-tight sm:block" aria-hidden="true">
          <span className="block text-sm font-semibold text-charcoal">{name}</span>
          <span className="block text-xs text-muted">{roleLabel}</span>
        </span>
        <Icon name="chevron" className={`h-4 w-4 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div id={menuId} role="menu" aria-label="Account" className="absolute right-0 z-40 mt-2 w-56 rounded-xl border border-line bg-white p-1 shadow-lg">
          <Link href={profileHref} role="menuitem" onClick={() => setOpen(false)} className={`${item} text-charcoal`}>
            <Icon name="user" /> Profile &amp; settings
          </Link>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onSignOut(); }} className={`${item} font-semibold text-burgundy`}>
            <Icon name="logout" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
