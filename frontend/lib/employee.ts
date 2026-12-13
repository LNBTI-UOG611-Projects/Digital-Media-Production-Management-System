// Employee portal API (backend/apps/employees). Every call is for the signed-in employee's own data.

import { apiGet, apiPatch, apiPost } from "./apiClient";

export type TaskStatus = "todo" | "in_progress" | "done";
export type Task = {
  id: number;
  title: string;
  status: TaskStatus;
  due_date: string | null;
  project: number;
  project_title: string;
  role_type: string | null;
  updated_at: string;
};

export type ScheduleItem = {
  id: number; // the assignment id (used for check-in)
  project_id: number;
  project_title: string;
  role_type: string;
  status: string;
  from_time: string;
  to_time: string;
  call_sheets: { id: number; call_time: string }[];
  checked_in: boolean;
};

export type CallSheet = {
  id: number;
  project: number;
  project_title: string;
  call_time: string;
  notes: string;
  crew: { name: string; role_type: string; phone: string; from_time: string; to_time: string }[];
};

export type DeliverableVersion = {
  id: number;
  version_no: number;
  proof_link: string;
  final_link: string | null;
  visibility: string;
  link_status: string;
  submitted_by_name: string;
  created_at: string;
};

export type Deliverable = {
  id: number;
  name: string;
  type: string;
  status: string;
  project: number;
  project_title: string;
  version_count: number;
  latest_version: DeliverableVersion | null;
};

export type LeaveType = "annual" | "sick" | "casual" | "unpaid";
export type LeaveRequest = {
  id: number;
  leave_type: LeaveType;
  from_date: string;
  to_date: string;
  days: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};
export type LeaveBalance = { year: number; allowance: number; used: number; pending: number; remaining: number };

export type ExpenseClaim = {
  id: number;
  project: number;
  project_title: string;
  category: string;
  amount: string; // decimal as text, e.g. "4500.00"
  spent_on: string;
  description: string;
  receipt_link: string;
  status: "pending" | "approved" | "rejected";
  review_note: string;
  reviewed_at: string | null;
  created_at: string;
};

// Averages come back as JSON numbers (the view returns Decimals without a serializer).
export type TimesheetEntry = {
  id: number;
  day: string; // YYYY-MM-DD
  hours: string; // decimal as text, e.g. "7.50"
  created_at: string;
};

export type RatingSummary = {
  composite_score: number | null;
  average_rating: number | null;
  rating_count: number;
  by_rater_type: Record<string, { average: number | null; count: number }>;
  criteria: Record<string, number | null>;
  /** on_time_rate is a percentage; revision_rate is the average number of revision rounds. */
  performance: { on_time_rate: number | null; revision_rate: number | null; objective_score: number | null };
  recent_feedback: { rater_type: string; overall: number; comment: string; project_title: string; created_at: string }[];
};

export type Dashboard = {
  profile: { name: string; job_title: string; manager: string | null };
  today: ScheduleItem[];
  upcoming: ScheduleItem[];
  tasks: { todo: number; in_progress: number; overdue: number; due_soon: Task[] };
  leave_balance: LeaveBalance;
  pending_leave_requests: number;
  pending_expense_claims: number;
  unread_notifications: number;
  composite_score: number | null;
};

export const getDashboard = () => apiGet<Dashboard>("/employee/dashboard/");

export const getTasks = () => apiGet<Task[]>("/tasks/");
export const setTaskStatus = (id: number, status: TaskStatus) => apiPatch<Task>(`/tasks/${id}/`, { status });

export const getSchedule = (from: string, to: string) =>
  apiGet<{ from: string; to: string; results: ScheduleItem[] }>(`/schedule/me/?from=${from}&to=${to}`);
export const getCallSheet = (id: number) => apiGet<CallSheet>(`/call-sheets/${id}/`);
export const checkIn = (assignmentId: number) =>
  apiPost<{ assignment: number; check_in: string; late: boolean }>(`/assignments/${assignmentId}/check-in/`);

export const getDeliverables = () => apiGet<Deliverable[]>("/deliverables/");
export const submitVersion = (id: number, body: { proof_link: string; final_link?: string }) =>
  apiPost<DeliverableVersion>(`/deliverables/${id}/versions/`, body);

export const getLeaveRequests = () => apiGet<LeaveRequest[]>("/leave-requests/");
export const getLeaveBalance = () => apiGet<LeaveBalance>("/leave-requests/balance/");
export const requestLeave = (body: { leave_type: LeaveType; from_date: string; to_date: string; reason: string }) =>
  apiPost<LeaveRequest>("/leave-requests/", body);

export const getTimesheets = (from: string, to: string) => apiGet<TimesheetEntry[]>(`/timesheets/?from=${from}&to=${to}`);
export const logHours = (body: { day: string; hours: string }) => apiPost<TimesheetEntry>("/timesheets/", body);

export const getExpenseClaims = () => apiGet<ExpenseClaim[]>("/expense-claims/");
export const submitExpenseClaim = (body: {
  project: number;
  category: string;
  amount: string;
  spent_on: string;
  description: string;
  receipt_link: string;
}) => apiPost<ExpenseClaim>("/expense-claims/", body);

export const getRatingSummary = () => apiGet<RatingSummary>("/ratings/me/summary/");

export { todayISO } from "./dates";
