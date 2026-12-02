export type TimesheetStatus = 'open' | 'submitted' | 'approved' | 'locked';
export type CorrectionStatus = 'pending' | 'approved' | 'rejected';

export interface TimesheetDay {
  id: string;
  timesheet_id: string;
  work_date: string;
  shift_id: string | null;
  shift_name: string | null;
  shift_start_time: string | null;
  shift_end_time: string | null;
  planned_hours: number;
  attendance_id: string | null;
  attendance_status: string | null;
  actual_check_in: string | null;
  actual_check_out: string | null;
  actual_check_in_utc: string | null;
  actual_check_out_utc: string | null;
  actual_hours: number;
  regular_hours: number;
  overtime_hours: number;
  break_minutes: number;
  lunch_deduction_minutes: number;
  is_system_generated_checkout: boolean;
  is_missing_checkout: boolean;
  is_leave_day: boolean;
  leave_request_id: string | null;
  leave_type: string | null;
  leave_type_name: string | null;
  leave_is_half_day: boolean;
  leave_half_day_period: string | null;
  is_corrected: boolean;
  correction_id: string | null;
  corrected_check_in: string | null;
  corrected_check_out: string | null;
  notes: string | null;
}

export interface TimesheetCorrection {
  id: string;
  timesheet_id: string;
  timesheet_day_id: string | null;
  user_id: string;
  user_name?: string;
  user_email?: string;
  branch_id: string | null;
  branch_name?: string | null;
  week_start?: string;
  week_end?: string;
  timesheet_status?: TimesheetStatus;
  work_date: string;
  original_check_in: string | null;
  original_check_out: string | null;
  original_actual_hours: number;
  original_overtime_hours: number;
  requested_check_in: string;
  requested_check_out: string;
  requested_break_minutes: number;
  requested_lunch_deduction_minutes: number | null;
  reason: string;
  status: CorrectionStatus;
  manager_note: string | null;
  reviewed_by: string | null;
  reviewer_name?: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TimesheetHistoryEntry {
  id: string;
  timesheet_id: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  action: string;
  previous_status: string | null;
  new_status: string;
  summary: string;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface Timesheet {
  id: string;
  user_id: string;
  user_name?: string;
  user_email?: string;
  branch_id: string | null;
  branch_name?: string | null;
  branch_timezone: string;
  week_start: string;
  week_end: string;
  status: TimesheetStatus;
  total_planned_hours: number;
  total_actual_hours: number;
  total_regular_hours: number;
  total_overtime_hours: number;
  total_break_minutes: number;
  total_lunch_deduction_minutes: number;
  total_leave_days: number;
  system_checkout_count: number;
  missing_checkout_count: number;
  pending_corrections_count?: number;
  submitted_by: string | null;
  submitted_at: string | null;
  approved_by: string | null;
  approved_by_name?: string | null;
  approved_at: string | null;
  locked_by: string | null;
  locked_by_name?: string | null;
  locked_at: string | null;
  unlocked_by: string | null;
  unlocked_at: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
  days?: TimesheetDay[];
  corrections?: TimesheetCorrection[];
  history?: TimesheetHistoryEntry[];
}

export interface TimesheetsListResponse {
  week_start: string;
  week_end: string;
  timesheets: Timesheet[];
  summary: {
    total_count: number;
    open_count: number;
    submitted_count: number;
    approved_count: number;
    locked_count: number;
    total_planned_hours: number;
    total_actual_hours: number;
    total_overtime_hours: number;
    total_leave_days: number;
    total_missing_checkouts: number;
    total_system_checkouts: number;
  };
}

export interface BulkApproveResponse {
  branch_id: string;
  week_start: string;
  week_end: string;
  approved_count: number;
  skipped_count: number;
  approved_ids: string[];
  skipped: Array<{ timesheet_id: string; user_id: string; user_name: string; reason: string }>;
}
