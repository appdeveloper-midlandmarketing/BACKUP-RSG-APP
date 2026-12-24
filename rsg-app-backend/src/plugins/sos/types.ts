export type SosStatus = 'active' | 'acknowledged' | 'resolved';

export type SosHistoryAction =
  | 'TRIGGERED'
  | 'GUARD_MARKED_SAFE'
  | 'GUARD_MARKED_FALSE_ALARM'
  | 'ACKNOWLEDGED'
  | 'RESOLVED'
  | 'NOTE_ADDED';

export interface SosAlert {
  id: string;
  user_id: string;
  shift_id: string | null;
  branch_id: string;
  alert_id: string | null;
  device_time: Date;
  server_time: Date;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  status: SosStatus;
  guard_note: string | null;
  guard_status_updated_at: Date | null;
  request_id: string | null;
  created_at: Date;
  updated_at: Date;

  // Joined fields
  user_name?: string;
  user_email?: string;
  user_phone?: string;
  user_photo_url?: string;
  shift_name?: string;
  branch_name?: string;
  branch_address?: string;
  branchTimeZone?: string | null;
  branch_lat?: number;
  branch_lng?: number;
  history?: SosHistoryItem[];
}

export interface SosHistoryItem {
  id: string;
  sos_id: string;
  action: SosHistoryAction;
  performed_by: string;
  performed_by_name?: string;
  role: string;
  note: string | null;
  details?: any;
  created_at: Date;
}

export interface SosActiveSummary {
  activeCount: number;
  unacknowledgedCount: number;
  activeAlerts: SosAlert[];
}
