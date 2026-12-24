export interface ShiftWelfareSettings {
  shift_id: string;
  enabled: boolean;
  interval_minutes: number;
  created_at: Date;
  updated_at: Date;
}

export type WelfareCheckStatus = 'pending' | 'answered' | 'missed';

export interface WelfareCheck {
  id: string;
  attendance_id: string;
  user_id: string;
  shift_id: string;
  branch_id: string;
  scheduled_time: Date;
  status: WelfareCheckStatus;
  answered_at: Date | null;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  device_time: Date | null;
  server_time: Date;
  reminder_sent: boolean;
  alert_id: string | null;
  request_id: string | null;
  created_at: Date;
  updated_at: Date;
  // Joined fields
  user_name?: string;
  user_email?: string;
  shift_name?: string;
  branch_name?: string;
  branchTimeZone?: string | null;
  alert_status?: string;
  resolution_note?: string;
  resolved_at?: Date;
  resolved_by_name?: string;
}

export interface WelfareAlertResolution {
  id: string;
  alert_id: string;
  resolved_by: string;
  resolution_note: string;
  resolved_at: Date;
}
