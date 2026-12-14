// Shapes of the /api/manager/... responses shared by more than one page.
// They mirror backend/apps/manager/*.py. Money and decimal values arrive as strings ("25000.00").

export type Money = string | null;
export type Stage = { value: string; label: string };

/** GET /manager/projects/ -> results[] */
export type ProjectRow = {
  id: number;
  title: string;
  client: string;
  client_type: "individual" | "company";
  stage: string;
  stage_label: string;
  is_large: boolean;
  start_date: string | null;
  end_date: string | null;
  roles_total: number;
  roles_filled: number;
};

export type RoleAssignment = {
  id: number;
  user_id: number;
  name: string;
  user_role: string;
  status: string;
  from_time: string;
  to_time: string;
  rate: Money;
  notes: string;
};

export type ProjectRoleRow = {
  id: number;
  role_type: string;
  rate: Money;
  /** How many people the role needs. */
  count: number;
  /** The role's own day (YYYY-MM-DD), or null for the project's dates. */
  date: string | null;
  /** "HH:MM", or null for the default (09:00 / 17:00). */
  start_time: string | null;
  end_time: string | null;
  /** The working window these settings give. */
  from_time: string;
  to_time: string;
  filled: boolean;
  assignments: RoleAssignment[];
  open_role: { id: number; status: string } | null;
};

/** GET /manager/projects/:id/ */
export type ProjectDetailData = Omit<ProjectRow, "roles_total" | "roles_filled"> & {
  client_id: number;
  location: string;
  budget: Money;
  notes: string;
  /** Set when the project was cancelled. */
  cancel_reason: string;
  from_quotation: boolean;
  quotation_id: number | null;
  /** The client's booking or quotation request this project came from. */
  request: { id: number; request_type_label: string; service: string; created_at: string } | null;
  /** Delivered, paid, closed or cancelled: roles, crew and money are read-only. */
  locked: boolean;
  /** Closed or cancelled: nothing can change. */
  archived: boolean;
  stages: Stage[];
  /** -1 when the project is cancelled. */
  stage_index: number;
  next_stage: string | null;
  next_stage_label: string | null;
  blockers: string[];
  roles: ProjectRoleRow[];
  /** Everyone booked on the project, for task assignee pickers. */
  crew: { assignment_id: number; user_id: number; name: string; role_type: string }[];
  tasks: ProjectTask[];
  call_sheets: { id: number; call_time: string; notes: string }[];
  equipment: { id: number; item: string; from_time: string; to_time: string; status: string }[];
  studios: { id: number; studio: string; from_time: string; to_time: string }[];
  invoices: { id: number; type: string; amount: string; status: string; due_date: string | null; paid: string; balance: string }[];
  /** False once the project is paid, closed or cancelled. */
  can_invoice: boolean;
  deliverables: { id: number; name: string; status: string }[];
};

export type ProjectTask = { id: number; title: string; due_date: string | null; status: "todo" | "in_progress" | "done"; assignment_id: number | null; assignee: string | null };

/** GET /manager/projects/clients/ */
export type ClientOptions = {
  results: { id: number; name: string; client_type: "individual" | "company"; contact: string | null; projects: number }[];
  templates: { id: number; name: string }[];
};

/** GET /manager/roles/:id/candidates/ -> results[] */
export type Candidate = {
  user_id: number;
  name: string;
  kind: "employee" | "freelancer";
  score: number;
  skill: string | null;
  skill_level: number | null;
  skill_verified: boolean;
  rating: number | null;
  day_rate: Money;
  tier: string | null;
  available: boolean;
  conflict: boolean;
  blocked: boolean;
  issues: string[];
};

/** GET /manager/roles/:id/candidates/ */
export type CandidatesData = {
  role: { id: number; role_type: string; project: string; is_large: boolean };
  from_time: string;
  to_time: string;
  freelancers_allowed: boolean;
  results: Candidate[];
};

// ---------------------------------------------------------------- clients, quotations, billing

/** GET /manager/clients/ -> results[] */
export type ClientRow = {
  id: number; name: string; client_type: "individual" | "company"; status: "active" | "archived";
  contact: string | null; email: string | null; phone: string | null; contacts: number; projects: number;
};

export type ClientContactRow = {
  id: number; user_id: number; first_name: string; last_name: string; name: string; email: string; phone: string; position: string; can_sign_in: boolean;
};

/** GET /manager/clients/:id/ */
export type ClientDetailData = {
  id: number; name: string; client_type: "individual" | "company"; company_name: string; address: string; loyalty_tier: string;
  status: "active" | "archived"; contacts: ClientContactRow[];
  projects: { id: number; title: string; stage: string; start_date: string | null }[];
  quotations: { id: number; service: string; total: Money; status: string; expiry: string | null }[];
  outstanding: Money;
};

export type PricedLine = { id: number; description: string; quantity: string; unit_price: Money; amount: string; package?: number | null; addon?: number | null };

/** GET /manager/quotations/ -> results[] */
export type QuotationRow = {
  id: number; client_id: number; client: string; service: string; event_date: string | null; version: number; total: string;
  status: "draft" | "sent" | "accepted" | "rejected"; expiry: string | null; expired: boolean; project_id: number | null; created_at: string;
};

/** GET /manager/quotations/:id/ */
export type QuotationDetailData = QuotationRow & {
  items: PricedLine[]; contacts: string[]; enquiry_id: number; sent_at: string | null; responded_at: string | null; notes: string;
};

/** GET /manager/quotations/options/ */
export type QuotationOptions = {
  clients: { id: number; name: string; client_type: string }[];
  packages: { id: number; name: string; price: string }[];
  addons: { id: number; name: string; price: string }[];
};

/** GET /manager/invoices/ -> results[] */
export type InvoiceRow = {
  id: number; number: string; project_id: number; project: string; project_stage: string; client: string; client_id: number;
  type: "deposit" | "final"; amount: string; paid: string; balance: string;
  /** Client payments waiting for the manager's check; they do not count as paid yet. */
  awaiting: string;
  status: "unpaid" | "partially_paid" | "paid" | "cancelled"; due_date: string | null; overdue: boolean; created_at: string;
};

export type PaymentRow = {
  id: number; amount: string; method: string; paid_on: string | null; reference: string; slip_link: string | null;
  /** recorded + verified counts; recorded + not verified is a client payment waiting for the manager's check. */
  status: "recorded" | "void" | "rejected"; verified: boolean; void_reason: string; created_at: string;
};

/** GET /manager/invoices/:id/ */
export type InvoiceDetailData = InvoiceRow & {
  items: PricedLine[]; payments: PaymentRow[]; methods: string[]; can_edit: boolean; can_pay: boolean; can_change_payments: boolean;
};
