import { apiFetch } from '../../api/client';
import type { AvailableCoverGuard, PermissionRequest } from './types';

export const permissionsApi = {
  getRequests: (filters?: { status?: string; branch_id?: string; permission_date?: string; page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (filters?.status && filters.status !== 'all') q.set('status', filters.status);
    if (filters?.branch_id) q.set('branch_id', filters.branch_id);
    if (filters?.permission_date) q.set('permission_date', filters.permission_date);
    if (filters?.page) q.set('page', String(filters.page));
    if (filters?.limit) q.set('limit', String(filters.limit));

    return apiFetch<{
      requests: PermissionRequest[];
      total: number;
      page: number;
      limit: number;
    }>(`/permissions/requests?${q.toString()}`);
  },

  getAvailableGuards: (permissionId: string) => {
    return apiFetch<AvailableCoverGuard[]>(`/permissions/requests/${permissionId}/available-guards`);
  },

  assignGuard: (permissionId: string, guardId: string, adminNote?: string) => {
    return apiFetch<PermissionRequest>(`/permissions/requests/${permissionId}/assign`, {
      method: 'POST',
      body: JSON.stringify({
        guard_id: guardId,
        admin_note: adminNote || '',
        request_id: crypto.randomUUID(),
      }),
    });
  },

  resolveRequest: (permissionId: string, adminNote?: string) => {
    return apiFetch<PermissionRequest>(`/permissions/requests/${permissionId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ admin_note: adminNote || '' }),
    });
  },

  rejectRequest: (permissionId: string, adminNote: string) => {
    return apiFetch<PermissionRequest>(`/permissions/requests/${permissionId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ admin_note: adminNote }),
    });
  },
};
