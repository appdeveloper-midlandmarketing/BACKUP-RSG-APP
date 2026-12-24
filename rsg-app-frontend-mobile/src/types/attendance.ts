export interface CheckInPayload {
  shift_id: string;
  lat: number;
  lng: number;
  accuracy_m: number;
  device_time: string; // ISO string in UTC
  method: 'gps' | 'qr' | 'face' | 'manual';
  request_id: string; // UUID for idempotency
  check_in_photo_url?: string | null;
  liveness_verified?: boolean;
  tz_offset_minutes?: number;
}

export interface CheckOutPayload {
  shift_id: string;
  lat: number;
  lng: number;
  accuracy_m: number;
  device_time: string; // ISO string in UTC
  method: 'gps' | 'qr' | 'face' | 'manual';
  request_id: string; // UUID for idempotency
  check_in_photo_url?: string | null;
  liveness_verified?: boolean;
  tz_offset_minutes?: number;
}

export interface BreakPayload {
  shift_id?: string;
  device_time: string; // ISO string in UTC
  request_id: string; // UUID for idempotency
}

export interface AttendanceRecord {
  id: string;
  shift_id: string;
  user_id: string;
  branch_id?: string;
  date?: string;
  check_in_at?: string | null;
  check_out_at?: string | null;
  check_in_time?: string;
  check_out_time?: string | null;
  check_in_lat?: number | null;
  check_in_lng?: number | null;
  check_in_accuracy?: number;
  check_out_lat?: number | null;
  check_out_lng?: number | null;
  check_out_accuracy?: number | null;
  status: 'present' | 'late' | 'absent' | 'half_day' | 'in_progress' | 'checked_in';
  check_type?: 'gps' | 'qr';
  method?: string;
  request_id?: string;
  device_time?: string;
  server_time?: string;
  created_at?: string;
  lunch_deduction?: number;
  lunch_deducted_minutes?: number;
  break_seconds?: number;
  break_minutes?: number;
  daily_break_seconds?: number;
  daily_break_minutes?: number;
  allowed_break_minutes?: number | null;
  is_on_break?: boolean;
  break_started_at?: string | null;
  hours_worked?: number | string | null;
  overtime_hours?: number | string | null;
  system_generated?: boolean;
  check_in_photo_url?: string | null;
  liveness_verified?: boolean;
  notes?: string | null;
  branchTimeZone?: string | null;
  branchTimeZoneLabel?: string | null;
  shift?: {
    id: string;
    name: string;
    start_time: string;
    end_time: string;
    branchTimeZone?: string | null;
    branchTimeZoneLabel?: string | null;
    branch?: {
      id: string;
      name: string;
      timezone?: string | null;
      timeZone?: string | null;
      timeZoneLabel?: string | null;
    };
  };
  branch?: {
    id: string;
    name: string;
    address: string;
    timezone?: string | null;
    timeZone?: string | null;
    timeZoneLabel?: string | null;
  };
}
