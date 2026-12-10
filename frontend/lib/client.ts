// Client portal API (backend/apps/clients). Every call returns only the signed-in client's own data.
// Money amounts are strings with 2 decimals, e.g. "115000.00".

import { api } from "./api";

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
  type: string; // deposit | final | ...
  project: number;
  project_title: string;
  amount: string;
  paid: string;
  balance: string;
  due_date: string | null;
  status: string; // unpaid | pending_verification | paid
  created_at: string;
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

export const getClientDashboard = () => api<ClientDashboard>("/client/dashboard/");

export const getProjects = () => api<ProjectSummary[]>("/client/projects/");
export const getProject = (id: number) => api<ProjectDetail>(`/client/projects/${id}/`);

export const approveDeliverable = (id: number) => api<ClientDeliverable>(`/client/deliverables/${id}/approve/`, { method: "POST" });
export const requestChanges = (id: number, comment: string) =>
  api<ClientDeliverable>(`/client/deliverables/${id}/request-changes/`, { method: "POST", body: { comment } });

export const rateCrew = (assignmentId: number, overall: number) =>
  api<{ assignment_id: number; my_rating: number }>(`/client/assignments/${assignmentId}/rate/`, { method: "POST", body: { overall } });

export const getQuotations = () => api<Quotation[]>("/client/quotations/");
export const respondToQuotation = (id: number, response: "accepted" | "rejected", reason = "") =>
  api<Quotation>(`/client/quotations/${id}/respond/`, { method: "POST", body: { response, reason } });

export const getInvoices = () => api<Invoice[]>("/client/invoices/");

export const sendChat = (message: string, session?: number) =>
  api<ChatSession>("/client/chat/", { method: "POST", body: session ? { message, session } : { message } });
export const getChat = (session: number) => api<ChatSession>(`/client/chat/${session}/`);
export const handOverChat = (session: number) => api<ChatSession>(`/client/chat/${session}/handover/`, { method: "POST" });

export const money = (amount: string | number) => `LKR ${Number(amount).toLocaleString("en-LK", { maximumFractionDigits: 2 })}`;
