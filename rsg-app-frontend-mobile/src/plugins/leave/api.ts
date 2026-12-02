import { apiClient, apiFetch, ApiError } from '../../api/client';
import type { LeaveType, LeaveRequest, LeaveDayEntry } from './types';

/**
 * Convert relative attachment path (e.g. /uploads/leave/lv-123.jpg)
 * to an absolute URL targeting the running server.
 */
export const getLeaveFileUrl = (url?: string | null): string => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const base = apiClient.defaults.baseURL || 'http://192.168.1.21:4000';
  const cleanBase = base.replace(/\/+$/, '');
  const cleanPath = url.startsWith('/') ? url : `/${url}`;
  return `${cleanBase}${cleanPath}`;
};

export const leaveApi = {
  /**
   * Fetch active leave types with user entitlement balances
   */
  getLeaveTypes: async (year?: number): Promise<LeaveType[]> => {
    const query = year ? `?year=${year}` : '';
    return apiFetch<LeaveType[]>(`/leave/types${query}`);
  },

  /**
   * Fetch guard's own leave requests
   */
  getMyLeaveRequests: async (): Promise<LeaveRequest[]> => {
    return apiFetch<LeaveRequest[]>('/leave/my-requests');
  },

  /**
   * Submit a new leave request (accepts FormData for optional attachment upload, with progress tracking)
   */
  createLeaveRequest: async (
    formData: FormData,
    onProgress?: (percent: number) => void
  ): Promise<LeaveRequest> => {
    const res = await apiClient.post('/leave/requests', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      transformRequest: (d) => d,
      onUploadProgress: (progressEvent) => {
        if (progressEvent.total && onProgress) {
          const percent = Math.min(100, Math.round((progressEvent.loaded * 100) / progressEvent.total));
          onProgress(percent);
        }
      },
    });
    const body = res.data;
    return body && typeof body === 'object' && 'data' in body
      ? (body as { data: LeaveRequest }).data
      : (body as LeaveRequest);
  },

  /**
   * Cancel an existing leave request (pending or approved before start date)
   */
  cancelLeaveRequest: async (
    id: string,
    cancellationReason?: string
  ): Promise<LeaveRequest> => {
    return apiFetch<LeaveRequest>(`/leave/requests/${id}/cancel`, {
      method: 'POST',
      body: cancellationReason ? { cancellation_reason: cancellationReason } : {},
    });
  },

  /**
   * Fetch rota items with leave days from /me/rota
   */
  getMyRotaWithLeave: async (): Promise<{
    rota: any[];
    leave_days: LeaveDayEntry[];
  }> => {
    return apiFetch<{ rota: any[]; leave_days: LeaveDayEntry[] }>('/me/rota');
  },
};
