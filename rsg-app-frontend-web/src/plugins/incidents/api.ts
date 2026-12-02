import { apiFetch, getAccessToken } from '../../api/client';
import type {
  Incident,
  IncidentCategory,
  IncidentStats,
  IncidentFilters,
  CreateCategoryPayload,
  UpdateCategoryPayload,
} from './types';

export const incidentsApi = {
  /**
   * Retrieves paginated list of incidents with filters
   */
  getIncidents: (filters?: IncidentFilters) => {
    const q = new URLSearchParams();
    if (filters?.branch_id) q.set('branch_id', filters.branch_id);
    if (filters?.category_id) q.set('category_id', filters.category_id);
    if (filters?.severity && filters.severity !== 'all') q.set('severity', filters.severity);
    if (filters?.status && filters.status !== 'all') q.set('status', filters.status);
    if (filters?.start_date) q.set('start_date', filters.start_date);
    if (filters?.end_date) q.set('end_date', filters.end_date);
    if (filters?.search && filters.search.trim()) q.set('search', filters.search.trim());
    if (filters?.page) q.set('page', String(filters.page));
    if (filters?.limit) q.set('limit', String(filters.limit));

    return apiFetch<{
      items: Incident[];
      pagination: { page: number; limit: number; totalItems: number; totalPages: number };
    }>(`/incidents?${q.toString()}`);
  },

  /**
   * Retrieves summary statistics
   */
  getStats: (branchId?: string) => {
    const q = branchId ? `?branch_id=${branchId}` : '';
    return apiFetch<IncidentStats>(`/incidents/stats${q}`);
  },

  /**
   * Retrieves list of categories
   */
  getCategories: () => {
    return apiFetch<IncidentCategory[]>('/incidents/categories');
  },

  /**
   * Creates a new category (Manager only)
   */
  createCategory: (payload: CreateCategoryPayload) => {
    return apiFetch<IncidentCategory>('/incidents/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /**
   * Updates an existing category (Manager only)
   */
  updateCategory: (id: string, payload: UpdateCategoryPayload) => {
    return apiFetch<IncidentCategory>(`/incidents/categories/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  /**
   * Retrieves single incident details with attachments and history
   */
  getIncidentById: (id: string) => {
    return apiFetch<Incident>(`/incidents/${id}`);
  },

  /**
   * Creates an incident report with optional attachments via FormData
   */
  createIncident: (formData: FormData) => {
    return apiFetch<Incident>('/incidents', {
      method: 'POST',
      body: formData,
    });
  },

  /**
   * Updates an incident report with optional attachments via FormData
   */
  updateIncident: (id: string, formData: FormData) => {
    return apiFetch<Incident>(`/incidents/${id}`, {
      method: 'PUT',
      body: formData,
    });
  },

  /**
   * Manager reviews an incident
   */
  reviewIncident: (id: string, notes?: string) => {
    return apiFetch<Incident>(`/incidents/${id}/review`, {
      method: 'PATCH',
      body: JSON.stringify({ notes }),
    });
  },

  /**
   * Manager approves an incident
   */
  approveIncident: (id: string, notes?: string) => {
    return apiFetch<Incident>(`/incidents/${id}/approve`, {
      method: 'PATCH',
      body: JSON.stringify({ notes }),
    });
  },

  /**
   * Manager closes an incident with mandatory closing note
   */
  closeIncident: (id: string, notes: string) => {
    return apiFetch<Incident>(`/incidents/${id}/close`, {
      method: 'PATCH',
      body: JSON.stringify({ notes }),
    });
  },

  /**
   * Downloads official PDF report
   */
  downloadPdf: async (id: string, incidentNumber: string) => {
    const token = getAccessToken();
    const response = await fetch(`/api/incidents/${id}/pdf`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (!response.ok) {
      let errorMsg = 'Failed to download PDF report';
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
    link.download = `RSG-Incident-Report-${incidentNumber}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },
};
