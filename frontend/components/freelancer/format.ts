export function formatLkr(n: number): string {
  return "LKR " + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatDate(iso: string | null, withYear = false): string {
  if (!iso) return "Date to be confirmed";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "Asia/Colombo",
  });
}

/** "Wedding, 21 Nov" — the parts of a role a freelancer may see before being hired. */
export function roleSummary(role: { project_type: string | null; shoot_date: string | null }, withYear = false): string {
  return [role.project_type, formatDate(role.shoot_date, withYear)].filter(Boolean).join(", ");
}
