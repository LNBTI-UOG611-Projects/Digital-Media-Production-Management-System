"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { clearSession } from "@/lib/api";
import { ConfirmModal } from "@/components/ui/ConfirmModal";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

type Props = {
  name: string;
  roleLabel: string;
  /** Optional: adds a "Profile & settings" link above Log out. */
  profileHref?: string;
};

/** The header's account button: shows who is signed in and holds the log out action. */
export default function UserMenu({ name, roleLabel, profileHref }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstItem = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    firstItem.current?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function askLogout() {
    setOpen(false);
    setConfirming(true);
  }

  function logout() {
    setConfirming(false);
    clearSession();
    router.replace("/login");
  }

  return (
    <div ref={wrapper} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        className="flex items-center gap-3 rounded-full border border-line bg-white py-1 pl-1 pr-3 hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-burgundy text-sm font-semibold text-ivory" aria-hidden="true">
          {initials(name)}
        </span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-sm font-semibold text-charcoal">{name}</span>
          <span className="block text-xs text-muted">{roleLabel}</span>
        </span>
        <span className="sr-only sm:hidden">Account menu for {name}</span>
        <ChevronDown size={16} aria-hidden="true" className={`text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-lg border border-line bg-white shadow-lg"
        >
          <div className="flex items-center gap-3 border-b border-line bg-ivory px-4 py-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-burgundy font-semibold text-ivory" aria-hidden="true">
              {initials(name)}
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted">Signed in as</p>
              <p className="truncate font-semibold text-charcoal">{name}</p>
              <p className="text-xs font-semibold uppercase tracking-wider text-burgundy">{roleLabel}</p>
            </div>
          </div>
          <div className="p-1">
            {profileHref && (
              <Link
                ref={firstItem}
                href={profileHref}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm text-charcoal hover:bg-ivory focus:bg-ivory focus:outline-none"
              >
                <UserRound size={18} aria-hidden="true" />
                Profile &amp; settings
              </Link>
            )}
            <button
              ref={profileHref ? undefined : firstItem}
              type="button"
              role="menuitem"
              onClick={askLogout}
              className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-semibold text-burgundy hover:bg-ivory focus:bg-ivory focus:outline-none"
            >
              <LogOut size={18} aria-hidden="true" />
              Log out
            </button>
          </div>
        </div>
      )}

      {/* Portalled to <body> so the overlay isn't trapped in the sticky header's stacking context. */}
      {confirming &&
        createPortal(
          <ConfirmModal title="Log out?" confirmLabel="Log out" onConfirm={logout} onClose={() => setConfirming(false)}>
            You&rsquo;ll need to sign in again to get back to your dashboard.
          </ConfirmModal>,
          document.body,
        )}
    </div>
  );
}
