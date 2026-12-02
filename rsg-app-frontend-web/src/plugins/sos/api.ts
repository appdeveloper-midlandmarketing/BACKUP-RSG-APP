import { apiFetch } from '../../api/client';
import type { SosAlert, SosActiveSummary, SosFilters } from './types';

export const sosApi = {
  /**
   * Triggers an SOS alert (Guard or Manager)
   */
  triggerSos: (data: {
    lat: number;
    lng: number;
    accuracy_m?: number;
    device_time?: string;
    shift_id?: string;
    branch_id?: string;
    note?: string;
    request_id?: string;
  }) => {
    return apiFetch<{ alert: SosAlert; message: string }>('/sos', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /**
   * Retrieves paginated list of SOS alerts with filtering
   */
  getSosList: (filters?: SosFilters) => {
    const q = new URLSearchParams();
    if (filters?.branch_id) q.set('branch_id', filters.branch_id);
    if (filters?.status && filters.status !== 'all') q.set('status', filters.status);
    if (filters?.start_date) q.set('start_date', filters.start_date);
    if (filters?.end_date) q.set('end_date', filters.end_date);
    if (filters?.page) q.set('page', String(filters.page));
    if (filters?.limit) q.set('limit', String(filters.limit));

    return apiFetch<{
      items: SosAlert[];
      pagination: { page: number; limit: number; totalItems: number; totalPages: number };
    }>(`/sos?${q.toString()}`);
  },

  /**
   * Retrieves active SOS count and unacknowledged alerts for real-time polling
   */
  getActiveSummary: () => {
    return apiFetch<SosActiveSummary>('/sos/active');
  },

  /**
   * Retrieves single SOS alert with full details and history
   */
  getSosById: (id: string) => {
    return apiFetch<{ alert: SosAlert }>(`/sos/${id}`);
  },

  /**
   * Acknowledges an active SOS alert (Manager only)
   */
  acknowledgeSos: (id: string, note?: string) => {
    return apiFetch<{ alert: SosAlert; message: string }>(`/sos/${id}/acknowledge`, {
      method: 'PATCH',
      body: JSON.stringify({ note }),
    });
  },

  /**
   * Resolves an SOS alert with mandatory note explaining action taken (Manager only)
   */
  resolveSos: (id: string, note: string) => {
    return apiFetch<{ alert: SosAlert; message: string }>(`/sos/${id}/resolve`, {
      method: 'PATCH',
      body: JSON.stringify({ note }),
    });
  },

  /**
   * Guard safety update ("I'm safe now / False alarm"). Alert remains open until manager resolves it.
   */
  guardUpdate: (id: string, status_type: 'safe' | 'false_alarm', note?: string) => {
    return apiFetch<{ alert: SosAlert; message: string }>(`/sos/${id}/guard-update`, {
      method: 'POST',
      body: JSON.stringify({ status_type, note }),
    });
  },

  /**
   * Adds an operational note to the SOS timeline
   */
  addNote: (id: string, note: string) => {
    return apiFetch<{ alert: SosAlert; message: string }>(`/sos/${id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },
};
