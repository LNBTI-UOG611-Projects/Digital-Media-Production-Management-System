// Display helpers every role can use. All times are shown in Sri Lanka time, whatever the browser's time zone.

const TZ = "Asia/Colombo";
const LOCALE = "en-GB";

type When = string | Date | null | undefined;

function toDate(value: When): Date | null {
  if (!value) return null;
  // A plain date ("2026-12-10") means that calendar day, not midnight UTC.
  const d = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+05:30`) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, ...options });
const dayFmt = fmt({ weekday: "short", day: "numeric", month: "short" });
const dayYearFmt = fmt({ day: "numeric", month: "short", year: "numeric" });
const timeFmt = fmt({ hour: "numeric", minute: "2-digit", hour12: true });
const keyFmt = fmt({ year: "numeric", month: "2-digit", day: "2-digit" });

const time = (d: Date) => timeFmt.format(d).replace(/[  ]/g, " ").toLowerCase(); // some browsers use a narrow space before "am"
const sameDay = (a: Date, b: Date) => keyFmt.format(a) === keyFmt.format(b);

/** "Thu 10 Dec" (or "Not set") */
export function fmtDate(value: When): string {
  const d = toDate(value);
  return d ? dayFmt.format(d) : "Not set";
}

/** "10 Dec 2026", for dates that may be in another year (expiry dates and so on). */
export function fmtDateYear(value: When): string {
  const d = toDate(value);
  return d ? dayYearFmt.format(d) : "Not set";
}

/** "Thu 10 Dec, 9:00 am" */
export function fmtDateTime(value: When): string {
  const d = toDate(value);
  return d ? `${dayFmt.format(d)}, ${time(d)}` : "Not set";
}

/** "Thu 10 Dec, 9:00 am to 5:00 pm", or "Thu 10 Dec, 9:00 am to Sat 12 Dec, 5:00 pm" across days. */
export function fmtRange(from: When, to: When): string {
  const a = toDate(from);
  const b = toDate(to);
  if (!a || !b) return a ? fmtDateTime(a) : "Not set";
  return sameDay(a, b) ? `${fmtDateTime(a)} to ${time(b)}` : `${fmtDateTime(a)} to ${fmtDateTime(b)}`;
}

/** "LKR 25,000". The API sends money as strings such as "25000.00". */
export function money(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Not stated";
  const n = Number(value);
  return Number.isFinite(n) ? `LKR ${Math.round(n).toLocaleString("en-US")}` : "Not stated";
}

/** "in_progress" -> "In Progress", "camera SN-001" -> "Camera SN-001". Leaves the rest of each word alone. */
export function titleCase(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/_/g, " ").replace(/(^|\s)(\S)/g, (_, space: string, ch: string) => space + ch.toUpperCase());
}

const inputFmt = fmt({ year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** An API date-time as the value of an <input type="datetime-local">, in Sri Lanka time: "2026-12-10T09:00". */
export function toInputDateTime(value: When): string {
  const d = toDate(value);
  if (!d) return "";
  const p = Object.fromEntries(inputFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** "LKR 25,000.50": money to the cent, for quotations, invoices and payments. */
export function moneyExact(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Not stated";
  const n = Number(value);
  return Number.isFinite(n) ? `LKR ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Not stated";
}

/** "just now", "5 min ago", "3 h ago", "yesterday", then the date ("Thu 10 Dec"). */
export function fmtAgo(value: When, now: number = Date.now()): string {
  const d = toDate(value);
  if (!d) return "";
  const mins = Math.round((now - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  if (mins < 48 * 60) return "yesterday";
  return fmtDate(d);
}
