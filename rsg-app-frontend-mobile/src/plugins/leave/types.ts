export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type HalfDayPeriod = 'morning' | 'afternoon';

export interface LeaveTypeBalance {
  year: number;
  entitlement_days: number;
  used_days: number;
  pending_days: number;
  remaining_days: number;
}

export interface LeaveType {
  id: string;
  key?: string;
  name: string; // identifier key e.g. 'annual', 'casual'
  label: string; // display name e.g. 'Annual Leave'
  description?: string | null;
  needs_balance: boolean;
  attachment_allowed: boolean;
  minimum_notice_days: number;
  min_notice_days?: number;
  default_days_per_year?: number;
  balance?: LeaveTypeBalance;
  is_active?: boolean;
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
}

export interface LeaveDayEntry {
  id: string;
  leave_type: string;
  leave_type_name: string;
  start_date: string;
  end_date: string;
  is_half_day: boolean;
  status: LeaveStatus;
  dates: string[];
}

export interface LocalLeaveAttachment {
  uri: string;
  name: string;
  type: string;
  size?: number;
}

export interface LeavePendingUpload {
  id: string;
  request_id: string;
  leave_type_id: string;
  leave_type_label?: string;
  start_date: string;
  end_date: string;
  is_half_day: boolean;
  half_day_period?: HalfDayPeriod | null;
  days_count: number;
  reason?: string | null;
  attachment?: LocalLeaveAttachment | null;
  created_at: string;
  retry_count: number;
  last_error?: string | null;
  last_error_status?: number | null;
  needs_attention?: boolean;
  is_syncing?: boolean;
  upload_progress?: number;
}
