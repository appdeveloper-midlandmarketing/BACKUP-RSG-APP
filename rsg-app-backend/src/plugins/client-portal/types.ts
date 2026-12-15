export interface ClientAuthPayload {
  sub: string; // client id
  email: string;
  role: 'client';
  type: 'client_access';
}

export interface ClientRefreshPayload {
  sub: string;
  tokenId: string;
  type: 'client_refresh';
}

export interface ClientSession {
  id: string;
  name: string;
  code: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string | null;
  contact_photo?: string | null;
  status: string;
  portal_access: boolean;
}

export type ClientRequestType = 'comment' | 'action_request';
export type ClientRequestStatus = 'open' | 'in_progress' | 'done';

export interface ClientRequestItem {
  id: string;
  client_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  incident_id: string | null;
  incident_number?: string | null;
  type: ClientRequestType;
  title: string;
  message: string;
  status: ClientRequestStatus;
  reply: string | null;
  replied_by: string | null;
  replied_by_name?: string | null;
  replied_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ClientAccessLogAction =
  | 'LOGIN'
  | 'REPORT_DOWNLOAD_PDF'
  | 'REPORT_DOWNLOAD_EXCEL'
  | 'INCIDENT_PDF_DOWNLOAD';

export interface ClientAccessLogItem {
  id: string;
  client_id: string;
  action: ClientAccessLogAction;
  ip_address: string | null;
  user_agent: string | null;
  details: any | null;
  created_at: string;
}

export interface OnDutyGuardItem {
  name: string;
  shift: string;
  clock_in_time: string;
}

export interface ClientBranchItem {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  radius_m: number;
  timezone: string;
  is_active: boolean;
  on_duty_guards: OnDutyGuardItem[];
}

export interface ClientBranchDailyHours {
  branch_id: string;
  branch_name: string;
  date: string; // YYYY-MM-DD
  approved_hours: number;
  pending_approval_hours: number;
}

export interface ClientBranchHoursTotal {
  branch_id: string;
  branch_name: string;
  approved_hours: number;
  pending_approval_hours: number;
}

export interface ClientOpenExceptionItem {
  id: string;
  branch_id: string | null;
  branch_name: string | null;
  type: string;
  severity: string;
  status: string;
  message: string;
  created_at: string;
}

export interface ClientDashboardData {
  guards_on_duty_count: number;
  hours_delivered_today: number;
  pending_approval_hours_today: number;
  hours_delivered_this_month: number;
  pending_approval_hours_this_month: number;
  patrol_completion_pct: number;
  open_exceptions_count: number;
  open_exceptions?: ClientOpenExceptionItem[];
  incidents_this_month_count?: number;
  branches_count: number;
  client_name: string;
  client_code: string;
  branch_totals?: ClientBranchHoursTotal[];
  branch_daily_hours?: ClientBranchDailyHours[];
}

export interface ClientAttendanceSummaryItem {
  id: string;
  branch_id: string;
  branch_name: string;
  work_date: string;
  guard_name: string;
  shift_name: string;
  clock_in_time: string;
  clock_out_time: string | null;
  check_in_count?: number;
  check_out_count?: number;
  total_hours: number;
  status: string;
}

export interface ClientPatrolLogItem {
  id: string;
  branch_id: string;
  branch_name: string;
  checkpoint_name: string;
  guard_name: string;
  scan_time: string;
  verification_status: 'verified' | 'unverified';
}

export interface ClientIncidentPhoto {
  id: string;
  file_url: string;
  file_name: string;
  file_type: string;
}

export interface ClientApprovedIncidentItem {
  id: string;
  incident_number: string;
  category_name: string;
  severity: string;
  status?: string;
  title: string;
  description: string;
  location_name: string;
  lat?: number | null;
  lng?: number | null;
  time_of_event: string;
  actions_taken: string;
  witnesses: string | null;
  branch_id: string;
  branch_name: string;
  guard_name: string;
  approved_at: string | null;
  approved_by_name: string | null;
  approval_notes?: string | null;
  photos: ClientIncidentPhoto[];
}
