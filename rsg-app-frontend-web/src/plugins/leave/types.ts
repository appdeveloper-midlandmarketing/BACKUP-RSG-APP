export interface LeaveType {
  id: string;
  name: string;
  label: string;
  description?: string | null;
  needs_balance: boolean;
  attachment_allowed: boolean;
  minimum_notice_days: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface LeaveBalance {
  id: string;
  user_id: string;
  leave_type_id: string;
  year: number;
  entitlement_days: number;
  used_days: number;
  pending_days: number;
  remaining_days: number;
  leave_type_name?: string;
  leave_type_label?: string;
  user_name?: string;
  user_email?: string;
  branch_name?: string;
}

export interface ClashingShiftInfo {
  assignment_id: string;
  shift_id: string;
  shift_name: string;
  branch_id: string;
  branch_name: string;
  start_time: string;
  end_time: string;
  date: string;
}

export interface AvailableGuard {
  id: string;
  name: string;
  email: string;
  branch_id?: string | null;
  position?: string | null;
}

export interface ShiftReplacementInput {
  assignment_id: string;
  shift_id: string;
  date: string;
  replacement_user_id: string;
}

export interface LeaveAuditLog {
  id: string;
  leave_request_id: string;
  action: string;
  user_id?: string;
  user_name?: string;
  note?: string | null;
  previous_status?: string | null;
  new_status?: string | null;
  performed_by_id?: string;
  performed_by_name?: string;
  from_status?: string | null;
  to_status?: string | null;
  notes?: string | null;
  metadata?: any;
  created_at: string;
}

export interface LeaveRequest {
  id: string;
  request_id?: string | null;
  user_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  is_half_day: boolean;
  half_day_period?: 'morning' | 'afternoon' | null;
  days_count: number;
  reason?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  manager_note?: string | null;
  actioned_by_id?: string | null;
  actioned_at?: string | null;
  added_by_manager: boolean;
  created_by_id: string;
  created_at: string;
  updated_at: string;
  user_name?: string;
  user_email?: string;
  user_photo?: string | null;
  branch_id?: string;
  branch_name?: string;
  leave_type_name?: string;
  leave_type_label?: string;
  actioned_by_name?: string | null;
  clashing_shifts?: ClashingShiftInfo[];
  audit_logs?: LeaveAuditLog[];
}

export interface LeaveCalendarEntry {
  id: string;
  user_id: string;
  user_name: string;
  branch_id: string;
  branch_name?: string;
  leave_type_name: string;
  leave_type_label: string;
  start_date: string;
  end_date: string;
  is_half_day: boolean;
  days_count: number;
  status: string;
}

export interface LeaveRequestsFilter {
  status?: string;
  branch_id?: string;
  user_id?: string;
  start_date?: string;
  end_date?: string;
  type?: string;
  page?: number;
  limit?: number;
}

export interface CalendarFilter {
  branch_id?: string;
  year?: number;
  month?: number;
  start_date?: string;
  end_date?: string;
}

export interface BalancesFilter {
  branch_id?: string;
  year?: number;
  search?: string;
}
