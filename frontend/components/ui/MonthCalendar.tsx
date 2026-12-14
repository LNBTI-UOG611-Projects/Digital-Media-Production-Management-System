// A month calendar in the same design as the freelancer availability calendar (components/freelancer/availability),
// for any role. Each day gets a tone, a short label and an optional note; clicking a day calls onSelect.
//
//   <MonthCalendar label="Team schedule" month="2026-12-01" today="2026-12-14" days={map} selected={day} onSelect={setDay} />
//
// Days missing from `days` (or outside the month) are drawn as empty space, like the freelancer calendar.

import { WEEKDAYS, WEEKDAYS_LONG, longDay, monthGrid, monthKey, parse } from "@/components/freelancer/availability/dates";

export type DayTone = "plain" | "busy" | "off" | "conflict";

export type CalendarCell = {
  tone: DayTone;
  /** Shown at the bottom of the day, e.g. "3 jobs". */
  label?: string;
  /** A second short line in burgundy, e.g. "1 on leave". */
  note?: string;
  /** What a screen reader hears after the date, e.g. "3 jobs, 1 person on leave". */
  description?: string;
  past?: boolean;
};

export const TONE_CLASS: Record<DayTone, string> = {
  plain: "border-line bg-white",
  busy: "border-gold bg-gold/20",
  off: "border-burgundy/30 bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(112,21,18,0.08)_6px_12px)]",
  conflict: "border-2 border-dashed border-burgundy bg-peach/40",
};

/** The small swatches for a calendar key, matching TONE_CLASS. */
export const KEY_SWATCH: Record<DayTone, string> = {
  plain: "border border-line bg-white",
  busy: "border border-gold bg-gold/20",
  off: "border border-burgundy/30 bg-[repeating-linear-gradient(135deg,transparent_0_3px,rgba(112,21,18,0.2)_3px_6px)]",
  conflict: "border-2 border-dashed border-burgundy bg-peach/40",
};

type Props = {
  label: string;
  /** Any date in the month, YYYY-MM-DD. */
  month: string;
  today: string;
  days: Map<string, CalendarCell>;
  selected?: string | null;
  onSelect?: (date: string) => void;
};

export function MonthCalendar({ label, month, today, days, selected, onSelect }: Props) {
  const grid = monthGrid(month);
  const inMonth = monthKey(month);

  return (
    <table className="w-full table-fixed border-collapse" aria-label={label}>
      <thead>
        <tr>
          {WEEKDAYS.map((w, i) => (
            <th key={w} scope="col" className="pb-2 text-center text-xs font-semibold uppercase tracking-wide text-muted">
              <abbr title={WEEKDAYS_LONG[i]} className="no-underline">{w}</abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: 6 }, (_, week) => (
          <tr key={week}>
            {grid.slice(week * 7, week * 7 + 7).map((date) => {
              const day = days.get(date);
              if (monthKey(date) !== inMonth || !day) {
                return <td key={date} className="p-0.5"><div className="h-20 rounded-md sm:h-24" aria-hidden="true" /></td>;
              }
              const isSelected = selected === date;
              return (
                <td key={date} className="p-0.5">
                  <button
                    type="button"
                    onClick={() => onSelect?.(date)}
                    aria-pressed={onSelect ? isSelected : undefined}
                    aria-label={`${longDay(date)}${day.description ? `, ${day.description}` : ""}${date === today ? ", today" : ""}`}
                    title={day.label}
                    className={`relative flex h-20 w-full flex-col items-start rounded-md border p-1.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy sm:h-24 sm:p-2 ${TONE_CLASS[day.tone]} ${
                      day.past ? "opacity-45" : ""
                    } ${onSelect ? "hover:border-burgundy" : "cursor-default"} ${isSelected ? "ring-2 ring-burgundy ring-offset-1" : ""}`}
                  >
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full text-sm ${date === today ? "bg-burgundy font-bold text-white" : "font-semibold"}`}>
                      {parse(date).getDate()}
                    </span>
                    <span className="mt-auto w-full">
                      {day.label && <span className="line-clamp-2 block text-[11px] font-semibold leading-tight text-charcoal">{day.label}</span>}
                      {day.note && <span className="block truncate text-[11px] font-semibold text-burgundy">{day.note}</span>}
                    </span>
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
