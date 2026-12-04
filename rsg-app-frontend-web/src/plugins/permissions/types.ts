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

export interface PermissionResponseItem {
  id: string;
  permission_id: string;
  guard_id: string;
  guard_name?: string;
  guard_phone?: string | null;
  status: PermissionResponseStatus;
  response_note: string | null;
  responded_at: string | null;
  created_at: string;
}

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
  assigned_by: string | null;
  assigned_at: string | null;
  admin_note: string | null;
  created_at: string;
  guard_name?: string;
  guard_phone?: string | null;
  branch_name?: string | null;
  shift_name?: string | null;
  assigned_guard_name?: string | null;
  assigned_by_name?: string | null;
  responses?: PermissionResponseItem[];
}

export interface AvailableCoverGuard {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  branch_id: string | null;
  branch_name: string | null;
  position: string | null;
  shifts_on_date: Array<{
    shift_id: string;
    shift_name: string;
    start_time: string;
    end_time: string;
  }>;
  has_time_overlap: boolean;
  previous_response: PermissionResponseStatus | null;
}
