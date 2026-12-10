import type { QuotationStatus } from "@/lib/types/quotation";

const STYLE: Record<QuotationStatus | "expired", string> = {
  draft: "border border-line bg-white text-charcoal",
  pending_approval: "border border-gold bg-gold/15 text-charcoal",
  sent: "bg-peach text-charcoal",
  accepted: "bg-burgundy text-white",
  rejected: "border border-burgundy bg-white text-burgundy",
  superseded: "border border-line bg-ivory text-muted",
  expired: "border border-burgundy/40 bg-ivory text-burgundy",
};

/** The quotation's status. A sent quotation past its valid-until date shows as "Expired". */
export default function QuotePill({ status, label, expired = false }: { status: QuotationStatus; label: string; expired?: boolean }) {
  const key = expired ? "expired" : status;
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLE[key]}`}>
      {expired ? "Sent, expired" : status === "superseded" ? "Replaced" : label}
    </span>
  );
}
