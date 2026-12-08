// lib/navigation.ts
import { cookies } from "next/headers";
import type { NavItem, Role } from "./types/nav";
import { navConfig } from "./nav-config";

export async function getNavigation(role: Role): Promise<NavItem[]> {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) return navConfig[role]; // no backend configured yet

  try {
    const token = (await cookies()).get("access")?.value; // match whatever lib/auth.ts uses
    const res = await fetch(`${apiUrl}/api/navigation/`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    return navConfig[role]; // API down or endpoint missing → still show a menu
  }
}