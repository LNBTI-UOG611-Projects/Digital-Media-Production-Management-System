// Shapes for /api/quotations/. Keep in step with backend/apps/sales/serializers.py (QuotationSerializer).
// Money is a decimal string, e.g. "250000.00".

export type QuotationStatus = "draft" | "pending_approval" | "sent" | "accepted" | "rejected" | "superseded";

export interface QuotationLine {
  id: number;
  kind: "package" | "addon" | "custom";
  package: number | null;
  addon: number | null;
  name: string;
  description: string;
  quantity: number;
  unit_price: string;
  /** quantity × unit price */
  amount: string;
  revision_limit: number | null;
}

/** The enquiry a quotation answers. */
export interface QuoteEnquiry {
  id: number;
  client_name: string;
  service_type: string;
  event_date: string | null;
  budget: string | null;
  status?: string;
  contact_email?: string | null;
}

export interface Quotation {
  id: number;
  enquiry: QuoteEnquiry;
  version: number;
  status: QuotationStatus;
  status_label: string;
  /** Sent, and the valid-until date has passed. */
  is_expired: boolean;
  /** Drafts and quotations awaiting approval can still be changed. */
  can_edit: boolean;
  items: QuotationLine[];
  subtotal: string;
  discount: string;
  discount_percent: number;
  discount_reason: string;
  total: string;
  expiry: string | null;
  notes: string;
  created_by: string | null;
  sent_at: string | null;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuotationWithVersions extends Quotation {
  versions: { id: number; version: number; status: QuotationStatus; status_label: string; total: string; created_at: string }[];
}

/** One line the builder sends: a package, an add-on, or a custom line with a description and unit price. */
export interface QuotationLineInput {
  package?: number;
  addon?: number;
  description?: string;
  unit_price?: string;
  quantity: number;
}

export interface QuotationInput {
  enquiry: number;
  items: QuotationLineInput[];
  discount: string;
  discount_reason: string;
  expiry: string | null;
  notes: string;
}
