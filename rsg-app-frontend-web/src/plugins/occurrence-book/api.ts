import { apiFetch, getAccessToken } from '../../api/client';
import type {
  OccurrenceEntry,
  OccurrenceHandover,
  OccurrenceEntryType,
  OccurrenceHandoverTemplate,
  OccurrenceConfig,
  OccurrenceFilters,
  HandoverFilters,
} from './types';

export const occurrenceBookApi = {
  getEntries: (filters?: OccurrenceFilters) => {
    const q = new URLSearchParams();
    if (filters?.branch_id) q.set('branch_id', filters.branch_id);
    if (filters?.date) q.set('date', filters.date);
    if (filters?.type && filters.type !== 'all') q.set('type', filters.type);
    if (filters?.author_id) q.set('author_id', filters.author_id);
    if (filters?.search && filters.search.trim()) q.set('search', filters.search.trim());
    if (filters?.include_hidden !== undefined) q.set('include_hidden', String(filters.include_hidden));
    if (filters?.page) q.set('page', String(filters.page));
    if (filters?.limit) q.set('limit', String(filters.limit));

    return apiFetch<{
      entries: OccurrenceEntry[];
      total: number;
      page: number;
      limit: number;
    }>(`/occurrence-book/entries?${q.toString()}`);
  },

  getEntryById: (id: string) => {
    return apiFetch<OccurrenceEntry>(`/occurrence-book/entries/${id}`);
  },

  createEntry: (formData: FormData) => {
    return apiFetch<OccurrenceEntry>('/occurrence-book/entries', {
      method: 'POST',
      body: formData,
    });
  },

  createCorrection: (id: string, formData: FormData) => {
    return apiFetch<OccurrenceEntry>(`/occurrence-book/entries/${id}/corrections`, {
      method: 'POST',
      body: formData,
    });
  },

  toggleReportVisibility: (id: string, is_hidden: boolean) => {
    return apiFetch<OccurrenceEntry>(`/occurrence-book/entries/${id}/visibility`, {
      method: 'PATCH',
      body: JSON.stringify({ is_hidden }),
    });
  },

  getHandovers: (filters?: HandoverFilters) => {
    const q = new URLSearchParams();
    if (filters?.branch_id) q.set('branch_id', filters.branch_id);
    if (filters?.date) q.set('date', filters.date);
    if (filters?.status && filters.status !== 'all') q.set('status', filters.status);
    if (filters?.page) q.set('page', String(filters.page));
    if (filters?.limit) q.set('limit', String(filters.limit));

    return apiFetch<{
      handovers: OccurrenceHandover[];
      total: number;
      page: number;
      limit: number;
    }>(`/occurrence-book/handovers?${q.toString()}`);
  },

  getHandoverById: (id: string) => {
    return apiFetch<OccurrenceHandover>(`/occurrence-book/handovers/${id}`);
  },

  createHandover: (payload: any) => {
    return apiFetch<OccurrenceHandover>('/occurrence-book/handovers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  acknowledgeHandover: (id: string, acknowledgment_notes?: string) => {
    return apiFetch<OccurrenceHandover>(`/occurrence-book/handovers/${id}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({ acknowledgment_notes }),
    });
  },

  downloadDailyReport: async (branchId: string, date: string, branchName: string) => {
    const token = getAccessToken();
    const response = await fetch(`/api/occurrence-book/branches/${branchId}/daily-report?date=${date}`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (!response.ok) {
      let errorMsg = 'Failed to download daily occurrence report';
      try {
        const errJson = await response.json();
        if (errJson.error?.message) errorMsg = errJson.error.message;
      } catch {
        // Fallback
      }
      throw new Error(errorMsg);
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeBranch = branchName.replace(/[^a-zA-Z0-9_-]/g, '_');
    link.download = `DOB-Report-${safeBranch}-${date}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },

  getEntryTypes: () => {
    return apiFetch<OccurrenceEntryType[]>('/occurrence-book/settings/types');
  },

  createEntryType: (payload: { key: string; label: string; description?: string; sort_order?: number }) => {
    return apiFetch<OccurrenceEntryType>('/occurrence-book/settings/types', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateEntryType: (id: string, payload: Partial<OccurrenceEntryType>) => {
    return apiFetch<OccurrenceEntryType>(`/occurrence-book/settings/types/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getHandoverTemplates: () => {
    return apiFetch<OccurrenceHandoverTemplate[]>('/occurrence-book/settings/handover-templates');
  },

  createHandoverTemplate: (payload: { title: string; description?: string; is_required?: boolean; sort_order?: number }) => {
    return apiFetch<OccurrenceHandoverTemplate>('/occurrence-book/settings/handover-templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateHandoverTemplate: (id: string, payload: Partial<OccurrenceHandoverTemplate>) => {
    return apiFetch<OccurrenceHandoverTemplate>(`/occurrence-book/settings/handover-templates/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteHandoverTemplate: (id: string) => {
    return apiFetch<void>(`/occurrence-book/settings/handover-templates/${id}`, {
      method: 'DELETE',
    });
  },

  getConfig: () => {
    return apiFetch<OccurrenceConfig>('/occurrence-book/settings/config');
  },

  updateConfig: (payload: OccurrenceConfig) => {
    return apiFetch<OccurrenceConfig>('/occurrence-book/settings/config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
};
