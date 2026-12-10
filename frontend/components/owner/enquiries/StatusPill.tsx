import type { EnquiryStatus } from "@/lib/types/enquiry";
import { STATUS_STYLE } from "./format";

export default function StatusPill({ status, label }: { status: EnquiryStatus; label: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>
      {label}
    </span>
  );
}
