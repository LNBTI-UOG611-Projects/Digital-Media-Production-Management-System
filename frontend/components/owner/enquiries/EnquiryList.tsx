import { CalendarDays } from "lucide-react";
import { formatLkr } from "@/components/owner/format";
import type { Enquiry } from "@/lib/types/enquiry";
import { ago, formatDay } from "./format";
import StatusPill from "./StatusPill";

type Props = {
  enquiries: Enquiry[];
  selectedId: number | null;
  onSelect: (id: number) => void;
};

/** The enquiries on the left of the review page. The selected one is shown on the right. */
export default function EnquiryList({ enquiries, selectedId, onSelect }: Props) {
  return (
    <ul className="divide-y divide-line" aria-label="Enquiries">
      {enquiries.map((e) => {
        const selected = e.id === selectedId;
        return (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onSelect(e.id)}
              aria-current={selected ? "true" : undefined}
              className={`block w-full border-l-4 px-4 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-burgundy ${
                selected ? "border-l-burgundy bg-ivory" : "border-l-transparent hover:bg-ivory/60"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <p className={`min-w-0 truncate ${e.status === "new" ? "font-bold" : "font-semibold"}`}>
                  {e.client.name}
                </p>
                <StatusPill status={e.status} label={e.status_label} />
              </div>
              <p className="mt-0.5 text-sm text-charcoal">
                {e.request_type === "booking" && <span className="mr-1.5 rounded-full bg-burgundy px-1.5 py-0.5 text-[11px] font-semibold text-white">Booking</span>}
                {e.request_type === "inquiry" && <span className="mr-1.5 rounded-full bg-peach px-1.5 py-0.5 text-[11px] font-semibold">Question</span>}
                {e.service_type}
                {e.budget && <span className="text-muted"> · {formatLkr(Number(e.budget))}</span>}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                <span className="inline-flex items-center gap-1">
                  <CalendarDays size={13} aria-hidden="true" />
                  <span className="sr-only">Event date</span>
                  {formatDay(e.event_date)}
                </span>
                <span>#{e.id} · received {ago(e.created_at)}</span>
              </p>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
