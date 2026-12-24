export interface ActiveWelfareCheck {
  id: string;
  attendance_id: string;
  shift_id: string;
  shift_name: string;
  branch_id: string;
  branch_name: string;
  branchTimeZone?: string | null;
  branch_timezone?: string | null;
  scheduled_time: string;
  remaining_seconds: number;
  status: 'pending' | 'answered' | 'missed';
}

export interface ShiftWelfareSettings {
  shift_id: string;
  enabled: boolean;
  interval_minutes: number;
}

export interface PendingWelfareResponse {
  requestId: string;
  checkId: string;
  status: 'I AM SAFE';
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  device_time: string; // real time of tap (ISO string)
  recorded_display_time: string; // e.g. "21:30"
}
