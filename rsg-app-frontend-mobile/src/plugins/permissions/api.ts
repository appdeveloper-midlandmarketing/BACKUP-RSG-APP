import { apiFetch } from '../../api/client';
import type { CreatePermissionInput, PermissionRequest } from './types';

export const permissionsApi = {
  createRequest: (input: CreatePermissionInput): Promise<PermissionRequest> => {
    return apiFetch<PermissionRequest>('/permissions/requests', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getMyRequests: (): Promise<PermissionRequest[]> => {
    return apiFetch<PermissionRequest[]>('/permissions/my-requests');
  },

  getIncomingRequests: (): Promise<PermissionRequest[]> => {
    return apiFetch<PermissionRequest[]>('/permissions/incoming');
  },

  respondToRequest: (
    id: string,
    action: 'accept' | 'decline',
    note?: string
  ): Promise<PermissionRequest> => {
    return apiFetch<PermissionRequest>(`/permissions/requests/${id}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action, note: note || null }),
    });
  },

  cancelRequest: (id: string): Promise<PermissionRequest> => {
    return apiFetch<PermissionRequest>(`/permissions/requests/${id}/cancel`, {
      method: 'POST',
    });
  },
};
