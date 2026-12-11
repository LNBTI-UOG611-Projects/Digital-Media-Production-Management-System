// Shapes for /api/freelancer/availability/. Keep in step with backend/apps/freelancers/availability.py.

export type DayStatus = "available" | "unavailable" | "booked";

export interface Booking {
  assignment_id: number;
  role_title: string;
  project_title: string;
  status: string;
  from_time: string;
  to_time: string;
}

export interface CalendarDay {
  date: string; // YYYY-MM-DD
  status: DayStatus;
  /** The freelancer marked this day unavailable (it may also be booked). */
  marked_unavailable: boolean;
  past: boolean;
  bookings: Booking[];
}

export interface AvailabilityCalendar {
  from: string;
  to: string;
  today: string;
  can_edit: boolean;
  max_ahead_days: number;
  days: CalendarDay[];
}
