// Employee portal API (backend/apps/employees). Every call is for the signed-in employee's own data.

import { api } from "./api";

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

export const getDashboard = () => api<Dashboard>("/employee/dashboard/");

export const getTasks = () => api<Task[]>("/tasks/");
export const setTaskStatus = (id: number, status: TaskStatus) => api<Task>(`/tasks/${id}/`, { method: "PATCH", body: { status } });

export const getSchedule = (from: string, to: string) =>
  api<{ from: string; to: string; results: ScheduleItem[] }>(`/schedule/me/?from=${from}&to=${to}`);
export const getCallSheet = (id: number) => api<CallSheet>(`/call-sheets/${id}/`);
export const checkIn = (assignmentId: number) =>
  api<{ assignment: number; check_in: string; late: boolean }>(`/assignments/${assignmentId}/check-in/`, { method: "POST" });

export const getDeliverables = () => api<Deliverable[]>("/deliverables/");
export const submitVersion = (id: number, body: { proof_link: string; final_link?: string }) =>
  api<DeliverableVersion>(`/deliverables/${id}/versions/`, { method: "POST", body });

export const getLeaveRequests = () => api<LeaveRequest[]>("/leave-requests/");
export const getLeaveBalance = () => api<LeaveBalance>("/leave-requests/balance/");
export const requestLeave = (body: { leave_type: LeaveType; from_date: string; to_date: string; reason: string }) =>
  api<LeaveRequest>("/leave-requests/", { method: "POST", body });

export const getExpenseClaims = () => api<ExpenseClaim[]>("/expense-claims/");
export const submitExpenseClaim = (body: {
  project: number;
  category: string;
  amount: string;
  spent_on: string;
  description: string;
  receipt_link: string;
}) => api<ExpenseClaim>("/expense-claims/", { method: "POST", body });

export const getRatingSummary = () => api<RatingSummary>("/ratings/me/summary/");

// ---- Notifications (shared by every role) -------------------------------------

export type Notification = { id: number; kind: string; title: string; message: string; link: string; is_read: boolean; created_at: string };

export const getNotifications = () => api<{ count: number; results: Notification[] }>("/notifications/?page_size=10");
export const getUnreadCount = () => api<{ unread: number }>("/notifications/unread-count/");
export const markAllRead = () => api<{ updated: number }>("/notifications/read-all/", { method: "POST" });

/** Today's date in the browser's time zone, as YYYY-MM-DD. */
export function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
