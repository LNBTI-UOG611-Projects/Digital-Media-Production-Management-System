"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useSyncExternalStore } from "react";
import { Menu, X } from "lucide-react";
import type { NavItem, NavSection } from "@/lib/types/nav";
import { FallbackIcon, icons } from "./icons";

// ---- Collapsed state, remembered on this device -----------------------------

const COLLAPSED_KEY = "lova_sidebar_collapsed";
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function useCollapsed(): [boolean, (value: boolean) => void] {
  const collapsed = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(COLLAPSED_KEY) === "1",
    () => false,
  );
  const setCollapsed = useCallback((value: boolean) => {
    window.localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0");
    listeners.forEach((l) => l());
  }, []);
  return [collapsed, setCollapsed];
}

// ---- Pieces -----------------------------------------------------------------

/** logo.jpg is a square with a wide plain background, so it is cropped to the mark and name (or just the mark). */
function Logo({ home, compact }: { home: string; compact: boolean }) {
  return (
    <Link
      href={home}
      aria-label="Lova Marketing, go to dashboard"
      className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-peach"
    >
      {compact ? (
        <span className="relative block h-11 w-11 overflow-hidden rounded-md">
          <Image src="/logo.jpg" alt="" fill sizes="44px" priority className="origin-[50%_44.5%] scale-[3.2] object-cover" />
        </span>
      ) : (
        <span className="relative block aspect-[3/2] w-full overflow-hidden rounded-lg shadow-md">
          <Image src="/logo.jpg" alt="" fill sizes="224px" priority className="scale-125 object-cover" />
        </span>
      )}
    </Link>
  );
}

function isActive(pathname: string, item: NavItem, home: string) {
  if (item.path === home) return pathname === home; // the dashboard is only active on itself
  return pathname === item.path || pathname.startsWith(item.path + "/");
}

function NavLink({ item, active, compact, onNavigate }: {
  item: NavItem; active: boolean; compact: boolean; onNavigate: () => void;
}) {
  const Icon = icons[item.icon ?? ""] ?? FallbackIcon;
  return (
    <li>
      <Link
        href={item.path}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        aria-label={compact ? item.label : undefined}
        title={compact ? item.label : undefined}
        className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-peach ${
          compact ? "justify-center" : ""
        } ${active ? "bg-peach font-semibold text-charcoal" : "text-ivory/85 hover:bg-wine hover:text-ivory"}`}
      >
        <Icon size={18} className="shrink-0" aria-hidden="true" />
        {!compact && <span className="truncate">{item.label}</span>}
      </Link>
    </li>
  );
}

// ---- Sidebar ----------------------------------------------------------------

type Props = {
  sections: NavSection[];
  /** The role's dashboard path, e.g. "/owner". */
  home: string;
  roleLabel: string;
  /** Mobile drawer state, owned by the page shell (its header has the menu button). */
  mobileOpen: boolean;
  onMobileClose: () => void;
};

type NavProps = { sections: NavSection[]; home: string; compact: boolean; onNavigate: () => void };

function NavSections({ sections, home, compact, onNavigate, pathname }: NavProps & { pathname: string }) {
  // Highlight only the most specific match, e.g. "Blacklisted freelancers" and not also "Freelancers".
  const current = sections
    .flatMap((s) => s.items)
    .filter((item) => isActive(pathname, item, home))
    .reduce<NavItem | null>((best, item) => (!best || item.path.length > best.path.length ? item : best), null);
  return sections.map((section, i) => (
    <div key={section.title} className={i > 0 ? "mt-4" : ""}>
      {compact ? (
        i > 0 && <hr className="mx-2 mb-4 border-wine" />
      ) : (
        <p className="mb-1 px-3 text-xs font-semibold uppercase tracking-wider text-ivory/60">{section.title}</p>
      )}
      <ul className="space-y-0.5" aria-label={compact ? section.title : undefined}>
        {section.items.map((item) => (
          <NavLink
            key={item.id}
            item={item}
            active={item.id === current?.id}
            compact={compact}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </div>
  ));
}

/** Reads the URL, so it sits inside <Suspense> (needed on pages with a dynamic segment, e.g. /owner/quotations/[id]). */
function CurrentNavSections(props: NavProps) {
  return <NavSections {...props} pathname={usePathname()} />;
}

export default function Sidebar({ sections, home, roleLabel, mobileOpen, onMobileClose }: Props) {
  const [collapsed, setCollapsed] = useCollapsed();
  const compact = collapsed && !mobileOpen; // the mobile drawer always shows labels
  const navProps: NavProps = { sections, home, compact, onNavigate: onMobileClose };

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onMobileClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onMobileClose]);

  return (
    <>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-charcoal/50 md:hidden" onClick={onMobileClose} aria-hidden="true" />
      )}

      <aside
        id="sidebar"
        aria-label={`${roleLabel} sidebar`}
        className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col bg-burgundy text-ivory transition-[width,transform] duration-200
          md:sticky md:top-0 md:h-screen md:translate-x-0
          ${mobileOpen ? "translate-x-0" : "-translate-x-full"}
          ${compact ? "md:w-[4.75rem]" : "md:w-64"}`}
      >
        <div className={`relative pt-4 ${compact ? "px-3" : "px-4"}`}>
          <div className={compact ? "flex justify-center" : ""}>
            <Logo home={home} compact={compact} />
          </div>
          <button
            type="button"
            onClick={onMobileClose}
            aria-label="Close menu"
            className="absolute right-2 top-2 rounded-md bg-charcoal/40 p-1.5 hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach md:hidden"
          >
            <X size={18} aria-hidden="true" />
          </button>

          <div className={`mt-3 flex items-center gap-2 border-b border-wine pb-3 ${compact ? "justify-center" : ""}`}>
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              aria-controls="sidebar-nav"
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-md text-ivory hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach md:flex"
            >
              <Menu size={20} aria-hidden="true" />
            </button>
            {!compact && (
              <p className="truncate text-xs font-semibold uppercase tracking-[0.2em] text-peach">{roleLabel} workspace</p>
            )}
          </div>
        </div>

        <nav id="sidebar-nav" aria-label={`${roleLabel} navigation`} className="flex-1 overflow-y-auto px-3 py-4">
          {/* The links render at once; the current page is highlighted as soon as the URL is known. */}
          <Suspense fallback={<NavSections {...navProps} pathname="" />}>
            <CurrentNavSections {...navProps} />
          </Suspense>
        </nav>

      </aside>
    </>
  );
}
