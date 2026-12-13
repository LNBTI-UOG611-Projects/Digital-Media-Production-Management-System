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
    <ul className="space-y-1 p-2" aria-label="Enquiries">
      {enquiries.map((e) => {
        const selected = e.id === selectedId;
        const isNew = e.status === "new";
        return (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onSelect(e.id)}
              aria-current={selected ? "true" : undefined}
              className={`flex w-full gap-3 rounded-md border px-3 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                selected ? "border-burgundy/40 bg-peach/30" : "border-transparent hover:bg-ivory"
              }`}
            >
              <span
                aria-hidden="true"
                className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-base ${
                  selected ? "bg-burgundy text-white" : "bg-ivory text-burgundy ring-1 ring-line"
                }`}
              >
                {e.client.name.charAt(0).toUpperCase()}
                {isNew && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-gold" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className={`min-w-0 truncate ${isNew ? "font-bold" : "font-semibold"}`}>{e.client.name}</span>
                  <StatusPill status={e.status} label={e.status_label} />
                </span>
                <span className="mt-0.5 block truncate text-sm">
                  {e.service_type}
                  {e.budget && <span className="text-muted"> · {formatLkr(Number(e.budget))}</span>}
                </span>
                <span className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays size={13} aria-hidden="true" />
                    <span className="sr-only">Event date</span>
                    {formatDay(e.event_date)}
                  </span>
                  <span className="whitespace-nowrap">#{e.id} · {ago(e.created_at)}</span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
