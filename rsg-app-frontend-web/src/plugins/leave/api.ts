import { apiFetch } from '../../api/client';
import type {
  LeaveType,
  LeaveBalance,
  LeaveRequest,
  LeaveCalendarEntry,
  LeaveRequestsFilter,
  CalendarFilter,
  BalancesFilter,
  AvailableGuard,
  ClashingShiftInfo,
  ShiftReplacementInput,
} from './types';

export const leaveApi = {
  getTypes: (year?: number) => {
    const q = year ? `?year=${year}` : '';
    return apiFetch<LeaveType[]>(`/leave/types${q}`);
  },

  getRequests: (filters?: LeaveRequestsFilter) => {
    const q = new URLSearchParams();
    if (filters?.status && filters.status !== 'all') q.set('status', filters.status);
    if (filters?.branch_id) q.set('branch_id', filters.branch_id);
    if (filters?.user_id) q.set('user_id', filters.user_id);
    if (filters?.start_date) q.set('start_date', filters.start_date);
    if (filters?.end_date) q.set('end_date', filters.end_date);
    if (filters?.type && filters.type !== 'all') q.set('type', filters.type);
    if (filters?.page) q.set('page', String(filters.page));
    if (filters?.limit) q.set('limit', String(filters.limit));

    return apiFetch<{
      requests: LeaveRequest[];
      total: number;
      page: number;
      limit: number;
    }>(`/leave/requests?${q.toString()}`);
  },

  getRequestById: (id: string) => {
    return apiFetch<LeaveRequest>(`/leave/requests/${id}`);
  },

  approveRequest: (id: string, manager_note?: string, replacements?: ShiftReplacementInput[]) => {
    return apiFetch<LeaveRequest>(`/leave/requests/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        manager_note: manager_note || '',
        ...(replacements && replacements.length > 0 ? { replacements } : {}),
      }),
    });
  },

  getAvailableGuards: (params: { date: string; branch_id?: string; exclude_user_id?: string }) => {
    const q = new URLSearchParams();
    q.set('date', params.date);
    if (params.branch_id) q.set('branch_id', params.branch_id);
    if (params.exclude_user_id) q.set('exclude_user_id', params.exclude_user_id);
    return apiFetch<AvailableGuard[]>(`/leave/available-guards?${q.toString()}`);
  },

  checkClashes: (params: { user_id: string; start_date: string; end_date: string }) => {
    const q = new URLSearchParams();
    q.set('user_id', params.user_id);
    q.set('start_date', params.start_date);
    q.set('end_date', params.end_date);
    return apiFetch<ClashingShiftInfo[]>(`/leave/clash-check?${q.toString()}`);
  },

  rejectRequest: (id: string, manager_note: string) => {
    return apiFetch<LeaveRequest>(`/leave/requests/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ manager_note }),
    });
  },

  cancelRequest: (id: string, cancellation_reason?: string) => {
    return apiFetch<LeaveRequest>(`/leave/requests/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ cancellation_reason: cancellation_reason || '' }),
    });
  },

  createManagerLeave: (formData: FormData) => {
    return apiFetch<LeaveRequest>('/leave/manager-requests', {
      method: 'POST',
      body: formData,
    });
  },

  getCalendar: (filters?: CalendarFilter) => {
    const q = new URLSearchParams();
    if (filters?.branch_id) q.set('branch_id', filters.branch_id);
    if (filters?.year) q.set('year', String(filters.year));
    if (filters?.month) q.set('month', String(filters.month));
    if (filters?.start_date) q.set('start_date', filters.start_date);
    if (filters?.end_date) q.set('end_date', filters.end_date);

    return apiFetch<LeaveCalendarEntry[]>(`/leave/calendar?${q.toString()}`);
  },

  getBalances: (filters?: BalancesFilter) => {
    const q = new URLSearchParams();
    if (filters?.branch_id) q.set('branch_id', filters.branch_id);
    if (filters?.year) q.set('year', String(filters.year));
    if (filters?.search) q.set('search', filters.search);

    return apiFetch<LeaveBalance[]>(`/leave/balances?${q.toString()}`);
  },

  updateBalance: (id: string, entitlement_days: number) => {
    return apiFetch<LeaveBalance>(`/leave/balances/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ entitlement_days }),
    });
  },

  getSettingsTypes: () => {
    return apiFetch<LeaveType[]>('/leave/settings/types');
  },

  createType: (data: Partial<LeaveType>) => {
    return apiFetch<LeaveType>('/leave/settings/types', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateType: (id: string, data: Partial<LeaveType>) => {
    return apiFetch<LeaveType>(`/leave/settings/types/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
};
