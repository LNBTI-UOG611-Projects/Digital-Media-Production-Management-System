// Calendar dates as "YYYY-MM-DD" strings, worked out without time zones.

export function parse(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(isoDate: string, n: number): string {
  const d = parse(isoDate);
  d.setDate(d.getDate() + n);
  return iso(d);
}

export function addMonths(isoDate: string, n: number): string {
  const d = parse(isoDate);
  return iso(new Date(d.getFullYear(), d.getMonth() + n, 1));
}

export function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/** Monday-first weekday: 0 = Monday … 6 = Sunday. */
export function weekday(isoDate: string): number {
  return (parse(isoDate).getDay() + 6) % 7;
}

/** The 6-week grid (Monday first) that shows the month containing isoDate. */
export function monthGrid(isoDate: string): string[] {
  const first = parse(isoDate.slice(0, 8) + "01");
  const start = addDays(iso(first), -weekday(iso(first)));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function longDay(isoDate: string): string {
  return parse(isoDate).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

export function monthTitle(isoDate: string): string {
  return parse(isoDate).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WEEKDAYS_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
