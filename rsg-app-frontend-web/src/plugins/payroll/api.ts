import {
  api,
  apiFetch,
  ApiClientError,
  getAccessToken,
  getRefreshToken,
  setAuthSession,
} from '../../api/client';
import type {
  AdminLivePayrollResponse,
  ApprovalRefusalReason,
  BillingVarianceCategory,
  DailyPayOverviewResponse,
  DailyPayRowStatus,
  PayrollRealtimeEvent,
  BranchOption,
  BranchRateOverride,
  EmployeeRateCard,
  EmployeeRateHistoryResponse,
  EmployeeRateSummary,
  PayrollAdjustmentRecord,
  PayrollAdjustmentType,
  PayrollBillingDaySummary,
  PayrollBillingSummaryResponse,
  PayrollChangedDateSummary,
  PayrollClientContractRecord,
  PayrollDailyPayRecord,
  PayrollExceptionRecord,
  PayrollExceptionResolveAction,
  PayrollExportFormat,
  PayrollExportRecord,
  PayrollPeriod,
  PayrollPeriodHistoryEntry,
  PayrollPeriodStatus,
  PayrollPeriodSummaryResponse,
  PayrollRunDetail,
  PayrollRunSummary,
  PayrollSettings,
  PayrollStoredLine,
  PayrollTicket,
  PayrollTicketCategory,
  PayrollTicketMessage,
  PayrollTicketOutcome,
  PayrollTicketsSummary,
  PayrollTicketStatus,
  RateType,
  UpdatePayrollSettingsPayload,
} from './types';

export class PayrollApprovalRefusedError extends ApiClientError {
  reasons: ApprovalRefusalReason[];

