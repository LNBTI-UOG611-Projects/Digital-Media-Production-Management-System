// Shapes for GET /api/owner/projects/ and /api/owner/projects/{id}/.
// Keep in step with backend/apps/projects/owner_costing.py. Money is a number in LKR.

export type ProjectStage =
  | "enquiry" | "quoted" | "confirmed" | "pre_production" | "production"
  | "post_production" | "review" | "delivered" | "paid" | "closed";

/** loss: cost above revenue. thin: margin under 20%. no_costs: nothing recorded yet. */
export type ProjectHealth = "loss" | "thin" | "healthy" | "no_costs";

export interface CostedProject {
  id: number;
  title: string;
  client: string;
  client_id: number;
  stage: ProjectStage;
  stage_label: string;
  stage_index: number;
  is_large: boolean;
  start_date: string | null;
  end_date: string | null;
  quotation: { id: number; version: number } | null;
  revenue: number;
  quoted: number;
  invoiced: number;
  received: number;
  outstanding: number;
  to_invoice: number;
  expenses: number;
  crew_billed: number;
  crew_paid: number;
  crew_budget: number;
  cost: number;
  profit: number;
  margin: number | null;
  forecast_cost: number;
  forecast_profit: number;
  health: ProjectHealth;
  over_budget: boolean;
  overdue_invoices: number;
}

export interface CostedProjectDetail extends CostedProject {
  cost_breakdown: { key: string; label: string; amount: number }[];
  expense_list: { id: number; category: string; category_label: string; amount: number; created_at: string }[];
  crew: { id: number; person: string; role: string; amount: number; status: string; paid: number | null; paid_on: string | null }[];
  roles: { id: number; role: string; rate: number | null; people: string[] }[];
  invoices: {
    id: number; type: string; type_label: string; amount: number; status: string; status_label: string;
    due_date: string | null; received: number; overdue: boolean;
  }[];
  stages: { value: ProjectStage; label: string }[];
  expense_categories: { value: string; label: string }[];
}
