// Public website data: packages and add-ons. No sign-in needed.

export type Package = { id: number; name: string; service_type: string; base_price: string; revision_limit: number };
export type AddOn = { id: number; name: string; price: string };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";

async function getPublic<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}/public/${path}`);
  if (!res.ok) throw new Error(`GET /public/${path} failed with ${res.status}`);
  return res.json();
}

// GET /api/public/packages/ (cheapest first)
export const getPackages = () => getPublic<Package[]>("packages/");

// GET /api/public/addons/ (cheapest first)
export const getAddOns = () => getPublic<AddOn[]>("addons/");

/** "50000.00" -> "LKR 50,000" */
export function formatPrice(amount: string): string {
  return `LKR ${Number(amount).toLocaleString("en-LK", { maximumFractionDigits: 2 })}`;
}
