export type SosStatus = 'sending' | 'sent' | 'acknowledged' | 'resolved' | 'not_sent';

export interface SosMobileAlert {
  id?: string;
  requestId: string;
  user_id?: string;
  user_name?: string;
  shift_id?: string | null;
  shift_name?: string;
  branch_id?: string;
  branch_name?: string;
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  is_last_known?: boolean;
  device_time: string;
  server_time?: string;
  status: SosStatus;
  acknowledged_by_name?: string | null;
  acknowledged_at?: string | null;
  resolution_note?: string | null;
  resolved_at?: string | null;
  guard_note?: string | null;
  created_at?: string;
}

export interface PendingOfflineSos {
  requestId: string;
  payload: {
    lat: number;
    lng: number;
    accuracy_m?: number | null;
    device_time: string;
    shift_id?: string | null;
    branch_id?: string | null;
    note?: string;
    request_id: string;
  };
  attemptCount: number;
  createdAt: string;
  lastAttemptAt?: string;
}

export interface SosConfig {
  control_room_phone: string;
  emergency_services_number: string;
  branch_name?: string;
}
