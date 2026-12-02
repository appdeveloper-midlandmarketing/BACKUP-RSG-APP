import { apiClient, apiFetch, ApiError } from '../../api/client';
import type {
  OccurrenceEntry,
  OccurrenceHandover,
  OccurrenceEntryType,
  OccurrenceHandoverTemplate,
  OccurrenceFilters,
  HandoverFilters,
} from './types';

/**
 * Convert relative attachment path (e.g. /uploads/occurrence-book/ob-123.jpg)
 * to an absolute URL targeting the running server.
 */
export const getOccurrenceFileUrl = (url?: string | null): string => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const base = apiClient.defaults.baseURL || 'http://192.168.1.21:4000';
  const cleanBase = base.replace(/\/+$/, '');
  const cleanPath = url.startsWith('/') ? url : `/${url}`;
  return `${cleanBase}${cleanPath}`;
};

export const occurrenceBookApi = {
  /**
   * List site occurrence entries with optional branch, date, type, search filters
   */
  getEntries: async (filters?: OccurrenceFilters) => {
    const params = new URLSearchParams();
    if (filters?.branch_id) params.append('branch_id', filters.branch_id);
    if (filters?.date) params.append('date', filters.date);
    if (filters?.type && filters.type !== 'all') params.append('type', filters.type);
    if (filters?.author_id) params.append('author_id', filters.author_id);
    if (filters?.search?.trim()) params.append('search', filters.search.trim());
    if (filters?.include_hidden !== undefined) params.append('include_hidden', String(filters.include_hidden));
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));

    const query = params.toString();
    const endpoint = `/occurrence-book/entries${query ? `?${query}` : ''}`;
    return apiFetch<{
      entries: OccurrenceEntry[];
      total: number;
      page: number;
      limit: number;
    }>(endpoint);
  },

  /**
   * Get single occurrence entry details with version history & attachments
   */
  getEntryById: async (id: string) => {
    return apiFetch<OccurrenceEntry>(`/occurrence-book/entries/${id}`);
  },

  /**
   * Create occurrence entry with up to 5 attachments and upload progress tracking
   */
  createEntry: async (formData: FormData, onProgress?: (percent: number) => void) => {
    const res = await apiClient.post('/occurrence-book/entries', formData, {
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
      ? (body as { data: OccurrenceEntry }).data
      : (body as OccurrenceEntry);
  },

  /**
   * Submit correction for an existing entry (creates a new version)
   */
  createCorrection: async (id: string, formData: FormData, onProgress?: (percent: number) => void) => {
    const res = await apiClient.post(`/occurrence-book/entries/${id}/corrections`, formData, {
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
      ? (body as { data: OccurrenceEntry }).data
      : (body as OccurrenceEntry);
  },

  /**
   * List shift handovers
   */
  getHandovers: async (filters?: HandoverFilters) => {
    const params = new URLSearchParams();
    if (filters?.branch_id) params.append('branch_id', filters.branch_id);
    if (filters?.date) params.append('date', filters.date);
    if (filters?.status && filters.status !== 'all') params.append('status', filters.status);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));

    const query = params.toString();
    const endpoint = `/occurrence-book/handovers${query ? `?${query}` : ''}`;
    return apiFetch<{
      handovers: OccurrenceHandover[];
      total: number;
      page: number;
      limit: number;
    }>(endpoint);
  },

  /**
   * Get handover details
   */
  getHandoverById: async (id: string) => {
    return apiFetch<OccurrenceHandover>(`/occurrence-book/handovers/${id}`);
  },

  /**
   * Create shift handover with checklist & outstanding actions
   */
  createHandover: async (payload: {
    branch_id: string;
    shift_id?: string | null;
    notes?: string | null;
    checklist: Array<{ title: string; completed: boolean; notes?: string }>;
    outstanding_actions: Array<{
      description: string;
      priority: 'low' | 'medium' | 'high';
      status: 'open' | 'resolved';
      notes?: string;
    }>;
    ack_deadline_minutes?: number;
    request_id?: string;
  }) => {
    return apiFetch<OccurrenceHandover>('/occurrence-book/handovers', {
      method: 'POST',
      body: payload,
    });
  },

  /**
   * Acknowledge a pending or overdue shift handover
   */
  acknowledgeHandover: async (id: string, acknowledgment_notes?: string, requestId?: string) => {
    return apiFetch<OccurrenceHandover>(`/occurrence-book/handovers/${id}/acknowledge`, {
      method: 'POST',
      body: {
        acknowledgment_notes,
        request_id: requestId || `req-ack-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
    });
  },

  /**
   * Fetch occurrence entry types
   */
  getEntryTypes: async () => {
    return apiFetch<OccurrenceEntryType[]>('/occurrence-book/settings/types');
  },

  /**
   * Fetch handover checklist templates
   */
  getHandoverTemplates: async () => {
    return apiFetch<OccurrenceHandoverTemplate[]>('/occurrence-book/settings/handover-templates');
  },
};
