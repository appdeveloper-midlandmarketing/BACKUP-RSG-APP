export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type HalfDayPeriod = 'morning' | 'afternoon';

export interface LeaveType {
  id: string;
  key?: string;
  name: string; // e.g. annual, casual, medical, unpaid
  label: string;
  description?: string | null;
  needs_balance: boolean;
  attachment_allowed: boolean;
  minimum_notice_days: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface LeaveBalance {
  id: string;
  user_id: string;
  user_name?: string;
  leave_type_id: string;
  leave_type_name?: string;
  leave_type_label?: string;
  year: number;
  entitlement_days: number;
  used_days: number;
  pending_days: number;
  remaining_days: number;
  created_at: string;
  updated_at: string;
}

export interface ClashingShiftInfo {
  assignment_id: string;
  shift_id: string;
  shift_name: string;
  branch_id: string;
  branch_name: string;
  start_time: string;
  end_time: string;
  date: string; // YYYY-MM-DD
}

export interface LeaveRequest {
  id: string;
  request_number: string;
  user_id: string;
  user_name?: string;
  branch_id?: string | null;
  branch_name?: string | null;
  leave_type_id: string;
  leave_type_name?: string;
  leave_type_label?: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  is_half_day: boolean;
  half_day_period?: HalfDayPeriod | null;
  days_count: number;
  reason?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_size?: number | null;
  status: LeaveStatus;
  manager_note?: string | null;
  reviewed_by?: string | null;
  reviewer_name?: string | null;
  reviewed_at?: string | null;
  added_by_manager: boolean;
  clashing_shifts?: ClashingShiftInfo[];
  request_id?: string | null;
  created_at: string;
  updated_at: string;
  audit_logs?: LeaveAuditLog[];
}

export interface LeaveAuditLog {
  id: string;
  leave_request_id: string;
  user_id: string;
  user_name?: string;
  action: string;
  note?: string | null;
  previous_status?: string | null;
  new_status: string;
  created_at: string;
}

export interface LeaveCalendarEntry {
  id: string;
  request_number: string;
  user_id: string;
  user_name: string;
  branch_id: string;
  branch_name: string;
  leave_type: string;
  leave_type_label: string;
  start_date: string;
  end_date: string;
  is_half_day: boolean;
  half_day_period?: HalfDayPeriod | null;
  days_count: number;
  status: LeaveStatus;
}
