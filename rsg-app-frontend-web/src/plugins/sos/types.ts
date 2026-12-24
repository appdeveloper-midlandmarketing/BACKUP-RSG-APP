export type SosStatus = 'active' | 'acknowledged' | 'resolved';

export type SosHistoryAction =
  | 'TRIGGERED'
  | 'GUARD_MARKED_SAFE'
  | 'GUARD_MARKED_FALSE_ALARM'
  | 'ACKNOWLEDGED'
  | 'RESOLVED'
  | 'NOTE_ADDED';

export interface SosHistoryItem {
  id: string;
  sos_id: string;
  action: SosHistoryAction;
  performed_by: string;
  performed_by_name?: string;
  role: string;
  note: string | null;
  details?: any;
  created_at: string;
}

export interface SosAlert {
  id: string;
  user_id: string;
  shift_id: string | null;
  branch_id: string;
  alert_id: string | null;
  device_time: string;
  server_time: string;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  status: SosStatus;
  guard_note: string | null;
  guard_status_updated_at: string | null;
  request_id: string | null;
  created_at: string;
  updated_at: string;

  // Joined fields
  user_name?: string;
  user_email?: string;
  user_phone?: string;
  user_photo_url?: string;
  shift_name?: string;
  branch_name?: string;
  branch_timezone?: string | null;
  branchTimeZone?: string | null;
  branch_address?: string;
  branch_lat?: number;
  branch_lng?: number;
  history?: SosHistoryItem[];
}

export interface SosActiveSummary {
  activeCount: number;
  unacknowledgedCount: number;
  activeAlerts: SosAlert[];
}

export interface SosFilters {
  branch_id?: string;
  status?: string;
  start_date?: string;
  end_date?: string;
  page?: number;
  limit?: number;
}
