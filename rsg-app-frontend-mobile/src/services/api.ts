import { authStorage } from './storage';
import { offlineDb } from './database';
import { AuthResponse, LoginCredentials, User } from '../types/auth';
import { AttendanceRecord, BreakPayload, CheckInPayload, CheckOutPayload } from '../types/attendance';
import { PatrolScanPayload, PatrolScanResult } from '../types/patrol';
import { RotaItem } from '../types/shift';
import { apiFetch, ApiError } from '../api/client';
import { faceAuthStorage } from '../plugins/faceAuth/storage';

// Re-export so existing imports (`import { apiFetch, ApiError } from './api'`)
// – e.g. the offline queue – keep working against the single axios client.
export { apiFetch, ApiError };

export interface OfflineOptimisticResponse<T> {
  data: T;
  isOffline: boolean;
  status: 'pending';
  requestId: string;
}

export const api = {
  // ---- Auth ---------------------------------------------------------------

  /**
   * POST /auth/login
   * Backend returns: { success: true, data: { accessToken, refreshToken, user } }
   * `apiFetch` unwraps `data`, so we map accessToken / refreshToken / user
   * directly and persist them to expo-secure-store.
   */
  login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
    const res = await apiFetch<AuthResponse>('/auth/login', {
      method: 'POST',
      body: { ...credentials, client_type: 'mobile' },
    });

    if (res.user.role === 'admin') {
      await authStorage.clearAuth();
      throw new ApiError('Administrators cannot log in to the mobile app.', 403, 'FORBIDDEN');
    }

    // Explicit field mapping (no snake_case/ camelCase mismatch).
    await authStorage.setAccessToken(res.accessToken);
    await authStorage.setRefreshToken(res.refreshToken);
    await authStorage.setUser(res.user);
    return res;
  },

  refreshSession: async (
    refreshToken: string
  ): Promise<{ accessToken: string; refreshToken?: string }> => {
    return apiFetch<{ accessToken: string; refreshToken?: string }>('/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
    });
  },

  faceEnroll: async (
    facePhotoBase64?: string
  ): Promise<{ faceKey: string; features?: number[]; user: User }> => {
    const res = await apiFetch<{ faceKey: string; features?: number[]; user: User }>('/auth/face-enroll', {
      method: 'POST',
      body: {
        face_photo: facePhotoBase64,
        client_type: 'mobile',
      },
    });
    return res;
  },

  faceLogin: async (
    email: string,
    faceKey: string,
    liveFacePhotoBase64?: string
  ): Promise<AuthResponse> => {
    const res = await apiFetch<AuthResponse>('/auth/face-login', {
      method: 'POST',
      body: {
        email,
        face_key: faceKey,
        live_face_photo: liveFacePhotoBase64,
        client_type: 'mobile',
      },
    });

    if (res.user.role === 'admin') {
      await authStorage.clearAuth();
      throw new ApiError('Administrators cannot log in to the mobile app.', 403, 'FORBIDDEN');
    }

    await authStorage.setAccessToken(res.accessToken);
    await authStorage.setRefreshToken(res.refreshToken);
    await authStorage.setUser(res.user);
    return res;
  },

  logout: async (): Promise<void> => {
    const isBio = await authStorage.isBiometricsEnabled();
    const isFace = await faceAuthStorage.isFaceAuthEnrolled();
    const refreshToken = await authStorage.getRefreshToken();
    try {
      // If biometrics or face authentication is enabled, do not revoke the
      // server refresh token on logout so the officer can quickly log back in.
      if (refreshToken && !isBio && !isFace) {
        await apiFetch('/auth/logout', {
          method: 'POST',
          body: { refreshToken },
        });
      }
    } catch {
      // Ignore network errors on logout – we clear locally regardless.
    } finally {
      await offlineDb.setCache('active_attendance', null);
      await authStorage.clearAuth();
    }
  },

  /**
   * GET /me
   * Backend returns: { success: true, data: { user: {...} } }
   * So after `apiFetch` unwraps `data` we still have `{ user }` and must pull
   * the nested user object out before exposing it as a `User`.
   */
  getCurrentUser: async (): Promise<User> => {
    const res = await apiFetch<{ user: User }>('/me');
    return res.user;
  },

  // ---- Rota ---------------------------------------------------------------

  getMyRota: async (): Promise<RotaItem[]> => {
    try {
      // GET /me/rota -> { success, data: { rota: [...] } }. After apiFetch
      // unwraps `data` we still have { rota: [...] }, so pull the array out.
      const res = await apiFetch<{ rota: any[] }>('/me/rota');
      const rawRota = res?.rota ?? [];
      const rota: RotaItem[] = rawRota.map((r: any) => {
        const startStr = r.start_date ? String(r.start_date).slice(0, 10) : '';
        const endStr = r.end_date ? String(r.end_date).slice(0, 10) : null;
        return {
          id: r.id || r.assignment_id,
          assignment_id: r.assignment_id || r.id,
          shift_id: r.shift_id || r.shift?.id,
          user_id: r.user_id,
          start_date: startStr,
          end_date: endStr,
          excluded_dates: r.excluded_dates,
          days_of_week: r.days_of_week,
          shift: {
            ...r.shift,
            branch: r.shift?.branch
              ? {
                  ...r.shift.branch,
                  lat: Number(r.shift.branch.lat),
                  lng: Number(r.shift.branch.lng),
                  radius_m: Number(r.shift.branch.radius_m) || 150,
                  is_active: r.shift.branch.is_active ?? true,
                }
              : undefined,
          },
        };
      });
      await offlineDb.setCache('my_rota', rota);
      return rota;
    } catch (err: any) {
      if (err.isNetworkError) {
        const cached = await offlineDb.getCache<RotaItem[]>('my_rota');
        if (cached) return cached;
      }
      throw err;
    }
  },

  // ---- Attendance (with offline queue fallbacks) ---------------------------

  getMyAttendance: async (params?: {
    userId?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
    page?: number;
  }): Promise<AttendanceRecord[]> => {
    const queryParts: string[] = [];
    if (params?.userId) queryParts.push(`user_id=${encodeURIComponent(params.userId)}`);
    if (params?.startDate) queryParts.push(`start_date=${encodeURIComponent(params.startDate)}`);
    if (params?.endDate) queryParts.push(`end_date=${encodeURIComponent(params.endDate)}`);
    queryParts.push(`limit=${params?.limit ?? 100}`);
    queryParts.push(`page=${params?.page ?? 1}`);
    const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

    try {
      const res = await apiFetch<{ items?: AttendanceRecord[] }>(`/attendance${queryString}`);
      const items = Array.isArray(res?.items) ? res.items : [];
      await offlineDb.setCache('my_attendance_history', items);
      return items;
    } catch (err: any) {
      if (err.isNetworkError) {
        const cached = await offlineDb.getCache<AttendanceRecord[]>('my_attendance_history');
        if (cached) return cached;
      }
      throw err;
    }
  },

  getCurrentAttendance: async (): Promise<any | null> => {
    try {
      const res = await apiFetch<any>('/attendance/current');
      if (res && (res.status === 'checked_in' || res.status === 'in_progress')) {
        await offlineDb.setCache('active_attendance', res);
        return res;
      }
      await offlineDb.setCache('active_attendance', null as any);
      return null;
    } catch (err: any) {
      if (err.isNetworkError) {
        const cached = await offlineDb.getCache<any>('active_attendance');
        if (cached && (cached.status === 'in_progress' || cached.status === 'checked_in')) {
          return cached;
        }
      }
      throw err;
    }
  },

  checkIn: async (
    payload: CheckInPayload,
  ): Promise<AttendanceRecord | OfflineOptimisticResponse<Partial<AttendanceRecord>>> => {
    try {
      const result = await apiFetch<AttendanceRecord>('/attendance/check-in', {
        method: 'POST',
        body: payload,
      });
      // Cache active shift
      await offlineDb.setCache('active_attendance', result);
      return result;
    } catch (err: any) {
      if (err.isNetworkError) {
        // Enqueue into offline SQLite database
        await offlineDb.enqueue(
          payload.request_id,
          'attendance_checkin',
          '/attendance/check-in',
          payload,
        );

        const optimisticRecord: Partial<AttendanceRecord> = {
          shift_id: payload.shift_id,
          date: payload.device_time.split('T')[0],
          check_in_time: payload.device_time,
          check_in_lat: payload.lat,
          check_in_lng: payload.lng,
          check_in_accuracy: payload.accuracy_m,
          status: 'in_progress',
          check_type: payload.method === 'qr' ? 'qr' : 'gps',
          request_id: payload.request_id,
          device_time: payload.device_time,
          server_time: payload.device_time, // Flagged pending
        };

        await offlineDb.setCache('active_attendance', optimisticRecord);

        return {
          data: optimisticRecord,
          isOffline: true,
          status: 'pending',
          requestId: payload.request_id,
        };
      }
      throw err;
    }
  },

  checkOut: async (
    payload: CheckOutPayload,
  ): Promise<AttendanceRecord | OfflineOptimisticResponse<Partial<AttendanceRecord>>> => {
    try {
      const result = await apiFetch<AttendanceRecord>('/attendance/check-out', {
        method: 'POST',
        body: payload,
      });
      await offlineDb.setCache('active_attendance', null as any);
      return result;
    } catch (err: any) {
      if (err.isNetworkError) {
        await offlineDb.enqueue(
          payload.request_id,
          'attendance_checkout',
          '/attendance/check-out',
          payload,
        );

        const optimisticRecord: Partial<AttendanceRecord> = {
          shift_id: payload.shift_id,
          check_out_time: payload.device_time,
          check_out_lat: payload.lat,
          check_out_lng: payload.lng,
          check_out_accuracy: payload.accuracy_m,
          status: 'present',
          request_id: payload.request_id,
        };

        await offlineDb.setCache('active_attendance', null as any);

        return {
          data: optimisticRecord,
          isOffline: true,
          status: 'pending',
          requestId: payload.request_id,
        };
      }
      throw err;
    }
  },

  startBreak: async (
    payload: BreakPayload,
  ): Promise<AttendanceRecord | OfflineOptimisticResponse<Partial<AttendanceRecord>>> => {
    try {
      const result = await apiFetch<AttendanceRecord>('/attendance/break/start', {
        method: 'POST',
        body: payload,
      });
      await offlineDb.setCache('active_attendance', result);
      return result;
    } catch (err: any) {
      if (err.isNetworkError) {
        await offlineDb.enqueue(
          payload.request_id,
          'attendance_break_start',
          '/attendance/break/start',
          payload,
        );
        const cached = (await offlineDb.getCache<Partial<AttendanceRecord>>('active_attendance')) || {};
        const optimisticRecord: Partial<AttendanceRecord> = {
          ...cached,
          is_on_break: true,
          break_started_at: payload.device_time,
        };
        await offlineDb.setCache('active_attendance', optimisticRecord);
        return {
          data: optimisticRecord,
          isOffline: true,
          status: 'pending',
          requestId: payload.request_id,
        };
      }
      throw err;
    }
  },

  endBreak: async (
    payload: BreakPayload,
  ): Promise<AttendanceRecord | OfflineOptimisticResponse<Partial<AttendanceRecord>>> => {
    try {
      const result = await apiFetch<AttendanceRecord>('/attendance/break/end', {
        method: 'POST',
        body: payload,
      });
      await offlineDb.setCache('active_attendance', result);
      return result;
    } catch (err: any) {
      if (err.isNetworkError) {
        await offlineDb.enqueue(
          payload.request_id,
          'attendance_break_end',
          '/attendance/break/end',
          payload,
        );
        const cached = (await offlineDb.getCache<Partial<AttendanceRecord>>('active_attendance')) || {};
        const startMs = cached.break_started_at ? new Date(cached.break_started_at).getTime() : Date.now();
        const endMs = new Date(payload.device_time).getTime();
        const elapsed = Math.max(0, Math.floor((endMs - startMs) / 1000));
        const totalBreakSeconds = (cached.break_seconds || 0) + elapsed;
        const totalDailyBreakSeconds =
          (cached.daily_break_seconds ?? cached.break_seconds ?? 0) + elapsed;
        const optimisticRecord: Partial<AttendanceRecord> = {
          ...cached,
          is_on_break: false,
          break_started_at: null,
          break_seconds: totalBreakSeconds,
          break_minutes: Math.round(totalBreakSeconds / 60),
          daily_break_seconds: totalDailyBreakSeconds,
          daily_break_minutes: Math.round(totalDailyBreakSeconds / 60),
        };
        await offlineDb.setCache('active_attendance', optimisticRecord);
        return {
          data: optimisticRecord,
          isOffline: true,
          status: 'pending',
          requestId: payload.request_id,
        };
      }
      throw err;
    }
  },

  // ---- Patrol scan (with offline queue fallbacks) --------------------------

  scanPatrolQr: async (
    payload: PatrolScanPayload,
  ): Promise<PatrolScanResult | OfflineOptimisticResponse<Partial<PatrolScanResult>>> => {
    try {
      const result = await apiFetch<PatrolScanResult>('/patrol/scan', {
        method: 'POST',
        body: payload,
      });
      return result;
    } catch (err: any) {
      if (err.isNetworkError) {
        await offlineDb.enqueue(
          payload.request_id,
          'patrol_scan',
          '/patrol/scan',
          payload,
        );

        const optimisticScan: Partial<PatrolScanResult> = {
          device_time: payload.device_time,
          server_time: payload.device_time,
          lat: payload.lat,
          lng: payload.lng,
          accuracy_m: payload.accuracy_m,
          is_anomaly: false,
        };

        return {
          data: optimisticScan,
          isOffline: true,
          status: 'pending',
          requestId: payload.request_id,
        };
      }
      throw err;
    }
  },
};
