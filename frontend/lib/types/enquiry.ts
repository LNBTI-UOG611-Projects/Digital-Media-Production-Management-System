// Shapes for /api/enquiries/. Keep in step with backend/apps/sales/serializers.py (EnquirySerializer)
// and EnquiryViewSet.retrieve. Money is a decimal string, e.g. "60000.00".

import type { ServiceType } from "@/lib/types/catalogue";

export type EnquiryStatus = "new" | "in_review" | "info_requested" | "quoted" | "accepted" | "declined";

export interface Enquiry {
  id: number;
  client: { id: number; name: string; type: "individual" | "company"; loyalty_tier: string };
  contact: { name: string; email: string; phone: string; position: string } | null;
  source: string;
  /** What the client asked for from the portal; staff-made enquiries are quotation requests. */
  request_type: "quotation" | "booking" | "inquiry";
  request_type_label: string;
  /** The package and add-ons the client picked, if any. */
  package: { id: number; name: string; base_price: string } | null;
  addons: { id: number; name: string; price: string }[];
  service_type: ServiceType | string;
  event_date: string | null;
  budget: string | null;
  /** What the client asked for, in their words. */
  details: string;
  location: string;
  /** One link per line. */
  reference_links: string;
  status: EnquiryStatus;
  status_label: string;
  /** Seen by the Lova team only. */
  internal_note: string;
  /** The last question sent to the client. */
  info_request: string;
  /** Sent to the client when the enquiry was declined. */
  decline_reason: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  quotation_count: number;
  latest_quotation: { id: number; version: number; status: string; total: string } | null;
  created_at: string;
  updated_at: string;
}

export interface EnquiryDetail extends Enquiry {
  quotations: { id: number; version: number; status: string; total: string; expiry: string | null; created_at: string }[];
  /** Active packages for this service, cheapest first. */
  packages: { id: number; name: string; base_price: string; revision_limit: number; within_budget: boolean }[];
  /** Projects that are running on the event date. */
  same_day_projects: { id: number; title: string; stage: string }[];
  /** How many other enquiries this client has made. */
  other_enquiries: number;
  history: { at: string; by: string; action: string }[];
}
