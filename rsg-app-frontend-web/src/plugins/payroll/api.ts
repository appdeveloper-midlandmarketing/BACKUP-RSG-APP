import { apiFetch } from '../../api/client';
import type {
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
};
