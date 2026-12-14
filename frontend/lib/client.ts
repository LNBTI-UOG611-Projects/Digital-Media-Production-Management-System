// Client portal API (backend/apps/clients). Every call returns only the signed-in client's own data.
// Money amounts are strings with 2 decimals, e.g. "115000.00".

import { apiGet, apiPost } from "./apiClient";

export const PROJECT_STAGES = [
  "enquiry",
  "quoted",
  "confirmed",
  "pre_production",
  "production",
  "post_production",
  "review",
  "delivered",
  "paid",
  "closed",
] as const;
export type Stage = (typeof PROJECT_STAGES)[number];

export type ProjectSummary = { id: number; title: string; stage: Stage; start_date: string | null; end_date: string | null; package: string | null };

export type ClientDeliverable = {
  id: number;
  name: string;
  type: string;
  status: string; // draft | in_review | changes_requested | approved | ...
  latest_version: { version_no: number; proof_link: string; final_link: string | null; created_at: string } | null;
  revisions_used: number;
  can_respond: boolean;
};

export type CrewMember = { assignment_id: number; name: string; role_type: string; my_rating: number | null };

export type ProjectDetail = ProjectSummary & {
  revision_limit: number;
  deliverables: ClientDeliverable[];
  crew: CrewMember[];
  updates: { id: number; body: string; author: string; created_at: string }[];
  can_rate: boolean;
};

export type Quotation = {
  id: number;
  version: number;
  status: "sent" | "accepted" | "rejected";
  expiry: string | null;
  total: string;
  service_type: string;
  items: { id: number; name: string; kind: "package" | "addon" | "custom"; amount: string }[];
  created_at: string;
};

export type Invoice = {
  id: number;
  type: string; // deposit | final
  project: number;
  project_title: string;
  amount: string;
  paid: string; // confirmed payments less refunds
  balance: string; // amount - paid
  pending: string; // bank slips sent but not checked yet
  payable: string; // what can still be paid now: balance - pending
  can_pay: boolean;
  due_date: string | null;
  status: string; // unpaid | partially_paid | paid | cancelled
  created_at: string;
};

export type InvoicePayment = {
  id: number;
  amount: string;
  method: string; // online | bank_transfer | cash | card | cheque
  paid_on: string | null;
  reference: string;
  slip_link: string;
  state: "confirmed" | "awaiting_confirmation" | "rejected";
  note: string; // why a slip was rejected
  refunded: string | null;
  created_at: string;
};

export type InvoiceDetail = Invoice & {
  items: { id: number; description: string; quantity: string; unit_price: string; amount: string }[];
  payments: InvoicePayment[];
  bill_to: { name: string; address: string };
};

export type PaymentOptions = {
  card: { available: boolean; test_mode: boolean; test_cards: { success: string; declined: string } };
  bank: { account_name: string; bank: string; branch: string; account_number: string };
};

export type ClientDashboard = {
  client_name: string;
  active_projects: ProjectSummary[];
  to_review: { deliverable_id: number; name: string; project_id: number; project_title: string }[];
  open_quotations: { id: number; version: number; service_type: string; total: string; expiry: string | null }[];
  unpaid_invoices: Invoice[];
  amount_due: string;
  updates: { id: number; project_id: number; project_title: string; body: string; author: string; created_at: string }[];
};

export type ChatMessage = { id: number; sender: "client" | "bot" | "staff" | string; text: string; created_at: string };
export type ChatSession = { session: number; handed_off: boolean; messages: ChatMessage[] };

export const getClientDashboard = () => apiGet<ClientDashboard>("/client/dashboard/");

export const getProjects = () => apiGet<ProjectSummary[]>("/client/projects/");
export const getProject = (id: number) => apiGet<ProjectDetail>(`/client/projects/${id}/`);

export const approveDeliverable = (id: number) => apiPost<ClientDeliverable>(`/client/deliverables/${id}/approve/`);
export const requestChanges = (id: number, comment: string) =>
  apiPost<ClientDeliverable>(`/client/deliverables/${id}/request-changes/`, { comment });

export const rateCrew = (assignmentId: number, overall: number) =>
  apiPost<{ assignment_id: number; my_rating: number }>(`/client/assignments/${assignmentId}/rate/`, { overall });

export const getQuotations = () => apiGet<Quotation[]>("/client/quotations/");
export const respondToQuotation = (id: number, response: "accepted" | "rejected", reason = "") =>
  apiPost<Quotation>(`/client/quotations/${id}/respond/`, { response, reason });

export type RequestType = "quotation" | "booking" | "inquiry";
/** Send a booking, quotation request or question. The owner and managers are asked to accept or decline it. */
export const sendRequest = (body: {
  request_type: RequestType;
  service_type: string;
  package?: number;
  addons?: number[];
  title?: string;
  brief?: string;
  audience?: string;
  tone?: string;
  languages?: string;
  event_date?: string | null;
  budget?: string | null;
  reference_links?: string;
  message?: string;
}) => apiPost<{ id: number; request_type: RequestType; status: string }>("/client/enquiries/", body);

export const getInvoices = () => apiGet<Invoice[]>("/client/invoices/");
export const getInvoice = (id: number) => apiGet<InvoiceDetail>(`/client/invoices/${id}/`);
export const getPaymentOptions = () => apiGet<PaymentOptions>("/client/invoices/payment-options/");
/** Card payment, test mode only: the card details go to the API once and are never stored. */
export const payByCard = (id: number, body: { amount: string; card_name: string; card_number: string; expiry: string; cvc: string }) =>
  apiPost<{ payment: number; reference: string; confirmed: boolean; invoice: InvoiceDetail }>(`/client/invoices/${id}/pay/`, body);
export const sendSlip = (id: number, body: { amount: string; paid_on: string; reference: string; slip_link: string }) =>
  apiPost<{ payment: number; invoice: InvoiceDetail }>(`/client/invoices/${id}/slips/`, body);

export const sendChat = (message: string, session?: number) =>
  apiPost<ChatSession>("/client/chat/", session ? { message, session } : { message });
export const getChat = (session: number) => apiGet<ChatSession>(`/client/chat/${session}/`);
export const handOverChat = (session: number) => apiPost<ChatSession>(`/client/chat/${session}/handover/`);

export const money = (amount: string | number) => `LKR ${Number(amount).toLocaleString("en-LK", { maximumFractionDigits: 2 })}`;
