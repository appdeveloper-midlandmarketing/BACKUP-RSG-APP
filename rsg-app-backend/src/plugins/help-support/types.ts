export type HelpSupportRequestType = 'login_unlock' | 'checkin_unlock' | 'general';

export type HelpSupportStatus = 'pending' | 'in_progress' | 'resolved' | 'rejected';

export interface HelpSupportRequestRecord {
  id: string;
  request_number: string;
  request_type: HelpSupportRequestType;
  user_id: string | null;
  email: string | null;
  employee_name: string | null;
  branch_id: string | null;
  branch_name?: string | null;
  attendance_id: string | null;
  shift_id: string | null;
  reason: string;
  status: HelpSupportStatus;
  admin_notes: string | null;
  resolved_by: string | null;
  resolved_by_name?: string | null;
  resolved_at: Date | string | null;
  request_id: string | null;
  is_user_locked?: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}
