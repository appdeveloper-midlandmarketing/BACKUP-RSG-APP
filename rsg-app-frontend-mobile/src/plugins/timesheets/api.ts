import { apiFetch } from '../../api/client';
import type {
  CreateCorrectionPayload,
  Timesheet,
  TimesheetCorrection,
} from './types';

export const timesheetsApi = {
  /**
   * GET /timesheets/my?week_start=YYYY-MM-DD
   */
  getMyTimesheet: async (weekStart?: string): Promise<Timesheet> => {
    const q = weekStart ? `?week_start=${encodeURIComponent(weekStart)}` : '';
    return apiFetch<Timesheet>(`/timesheets/my${q}`);
  },

  /**
   * POST /timesheets/my/submit
   */
  submitMyTimesheet: async (payload: {
    week_start?: string;
    note?: string;
    request_id: string;
  }): Promise<Timesheet> => {
    return apiFetch<Timesheet>('/timesheets/my/submit', {
      method: 'POST',
      body: payload,
    });
  },

  /**
   * POST /timesheets/corrections
   */
  requestCorrection: async (
    payload: CreateCorrectionPayload
  ): Promise<TimesheetCorrection> => {
    return apiFetch<TimesheetCorrection>('/timesheets/corrections', {
      method: 'POST',
      body: payload,
    });
  },

  /**
   * GET /timesheets/my/corrections
   */
  getMyCorrections: async (params?: {
    status?: 'all' | 'pending' | 'approved' | 'rejected';
    week_start?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    corrections: TimesheetCorrection[];
    total: number;
    page: number;
    limit: number;
  }> => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== 'all') q.set('status', params.status);
    if (params?.week_start) q.set('week_start', params.week_start);
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return apiFetch<{
      corrections: TimesheetCorrection[];
      total: number;
      page: number;
      limit: number;
    }>(`/timesheets/my/corrections${qs ? `?${qs}` : ''}`);
  },
};
