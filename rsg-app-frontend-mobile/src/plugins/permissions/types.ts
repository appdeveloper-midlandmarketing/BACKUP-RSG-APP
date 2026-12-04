export type PermissionDurationType = 'hourly' | 'half_day';
export type HalfDayPeriod = 'first_half' | 'second_half';
export type PermissionStatus =
  | 'pending_guard'
  | 'needs_admin'
  | 'assigned'
  | 'resolved'
  | 'rejected'
  | 'cancelled';
export type PermissionResponseStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export interface PermissionRequest {
  id: string;
  request_number: string;
  user_id: string;
  branch_id: string | null;
  shift_id: string | null;
  duration_type: PermissionDurationType;
  permission_date: string;
  start_time: string;
  end_time: string;
  hours: number;
  half_day_period: HalfDayPeriod | null;
  reason: string;
  status: PermissionStatus;
  assigned_guard_id: string | null;
  assignment_source: 'guard_accepted' | 'admin_assigned' | null;
  admin_note: string | null;
  created_at: string;
  guard_name?: string;
  branch_name?: string | null;
  shift_name?: string | null;
  assigned_guard_name?: string | null;
  my_response_status?: PermissionResponseStatus | null;
  my_response_note?: string | null;
}

export interface CreatePermissionInput {
  duration_type: PermissionDurationType;
  permission_date: string;
  start_time: string;
  end_time: string;
  hours?: number;
  half_day_period?: HalfDayPeriod | null;
  reason: string;
  request_id: string;
}
