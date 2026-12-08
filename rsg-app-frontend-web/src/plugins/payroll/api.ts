import { api, apiFetch } from '../../api/client';
import type {
  BranchOption,
  BranchRateOverride,
  EmployeeRateCard,
  EmployeeRateHistoryResponse,
  EmployeeRateSummary,
  PayrollSettings,
  RateType,
  UpdatePayrollSettingsPayload,
} from './types';

export const createRequestId = (prefix = 'payroll'): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const formatPence = (pence: number | null | undefined, currency = 'GBP'): string => {
  if (pence === null || pence === undefined) return '—';
  const symbol = currency === 'GBP' ? '£' : `${currency} `;
  return `${symbol}${(pence / 100).toFixed(2)}`;
};

export const poundsStringToPence = (val: string): number | null => {
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, frac = ''] = trimmed.split('.');
  const pence = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(pence) ? pence : null;
};

export const penceToPoundsInput = (pence: number | null | undefined): string => {
  if (pence === null || pence === undefined) return '';
  return (pence / 100).toFixed(2);
};

export const payrollApi = {
  getSettings: () => apiFetch<PayrollSettings>('/payroll/settings'),

  updateSettings: (payload: UpdatePayrollSettingsPayload) =>
    apiFetch<PayrollSettings>('/payroll/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  listRates: (params?: {
    search?: string;
    branch_id?: string;
    missing_rate_only?: boolean;
    as_of?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set('search', params.search);
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.missing_rate_only) q.set('missing_rate_only', 'true');
    if (params?.as_of) q.set('as_of', params.as_of);
    const qs = q.toString();
    return apiFetch<{
      as_of: string;
      employees: EmployeeRateSummary[];
      missing_rate_count: number;
    }>(`/payroll/rates${qs ? `?${qs}` : ''}`);
  },

  createEmployeeRate: (payload: {
    request_id: string;
    user_id: string;
    hourly_rate_pence: number;
    overtime_type: RateType | null;
    overtime_rate_pence: number | null;
    overtime_multiplier: number | null;
    effective_from: string;
    effective_to?: string | null;
    reason: string;
  }) =>
    apiFetch<EmployeeRateCard>('/payroll/rates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getEmployeeHistory: (userId: string, asOf?: string) => {
    const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : '';
    return apiFetch<EmployeeRateHistoryResponse>(`/payroll/rates/${userId}/history${qs}`);
  },

  listBranchRates: (params?: { branch_id?: string; user_id?: string; as_of?: string }) => {
    const q = new URLSearchParams();
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.as_of) q.set('as_of', params.as_of);
    const qs = q.toString();
    return apiFetch<{
      as_of: string;
      branch_rates: BranchRateOverride[];
    }>(`/payroll/branch-rates${qs ? `?${qs}` : ''}`);
  },

  createBranchRate: (payload: {
    request_id: string;
    branch_id: string;
    user_id: string | null;
    hourly_rate_pence: number | null;
    overtime_type: RateType | null;
    overtime_rate_pence: number | null;
    overtime_multiplier: number | null;
    effective_from: string;
    effective_to?: string | null;
    reason: string;
  }) =>
    apiFetch<BranchRateOverride>('/payroll/branch-rates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listAllBranches: async (): Promise<BranchOption[]> => {
    const collected: any[] = [];
    const limit = 100;
    let page = 1;
    let totalPages = 1;

    do {
      const res: any = await api.getBranches({ page, limit });
      const items: any[] = Array.isArray(res)
        ? res
        : Array.isArray(res?.items)
        ? res.items
        : [];
      collected.push(...items);

      if (Array.isArray(res) || !res?.pagination?.totalPages) {
        break;
      }
      totalPages = Number(res.pagination.totalPages) || 1;
      page += 1;
    } while (page <= totalPages);

    const byId = new Map<string, BranchOption>();
    for (const b of collected) {
      if (!b?.id || byId.has(b.id)) continue;
      const clientName = b.client?.name ? String(b.client.name) : null;
      const label = clientName ? `${b.name} (${clientName})` : String(b.name);
      byId.set(b.id, {
        id: String(b.id),
        name: String(b.name),
        client_id: b.client_id ?? b.client?.id ?? null,
        client_name: clientName,
        label,
        is_active: b.is_active !== false,
      });
    }

    return Array.from(byId.values()).sort((a, b) => a.label.localeCompare(b.label));
  },
};