  constructor(message: string, reasons: ApprovalRefusalReason[]) {
    super(message, 409, 'APPROVAL_REFUSED', false);
    this.reasons = reasons;
    Object.setPrototypeOf(this, PayrollApprovalRefusedError.prototype);
  }
}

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

  // ── Phase C & D: Periods, Runs, Daily Pay, Exceptions, Adjustments, Tickets ──

  listPeriods: (params?: {
    status?: PayrollPeriodStatus;
    from_date?: string;
    to_date?: string;
    limit?: number;
    offset?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set('status', params.status);
    if (params?.from_date) q.set('from_date', params.from_date);
    if (params?.to_date) q.set('to_date', params.to_date);
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.offset !== undefined) q.set('offset', String(params.offset));
    const qs = q.toString();
    return apiFetch<{ periods: PayrollPeriod[]; total: number }>(
      `/payroll/periods${qs ? `?${qs}` : ''}`
    );
  },

  getPeriodSummary: (periodId: string) =>
    apiFetch<PayrollPeriodSummaryResponse>(`/payroll/periods/${periodId}/summary`),

  getPeriodEmployeeBreakdown: (periodId: string, userId: string) =>
    apiFetch<{
      period: PayrollPeriod;
      employee: { id: string; name: string; email: string; branch_id: string | null };
      current_run: PayrollRunSummary | null;
      days: PayrollDailyPayRecord[];
      lines: PayrollStoredLine[];
      exceptions: PayrollExceptionRecord[];
      adjustments: PayrollAdjustmentRecord[];
      weekly_total_pence: number;
    }>(`/payroll/periods/${periodId}/employees/${userId}`),

  listPeriodRuns: (periodId: string) =>
    apiFetch<PayrollRunSummary[]>(`/payroll/periods/${periodId}/runs`),

  getRunById: (runId: string) => apiFetch<PayrollRunDetail>(`/payroll/runs/${runId}`),

  calculatePeriod: (periodId: string, requestId: string) =>
    apiFetch<{
      run: PayrollRunSummary;
      period: PayrollPeriod;
      changed_dates: PayrollChangedDateSummary[];
      open_exception_count: number;
      idempotent_replay: boolean;
    }>(`/payroll/periods/${periodId}/calculate`, {
      method: 'POST',
      body: JSON.stringify({ request_id: requestId }),
    }),

  approvePeriod: async (
    periodId: string,
    payload: { request_id: string; reason?: string }
  ): Promise<{ period: PayrollPeriod; idempotent_replay: boolean }> => {
    const token = getAccessToken();
    const res = await fetch(`/api/payroll/periods/${periodId}/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });

    if (res.status === 401) {
      // Fall back to standard apiFetch so silent token refresh runs
      return apiFetch<{ period: PayrollPeriod; idempotent_replay: boolean }>(
        `/payroll/periods/${periodId}/approve`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    }

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errObj = json?.error;
      if (errObj?.code === 'APPROVAL_REFUSED' && Array.isArray(errObj?.details?.reasons)) {
        throw new PayrollApprovalRefusedError(
          errObj.message || 'Approval refused',
          errObj.details.reasons
        );
      }
      throw new ApiClientError(
        errObj?.message || `Approval failed (${res.status})`,
        res.status,
        errObj?.code || `HTTP_${res.status}`,
        false
      );
    }
    return json.data !== undefined ? json.data : json;
  },

  approveAndLockPeriod: async (
    periodId: string,
    payload: { request_id: string; reason?: string }
  ): Promise<{ period: PayrollPeriod; idempotent_replay: boolean }> => {
    const token = getAccessToken();
    const res = await fetch(`/api/payroll/periods/${periodId}/approve-and-lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });

    if (res.status === 401) {
      return apiFetch<{ period: PayrollPeriod; idempotent_replay: boolean }>(
        `/payroll/periods/${periodId}/approve-and-lock`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    }

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errObj = json?.error;
      if (errObj?.code === 'APPROVAL_REFUSED' && Array.isArray(errObj?.details?.reasons)) {
        throw new PayrollApprovalRefusedError(
          errObj.message || 'Approval refused',
          errObj.details.reasons
        );
      }
      throw new ApiClientError(
        errObj?.message || `Approval failed (${res.status})`,
        res.status,
        errObj?.code || `HTTP_${res.status}`,
        false
      );
    }
    return json.data !== undefined ? json.data : json;
  },

  lockPeriod: (periodId: string, payload: { request_id: string; reason?: string }) =>
    apiFetch<{ period: PayrollPeriod; idempotent_replay: boolean }>(
      `/payroll/periods/${periodId}/lock`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  unlockPeriod: (periodId: string, payload: { request_id: string; reason: string }) =>
    apiFetch<{
      period: PayrollPeriod;
      new_run_id: string;
      new_run_number: number;
      idempotent_replay: boolean;
    }>(`/payroll/periods/${periodId}/unlock`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPeriodHistory: (periodId: string) =>
    apiFetch<{
      period: PayrollPeriod;
      history: PayrollPeriodHistoryEntry[];
      runs: PayrollRunSummary[];
    }>(`/payroll/periods/${periodId}/history`),

  listDailyPay: (params?: {
    date?: string;
    from_date?: string;
    to_date?: string;
    user_id?: string;
    period_id?: string;
    client_id?: string;
    branch_id?: string;
    status?: DailyPayRowStatus;
  }) => {
    const q = new URLSearchParams();
    if (params?.date) q.set('date', params.date);
    if (params?.from_date) q.set('from_date', params.from_date);
    if (params?.to_date) q.set('to_date', params.to_date);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.period_id) q.set('period_id', params.period_id);
    if (params?.client_id) q.set('client_id', params.client_id);
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.status) q.set('status', params.status);
    const qs = q.toString();
    return apiFetch<DailyPayOverviewResponse>(`/payroll/daily${qs ? `?${qs}` : ''}`);
  },

  listExceptions: (params?: {
    status?: string;
    type?: string;
    user_id?: string;
    period_id?: string;
    work_date?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set('status', params.status);
    if (params?.type) q.set('type', params.type);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.period_id) q.set('period_id', params.period_id);
    if (params?.work_date) q.set('work_date', params.work_date);
    const qs = q.toString();
    return apiFetch<PayrollExceptionRecord[]>(`/payroll/exceptions${qs ? `?${qs}` : ''}`);
  },

  resolveException: (
    exceptionId: string,
    payload: {
      request_id: string;
      action?: PayrollExceptionResolveAction;
      status?: 'open' | 'resolved' | 'ignored';
      owner_id?: string | null;
      payable_start_at?: string | null;
      payable_end_at?: string | null;
      resolution_note?: string | null;
      reason?: string | null;
    }
  ) =>
    apiFetch<{
      exception: PayrollExceptionRecord;
      adjustment: PayrollAdjustmentRecord | null;
      idempotent_replay: boolean;
    }>(`/payroll/exceptions/${exceptionId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  listAdjustments: (params?: {
    period_id?: string;
    user_id?: string;
    type?: PayrollAdjustmentType;
    work_date?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.period_id) q.set('period_id', params.period_id);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.type) q.set('type', params.type);
    if (params?.work_date) q.set('work_date', params.work_date);
    const qs = q.toString();
    return apiFetch<PayrollAdjustmentRecord[]>(
      `/payroll/adjustments${qs ? `?${qs}` : ''}`
    );
  },

  createAdjustment: (payload: {
    request_id: string;
    period_id?: string;
    user_id: string;
    work_date?: string;
    attendance_id?: string | null;
    type: PayrollAdjustmentType;
    minutes?: number | null;
    amount_pence?: number | null;
    payable_start_at?: string | null;
    payable_end_at?: string | null;
    reason: string;
  }) =>
    apiFetch<PayrollAdjustmentRecord>('/payroll/adjustments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reverseAdjustment: (adjustmentId: string, payload: { request_id: string; reason: string }) =>
    apiFetch<PayrollAdjustmentRecord>(`/payroll/adjustments/${adjustmentId}/reverse`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTicketsSummary: () => apiFetch<PayrollTicketsSummary>('/payroll/tickets/summary'),

  listTickets: (params?: {
    status?: PayrollTicketStatus;
    category?: PayrollTicketCategory;
    user_id?: string;
    period_id?: string;
    owner_id?: string;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set('status', params.status);
    if (params?.category) q.set('category', params.category);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.period_id) q.set('period_id', params.period_id);
    if (params?.owner_id) q.set('owner_id', params.owner_id);
    if (params?.search) q.set('search', params.search);
    const qs = q.toString();
    return apiFetch<PayrollTicket[]>(`/payroll/tickets${qs ? `?${qs}` : ''}`);
  },

  getTicketDetail: (ticketId: string) =>
    apiFetch<{
      ticket: PayrollTicket;
      messages: PayrollTicketMessage[];
      daily_calculation: { date: string | null; records: PayrollDailyPayRecord[] };
      linked_adjustment: PayrollAdjustmentRecord | null;
    }>(`/payroll/tickets/${ticketId}`),

  updateTicket: (
    ticketId: string,
    payload: {
      request_id: string;
      owner_id?: string | null;
      status?: 'OPEN' | 'IN_REVIEW' | 'ANSWERED' | 'REOPENED';
    }
  ) =>
    apiFetch<{ ticket: PayrollTicket; idempotent_replay: boolean }>(
      `/payroll/tickets/${ticketId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  addTicketMessage: (
    ticketId: string,
    payload: { request_id: string; message: string; files?: File[] }
  ) => {
    if (payload.files && payload.files.length > 0) {
      const fd = new FormData();
      fd.append('request_id', payload.request_id);
      fd.append('message', payload.message);
      for (const file of payload.files) {
        fd.append('files', file);
      }
      return apiFetch<{
        ticket: PayrollTicket;
        message: PayrollTicketMessage;
        idempotent_replay: boolean;
      }>(`/payroll/tickets/${ticketId}/messages`, {
        method: 'POST',
        body: fd,
      });
    }
    return apiFetch<{
      ticket: PayrollTicket;
      message: PayrollTicketMessage;
      idempotent_replay: boolean;
    }>(`/payroll/tickets/${ticketId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ request_id: payload.request_id, message: payload.message }),
    });
  },

  resolveTicket: (
    ticketId: string,
    payload: {
      request_id: string;
      outcome: PayrollTicketOutcome;
      note: string;
      linked_adjustment_id?: string | null;
      create_adjustment?: {
        type: PayrollAdjustmentType;
        work_date?: string;
        attendance_id?: string | null;
        minutes?: number | null;
        amount_pence?: number | null;
        payable_start_at?: string | null;
        payable_end_at?: string | null;
        reason?: string;
      };
    }
  ) =>
    apiFetch<{
      ticket: PayrollTicket;
      linked_adjustment: PayrollAdjustmentRecord | null;
      idempotent_replay: boolean;
    }>(`/payroll/tickets/${ticketId}/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listPeriodExports: (periodId: string) =>
    apiFetch<PayrollExportRecord[]>(`/payroll/periods/${periodId}/exports`),

  exportPeriodDownload: async (
    periodId: string,
    params: { format: PayrollExportFormat; include_id_number: boolean }
  ): Promise<{ fileName: string; checksum: string | null; exportId: string | null }> => {
    const q = new URLSearchParams();
    q.set('format', params.format);
    if (params.include_id_number) q.set('include_id_number', 'true');
    const fallbackExt = params.format === 'csv' ? 'zip' : 'xlsx';
    return downloadAuthorizedBinaryFile(
      `/api/payroll/periods/${periodId}/export?${q.toString()}`,
      `payroll-export.${fallbackExt}`
    );
  },

  downloadSavedExport: async (
    exportId: string,
    fallbackFileName: string
  ): Promise<{ fileName: string; checksum: string | null; exportId: string | null }> =>
    downloadAuthorizedBinaryFile(`/api/payroll/exports/${exportId}/download`, fallbackFileName),

  // ── Phase G: Billing Reconciliation ────────────────────────────────────────

  listBillingContracts: (params?: { clientId?: string; branchId?: string; as_of?: string }) => {
    const q = new URLSearchParams();
    if (params?.clientId) q.set('clientId', params.clientId);
    if (params?.branchId) q.set('branchId', params.branchId);
    if (params?.as_of) q.set('as_of', params.as_of);
    const qs = q.toString();
    return apiFetch<{
      as_of: string;
      branches: Array<{
        branch_id: string;
        branch_name: string;
        client_id: string | null;
        client_name: string | null;
        active_contract: PayrollClientContractRecord | null;
        history_count: number;
      }>;
    }>(`/payroll/billing/contracts${qs ? `?${qs}` : ''}`);
  },

  getBillingContractHistory: (branchId: string) =>
    apiFetch<{
      branch: { id: string; name: string; client_id: string | null; client_name: string | null };
      history: PayrollClientContractRecord[];
    }>(`/payroll/billing/contracts/${branchId}/history`),

  createBillingContract: (payload: {
    request_id: string;
    branch_id: string;
    client_rate_pence: number;
    currency?: string;
    mon_minutes: number;
    tue_minutes: number;
    wed_minutes: number;
    thu_minutes: number;
    fri_minutes: number;
    sat_minutes: number;
    sun_minutes: number;
    effective_from: string;
    reason: string;
  }) =>
    apiFetch<{ contract: PayrollClientContractRecord; idempotent_replay: boolean }>(
      '/payroll/billing/contracts',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  getBillingSummary: (params: {
    clientId: string;
    month?: string;
    from?: string;
    to?: string;
  }) => {
    const q = new URLSearchParams();
    q.set('clientId', params.clientId);
    if (params.month) q.set('month', params.month);
    if (params.from) q.set('from', params.from);
    if (params.to) q.set('to', params.to);
    return apiFetch<PayrollBillingSummaryResponse>(`/payroll/billing/summary?${q.toString()}`);
  },

  saveBillingExplanation: (
    branchId: string,
    date: string,
    payload: {
      request_id: string;
      category: BillingVarianceCategory;
      note: string;
    }
  ) =>
    apiFetch<{ day: PayrollBillingDaySummary; idempotent_replay: boolean }>(
      `/payroll/billing/days/${branchId}/${date}/explanation`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  markBillingExtraHours: (
    branchId: string,
    date: string,
    payload: {
      request_id: string;
      extra_minutes: number;
      note: string;
    }
  ) =>
    apiFetch<{ day: PayrollBillingDaySummary; idempotent_replay: boolean }>(
      `/payroll/billing/days/${branchId}/${date}/extra-hours`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  exportBillingDownload: async (params: {
    clientId: string;
    month: string;
    format: 'xlsx' | 'pdf';
  }): Promise<{ fileName: string; checksum: string | null; exportId: string | null }> => {
    const q = new URLSearchParams();
    q.set('clientId', params.clientId);
    q.set('month', params.month);
    q.set('format', params.format);
    return downloadAuthorizedBinaryFile(
      `/api/payroll/billing/export?${q.toString()}`,
      `billing-${params.month}.${params.format}`
    );
  },

  listBillingExports: (params?: { clientId?: string; month?: string }) => {
    const q = new URLSearchParams();
    if (params?.clientId) q.set('clientId', params.clientId);
    if (params?.month) q.set('month', params.month);
    const qs = q.toString();
    return apiFetch<PayrollExportRecord[]>(`/payroll/billing/exports${qs ? `?${qs}` : ''}`);
  },

  // ── Live Salary Tracking & Real-Time SSE Sync ──────────────────────────────

  getLivePayroll: (params?: { client_id?: string; branch_id?: string }) => {
    const q = new URLSearchParams();
    if (params?.client_id) q.set('client_id', params.client_id);
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    const qs = q.toString();
    return apiFetch<AdminLivePayrollResponse>(`/payroll/live${qs ? `?${qs}` : ''}`);
  },

  subscribePayrollEvents: (onEvent: (event: PayrollRealtimeEvent) => void): (() => void) => {
    let closed = false;
    let controller: AbortController | null = null;
    let retryTimer: number | null = null;

    const connect = async () => {
      if (closed) return;
      const token = getAccessToken();
      if (!token) return;

      controller = new AbortController();
      try {
        const res = await fetch('/api/payroll/events/stream', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`SSE status ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine.slice(5).trim());
              if (parsed && parsed.type) {
                onEvent(parsed as PayrollRealtimeEvent);
              }
            } catch {
              // Ignore non-JSON heartbeat/connected frames
            }
          }
        }
      } catch {
        // Reconnect gently unless unmounted
      }

      if (!closed) {
        retryTimer = window.setTimeout(connect, 5000);
      }
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      controller?.abort();
    };
  },
};

async function downloadAuthorizedBinaryFile(
  url: string,
  fallbackFileName: string
): Promise<{ fileName: string; checksum: string | null; exportId: string | null }> {
  const performFetch = (token: string | null) =>
    fetch(url, {
      method: 'GET',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

  let res = await performFetch(getAccessToken());

  if (res.status === 401) {
    const rt = getRefreshToken();
    if (rt) {
      const refreshRes = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (refreshRes.ok) {
        const refreshJson = await refreshRes.json().catch(() => null);
        if (refreshJson?.data?.accessToken) {
          setAuthSession(refreshJson.data);
          res = await performFetch(refreshJson.data.accessToken);
        }
      }
    }
  }

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    const errObj = errJson?.error;
    throw new ApiClientError(
      errObj?.message || `Download failed (${res.status})`,
      res.status,
      errObj?.code || `HTTP_${res.status}`,
      false
    );
  }

  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="?([^"]+)"?/i);
  const fileName = match?.[1] || fallbackFileName;
  const checksum = res.headers.get('x-payroll-export-checksum');
  const exportId = res.headers.get('x-payroll-export-id');

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return { fileName, checksum, exportId };
}
