import type { CalendarDay } from "@/lib/types/availability";
import { WEEKDAYS, WEEKDAYS_LONG, longDay, monthGrid, monthKey, parse } from "./dates";

type Props = {
  month: string; // any date in the month, YYYY-MM-DD
  days: Map<string, CalendarDay>;
  today: string;
  selected: Set<string>;
  canEdit: boolean;
  onPick: (date: string, extend: boolean) => void;
};

const STATUS_TEXT = { available: "available", unavailable: "marked unavailable", booked: "booked" } as const;

export default function MonthCalendar({ month, days, today, selected, canEdit, onPick }: Props) {
  const grid = monthGrid(month);
  const inMonth = monthKey(month);

  return (
    <table className="w-full table-fixed border-collapse" aria-label="Availability calendar">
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
              const outside = monthKey(date) !== inMonth;
              if (outside || !day) {
                return <td key={date} className="p-0.5"><div className="h-20 rounded-md sm:h-24" aria-hidden="true" /></td>;
              }
              const isSelected = selected.has(date);
              const editable = canEdit && !day.past;
              const booking = day.bookings[0];
              const label = `${longDay(date)}, ${STATUS_TEXT[day.status]}${booking ? `: ${booking.role_title} on ${booking.project_title}` : ""}${isSelected ? ", selected" : ""}`;
              const tone =
                day.status === "booked"
                  ? "border-gold bg-gold/20"
                  : day.status === "unavailable"
                    ? "border-burgundy/30 bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(112,21,18,0.08)_6px_12px)]"
                    : "border-line bg-white";
              return (
                <td key={date} className="p-0.5">
                  <button
                    type="button"
                    onClick={(e) => editable && onPick(date, e.shiftKey)}
                    aria-pressed={editable ? isSelected : undefined}
                    aria-disabled={!editable || undefined}
                    aria-label={label}
                    title={booking ? `${booking.role_title}, ${booking.project_title}` : undefined}
                    className={`relative flex h-20 w-full flex-col items-start rounded-md border p-1.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy sm:h-24 sm:p-2 ${tone} ${
                      day.past ? "opacity-45" : editable ? "hover:border-burgundy" : "cursor-default"
                    } ${isSelected ? "ring-2 ring-burgundy ring-offset-1" : ""}`}
                  >
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-sm ${
                        date === today ? "bg-burgundy font-bold text-white" : "font-semibold"
                      }`}
                    >
                      {parse(date).getDate()}
                    </span>
                    {day.status === "booked" && booking && (
                      <span className="mt-auto line-clamp-2 w-full text-[11px] font-semibold leading-tight text-charcoal">
                        {booking.role_title}
                      </span>
                    )}
                    {day.status === "unavailable" && (
                      <span className="mt-auto text-[11px] font-semibold text-burgundy">Off</span>
                    )}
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
