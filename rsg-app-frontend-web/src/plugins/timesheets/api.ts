import { apiFetch, getAccessToken } from '../../api/client';
import type {
  BulkApproveResponse,
  Timesheet,
  TimesheetCorrection,
  TimesheetHistoryEntry,
  TimesheetsListResponse,
} from './types';

function makeRequestId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const timesheetsApi = {
  getTimesheets: (params: {
    week_start?: string;
    branch_id?: string;
    user_id?: string;
    status?: string;
  }) => {
    const q = new URLSearchParams();
    if (params.week_start) q.set('week_start', params.week_start);
    if (params.branch_id) q.set('branch_id', params.branch_id);
    if (params.user_id) q.set('user_id', params.user_id);
    if (params.status && params.status !== 'all') q.set('status', params.status);
    return apiFetch<TimesheetsListResponse>(`/timesheets?${q.toString()}`);
  },

  getTimesheetById: (id: string) => {
    return apiFetch<Timesheet>(`/timesheets/${id}`);
  },

  getTimesheetHistory: (id: string) => {
    return apiFetch<TimesheetHistoryEntry[]>(`/timesheets/${id}/history`);
  },

  approveTimesheet: (id: string, note?: string) => {
    return apiFetch<Timesheet>(`/timesheets/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        note: note || undefined,
        request_id: makeRequestId('ts-approve'),
      }),
    });
  },

  bulkApproveBranchWeek: (payload: { branch_id: string; week_start: string; note?: string }) => {
    return apiFetch<BulkApproveResponse>('/timesheets/bulk-approve', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        request_id: makeRequestId('ts-bulk'),
      }),
    });
  },

  lockTimesheet: (id: string, note?: string) => {
    return apiFetch<Timesheet>(`/timesheets/${id}/lock`, {
      method: 'POST',
      body: JSON.stringify({
        note: note || undefined,
        request_id: makeRequestId('ts-lock'),
      }),
    });
  },

  unlockTimesheet: (id: string, reason: string) => {
    return apiFetch<Timesheet>(`/timesheets/${id}/unlock`, {
      method: 'POST',
      body: JSON.stringify({
        reason,
        request_id: makeRequestId('ts-unlock'),
      }),
    });
  },

  getCorrections: (params?: {
    status?: string;
    branch_id?: string;
    user_id?: string;
    week_start?: string;
    page?: number;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== 'all') q.set('status', params.status);
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.week_start) q.set('week_start', params.week_start);
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    return apiFetch<{
      corrections: TimesheetCorrection[];
      total: number;
      page: number;
      limit: number;
    }>(`/timesheets/corrections?${q.toString()}`);
  },

  approveCorrection: (id: string, manager_note?: string) => {
    return apiFetch<TimesheetCorrection>(`/timesheets/corrections/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        manager_note: manager_note || undefined,
        request_id: makeRequestId('tc-approve'),
      }),
    });
  },

  rejectCorrection: (id: string, manager_note: string) => {
    return apiFetch<TimesheetCorrection>(`/timesheets/corrections/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({
        manager_note,
        request_id: makeRequestId('tc-reject'),
      }),
    });
  },

  downloadExport: async (params: {
    format: 'csv' | 'xlsx';
    week_start?: string;
    branch_id?: string;
    user_id?: string;
    timesheet_id?: string;
  }) => {
    const q = new URLSearchParams();
    q.set('format', params.format);
    if (params.week_start) q.set('week_start', params.week_start);
    if (params.branch_id) q.set('branch_id', params.branch_id);
    if (params.user_id) q.set('user_id', params.user_id);
    if (params.timesheet_id) q.set('timesheet_id', params.timesheet_id);

    const token = getAccessToken();
    const response = await fetch(`/api/timesheets/export?${q.toString()}`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (!response.ok) {
      let msg = 'Failed to export approved timesheets';
      try {
        const errJson = await response.json();
        if (errJson.error?.message) msg = errJson.error.message;
      } catch {
        // fallback message
      }
      throw new Error(msg);
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const weekLabel = params.week_start || 'all';
    link.download = `RSG-Timesheets-Approved-${weekLabel}.${params.format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },
};
