"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu, X } from "lucide-react";
import type { NavItem } from "@/lib/types/nav";
import { icons, FallbackIcon } from "./icons";

type Props = {
  items: NavItem[];
  logo?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
};

function Item({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const pathname = usePathname();
  const Icon = icons[item.icon ?? ""] ?? FallbackIcon;
  const children = item.children ?? [];

  const isRoot = item.path.split("/").length <= 2; // "/owner", "/freelancer"
  const active = isRoot
    ? pathname === item.path
    : pathname === item.path || pathname.startsWith(item.path + "/");

  const [open, setOpen] = useState(children.some((c) => pathname.startsWith(c.path)));

  const base =
    "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors";
  const idle = "text-ivory/80 hover:bg-wine hover:text-ivory";
  const current = "bg-peach font-medium text-charcoal";

  if (children.length === 0) {
    return (
      <li>
        <Link
          href={item.path}
          title={collapsed ? item.label : undefined}
          className={`${base} ${active ? current : idle}`}
        >
          <Icon size={18} className="shrink-0" />
          {!collapsed && <span>{item.label}</span>}
        </Link>
      </li>
    );
  }

  return (
    <li>
      <button onClick={() => setOpen((o) => !o)} className={`${base} ${idle}`}>
        <Icon size={18} className="shrink-0" />
        {!collapsed && (
          <>
            <span>{item.label}</span>
            <ChevronRight
              size={16}
              className={`ml-auto transition-transform ${open ? "rotate-90" : ""}`}
            />
          </>
        )}
      </button>
      {open && !collapsed && (
        <ul className="ml-4 mt-1 space-y-1 border-l border-wine pl-2">
          {children.map((c) => (
            <Item key={c.id} item={c} collapsed={false} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function Sidebar({ items, logo, footer, className = "" }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setMobileOpen(true)}
        className="fixed left-3 top-3 z-40 rounded-md bg-burgundy p-2 text-ivory md:hidden"
        aria-label="Open menu"
      >
        <Menu size={20} />
      </button>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-charcoal/50 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-burgundy text-ivory transition-all duration-200
          md:sticky md:top-0 md:h-screen md:translate-x-0
          ${mobileOpen ? "translate-x-0" : "-translate-x-full"}
          ${collapsed ? "md:w-16" : "w-64"} ${className}`}
      >
        <div className="flex items-center justify-between p-4">
          {!collapsed && logo}
          <button
            onClick={() => (mobileOpen ? setMobileOpen(false) : setCollapsed((c) => !c))}
            className="rounded p-1 hover:bg-wine"
            aria-label="Toggle sidebar"
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        <ul className="flex-1 space-y-1 overflow-y-auto px-2">
          {items.map((item) => (
            <Item key={item.id} item={item} collapsed={collapsed} />
          ))}
        </ul>

        {footer && !collapsed && <div className="border-t border-wine p-4">{footer}</div>}
      </aside>
    </>
  );
}