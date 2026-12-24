import { apiFetch } from '../../api/client';

export interface ShiftWelfareSettings {
  shift_id: string;
  enabled: boolean;
  interval_minutes: number;
}

export interface WelfareCheckItem {
  id: string;
  attendance_id: string;
  user_id: string;
  shift_id: string;
  branch_id: string;
  scheduled_time: string;
  status: 'pending' | 'answered' | 'missed';
  answered_at: string | null;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  device_time: string | null;
  server_time: string;
  reminder_sent: boolean;
  alert_id: string | null;
  request_id: string | null;
  created_at: string;
  updated_at: string;
  user_name?: string;
  user_email?: string;
  shift_name?: string;
  branch_name?: string;
  branch_timezone?: string | null;
  branchTimeZone?: string | null;
  alert_status?: string;
  resolution_note?: string;
  resolved_at?: string;
  resolved_by_name?: string;
}

export interface WelfareStats {
  total: number;
  answered: number;
  missed: number;
  pending: number;
  complianceRate: number;
}

export const welfareApi = {
  getShiftSettings: (shiftId: string) => {
    return apiFetch<ShiftWelfareSettings>(`/welfare-check/shifts/${shiftId}/settings`);
  },

  updateShiftSettings: (shiftId: string, data: { enabled: boolean; interval_minutes: number }) => {
    return apiFetch<ShiftWelfareSettings>(`/welfare-check/shifts/${shiftId}/settings`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  getWelfareChecks: (params?: {
    branch_id?: string;
    shift_id?: string;
    user_id?: string;
    attendance_id?: string;
    status?: string;
    start_date?: string;
    end_date?: string;
    page?: number;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.shift_id) q.set('shift_id', params.shift_id);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.attendance_id) q.set('attendance_id', params.attendance_id);
    if (params?.status) q.set('status', params.status);
    if (params?.start_date) q.set('start_date', params.start_date);
    if (params?.end_date) q.set('end_date', params.end_date);
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));

    return apiFetch<{
      items: WelfareCheckItem[];
      pagination: { page: number; limit: number; totalItems: number; totalPages: number };
    }>(`/welfare-check/records?${q.toString()}`);
  },

  getAttendanceWelfareChecks: (attendanceId: string) => {
    return apiFetch<WelfareCheckItem[]>(`/welfare-check/attendance/${attendanceId}`);
  },

  resolveWelfareAlert: (alertId: string, resolution_note: string) => {
    return apiFetch<any>(`/welfare-check/alerts/${alertId}/resolve`, {
      method: 'PATCH',
      body: JSON.stringify({ resolution_note }),
    });
  },

  getStats: (branchId?: string) => {
    const q = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
    return apiFetch<WelfareStats>(`/welfare-check/stats${q}`);
  },
};
