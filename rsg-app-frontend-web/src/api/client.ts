/**
 * RSG API Client - centralized fetch wrapper with JWT auto-refresh.
 * ALL backend calls are routed through the /api prefix so Vite can proxy
 * them cleanly without colliding with frontend routes.
 */

import { getActiveLocationTimeZone } from '../utils/timezone';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'manager' | 'employee';
  status: 'active' | 'suspended';
  branch_id?: string | null;
  managerial_access?: boolean;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export class ApiClientError extends Error {
  status?: number;
  code?: string;
  isNetworkError: boolean;

  constructor(
    message: string,
    status?: number,
    code?: string,
    isNetworkError: boolean = false
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.isNetworkError = isNetworkError;
    Object.setPrototypeOf(this, ApiClientError.prototype);
  }
}

// ─── Token Storage ───────────────────────────────────────────────────────────
const ACCESS_TOKEN_KEY = 'rsg_access_token';
const REFRESH_TOKEN_KEY = 'rsg_refresh_token';
const USER_KEY = 'rsg_user';

export const getAccessToken = (): string | null =>
  localStorage.getItem(ACCESS_TOKEN_KEY);
export const getRefreshToken = (): string | null =>
  localStorage.getItem(REFRESH_TOKEN_KEY);
export const getStoredUser = (): User | null => {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};
export const setAuthSession = (auth: AuthResponse) => {
  localStorage.setItem(ACCESS_TOKEN_KEY, auth.accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, auth.refreshToken);
  localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
};
export const clearAuthSession = () => {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
};

// ─── Refresh Token Queuing ────────────────────────────────────────────────────
let isRefreshing = false;
let refreshSubscribers: ((token: string) => void)[] = [];

const subscribeTokenRefresh = (cb: (token: string) => void) =>
  refreshSubscribers.push(cb);
const onRefreshed = (token: string) => {
  refreshSubscribers.forEach((cb) => cb(token));
  refreshSubscribers = [];
};

// ─── API Base URL ─────────────────────────────────────────────────────────────
// Always /api — Vite strips it before forwarding to the backend.
const API_BASE = '/api';

/**
 * Core fetch wrapper.
 * - Prepends /api to every relative path.
 * - Injects Bearer token from localStorage.
 * - On 401, attempts silent token refresh once, then queues concurrent requests.
 * - On refresh failure, clears session and dispatches rsg:unauthorized.
 */
export async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  // Build the full URL: always route through /api
  const fullUrl = endpoint.startsWith('http')
    ? endpoint
    : `${API_BASE}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const makeHeaders = (token?: string | null): Headers => {
    const h = new Headers(options.headers || {});
    const t = token ?? getAccessToken();
    if (t && !h.has('Authorization')) {
      h.set('Authorization', `Bearer ${t}`);
    }
    if (!(options.body instanceof FormData) && !h.has('Content-Type')) {
      h.set('Content-Type', 'application/json');
    }
    if (!h.has('X-Client-Timezone')) {
      h.set('X-Client-Timezone', getActiveLocationTimeZone());
    }
    return h;
  };

  // ── First attempt ──────────────────────────────────────────────────────────
  let response: Response;
  try {
    response = await fetch(fullUrl, { ...options, headers: makeHeaders() });
  } catch {
    throw new ApiClientError(
      'Unable to connect to the server. Check your connection and try again.',
      0,
      'NETWORK_ERROR',
      true
    );
  }

  // ── 401 → try silent token refresh ────────────────────────────────────────
  const isAuthEndpoint =
    endpoint.includes('/auth/login') || endpoint.includes('/auth/refresh');

  if (response.status === 401 && !isAuthEndpoint) {
    const refreshToken = getRefreshToken();

    if (!refreshToken) {
      clearAuthSession();
      window.dispatchEvent(new Event('rsg:unauthorized'));
      throw new ApiClientError(
        'Authentication expired. Please log in again.',
        401,
        'AUTH_EXPIRED',
        false
      );
    }

    let retryToken: string;
    if (!isRefreshing) {
      isRefreshing = true;
      try {
        const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!refreshRes.ok) throw new Error('refresh failed');

        const rd = await refreshRes.json();
        const newAccess: string = rd.data.accessToken;
        const newRefresh: string | undefined = rd.data.refreshToken;

        localStorage.setItem(ACCESS_TOKEN_KEY, newAccess);
        if (newRefresh) localStorage.setItem(REFRESH_TOKEN_KEY, newRefresh);

        isRefreshing = false;
        retryToken = newAccess;
        onRefreshed(newAccess);
      } catch {
        isRefreshing = false;
        refreshSubscribers = [];
        clearAuthSession();
        window.dispatchEvent(new Event('rsg:unauthorized'));
        throw new ApiClientError(
          'Session expired. Please log in again.',
          401,
          'SESSION_EXPIRED',
          false
        );
      }
    } else {
      // Wait for the in-flight refresh to finish
      retryToken = await new Promise<string>((resolve) => {
        subscribeTokenRefresh((t) => resolve(t));
      });
    }

    try {
      response = await fetch(fullUrl, {
        ...options,
        headers: makeHeaders(retryToken),
      });
    } catch {
      throw new ApiClientError(
        'Unable to connect to the backend server after token refresh.',
        0,
        'NETWORK_ERROR',
        true
      );
    }
  }

  // ── Error responses ───────────────────────────────────────────────────────
  if (!response.ok) {
    if ([502, 503, 504].includes(response.status)) {
      throw new ApiClientError(
        `Server unavailable (${response.status}). Please try again shortly.`,
        response.status,
        'SERVER_UNAVAILABLE',
        true
      );
    }

    let errorMsg = `Request failed (${response.status})`;
    let errorCode = `HTTP_${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson.error?.message) {
        errorMsg = errJson.error.message;
        errorCode = errJson.error.code || errorCode;
      } else if (errJson.message) {
        errorMsg = errJson.message;
      }
    } catch {
      // non-JSON error body
    }
    throw new ApiClientError(errorMsg, response.status, errorCode, false);
  }

  // ── Binary downloads ──────────────────────────────────────────────────────
  const ct = response.headers.get('content-type') || '';
  if (
    ct.includes('application/vnd.openxmlformats') ||
    ct.includes('image/') ||
    ct.includes('application/octet-stream')
  ) {
    return (await response.blob()) as unknown as T;
  }

  // ── JSON response ─────────────────────────────────────────────────────────
  const json = await response.json();
  // Unwrap { success: true, data: ... } envelope if present
  return json.data !== undefined ? json.data : json;
}

// ─── API Surface ──────────────────────────────────────────────────────────────
export const api = {
  // ── Auth ──────────────────────────────────────────────────────────────────
  login: (data: { email: string; password: string; client_type?: string }) =>
    apiFetch<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ ...data, client_type: 'web' }),
    }),
  logout: () => {
    const refreshToken = getRefreshToken();
    return apiFetch('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  },
  changePassword: (data: { current_password: string; new_password: string }) =>
    apiFetch<{ message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // ── Dashboard ─────────────────────────────────────────────────────────────
  getDashboardStats: () => apiFetch<any>('/management/dashboard'),

  // ── Clients ──────────────────────────────────────────────────────────────
  getClients: (params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    industry?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.search) q.set('search', params.search);
    if (params?.status) q.set('status', params.status);
    if (params?.industry) q.set('industry', params.industry);
    return apiFetch<any>(`/clients?${q}`);
  },
  getClient: (id: string) => apiFetch<any>(`/clients/${id}`),
  createClient: (data: any) =>
    apiFetch<any>('/clients', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateClient: (id: string, data: any) =>
    apiFetch<any>(`/clients/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  archiveClient: (id: string) =>
    apiFetch<any>(`/clients/${id}/archive`, {
      method: 'PATCH',
    }),
  uploadClientPhoto: (file: File) => {
    const fd = new FormData();
    fd.append('photo', file);
    return apiFetch<{ photo_url: string }>('/clients/upload-photo', {
      method: 'POST',
      body: fd,
    });
  },

  // ── Branches ─────────────────────────────────────────────────────────────
  getBranches: (params?: {
    page?: number;
    limit?: number;
    search?: string;
    client_id?: string;
    is_active?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.search) q.set('search', params.search);
    if (params?.client_id) q.set('client_id', params.client_id);
    if (params?.is_active !== undefined)
      q.set('is_active', String(params.is_active));
    return apiFetch<any>(`/branches?${q}`);
  },
  getBranch: (id: string) => apiFetch<any>(`/branches/${id}`),
  detectBranchTimezone: (lat: number, lng: number) =>
    apiFetch<{
      timeZone: string;
      timezone: string;
      timeZoneLabel: string;
      source: string;
    }>(`/branches/detect-timezone?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`),
  createBranch: (data: any) =>
    apiFetch<any>('/branches', { method: 'POST', body: JSON.stringify(data) }),
  updateBranch: (id: string, data: any) =>
    apiFetch<any>(`/branches/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  disableBranch: (id: string) =>
    apiFetch<any>(`/branches/${id}/disable`, { method: 'PATCH' }),
  enableBranch: (id: string) =>
    apiFetch<any>(`/branches/${id}/enable`, { method: 'PATCH' }),
  deleteBranch: (id: string, data?: { reason?: string }) =>
    apiFetch<any>(`/branches/${id}`, {
      method: 'DELETE',
      body: JSON.stringify(data || {}),
    }),
  restoreBranch: (id: string) =>
    apiFetch<any>(`/branches/${id}/restore`, {
      method: 'POST',
    }),
  getBranchHistory: (params?: {
    page?: number;
    limit?: number;
    client_id?: string;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.client_id) q.set('client_id', params.client_id);
    if (params?.search) q.set('search', params.search);
    return apiFetch<any>(`/branches/history?${q}`);
  },

  // ── Employees ────────────────────────────────────────────────────────────
  getEmployees: (params?: {
    page?: number;
    limit?: number;
    branch_id?: string;
    status?: string;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.status) q.set('status', params.status);
    if (params?.search) q.set('search', params.search);
    return apiFetch<any>(`/employees?${q}`);
  },
  getEmployee: (id: string) => apiFetch<any>(`/employees/${id}`),
  createEmployee: (data: any) =>
    apiFetch<any>('/employees', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateEmployee: (id: string, data: any) =>
    apiFetch<any>(`/employees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  uploadEmployeePhoto: (file: File) => {
    const fd = new FormData();
    fd.append('photo', file);
    return apiFetch<{ photo_url: string }>('/employees/upload-photo', {
      method: 'POST',
      body: fd,
    });
  },
  uploadEmployeeDocument: (file: File) => {
    const fd = new FormData();
    fd.append('documents', file);
    return apiFetch<{ documents: Array<{ name: string; file_name: string; file_url: string; file_type: string; file_size: number }> }>('/employees/upload-document', {
      method: 'POST',
      body: fd,
    });
  },
  deleteEmployeeDocument: (employeeId: string, documentId: string) =>
    apiFetch<any>(`/employees/${employeeId}/documents/${documentId}`, {
      method: 'DELETE',
    }),
  updateEmployeeStatus: (id: string, status: 'active' | 'suspended') =>
    apiFetch<any>(`/employees/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  resetEmployeePassword: (id: string, password: string) =>
    apiFetch<any>(`/employees/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  unlockEmployee: (id: string) =>
    apiFetch<any>(`/employees/${id}/unlock`, {
      method: 'POST',
    }),
  setManagerialAccess: (id: string, managerial_access: boolean) =>
    apiFetch<any>(`/employees/${id}/managerial-access`, {
      method: 'PATCH',
      body: JSON.stringify({ managerial_access }),
    }),
  exportEmployeesExcel: (params?: {
    branch_id?: string;
    client_id?: string;
    status?: string;
    role?: string;
    position?: string;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.client_id) q.set('client_id', params.client_id);
    if (params?.status) q.set('status', params.status);
    if (params?.role) q.set('role', params.role);
    if (params?.position) q.set('position', params.position);
    if (params?.search) q.set('search', params.search);
    const qs = q.toString();
    return apiFetch<Blob>(`/employees/export${qs ? `?${qs}` : ''}`);
  },
  downloadEmployeeTemplate: () => apiFetch<Blob>('/employees/template'),
  importEmployeesExcel: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append(
      'request_id',
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `emp-import-${Date.now()}`
    );
    return apiFetch<{
      totalRows: number;
      importedCount: number;
      failedCount: number;
      created: Array<{
        row: number;
        id: string;
        name: string;
        email: string;
        username: string | null;
        role: string;
        status: string;
      }>;
      errors: Array<{
        row: number;
        name?: string;
        email?: string;
        errors: string[];
      }>;
    }>('/employees/import', { method: 'POST', body: fd });
  },

  // ── Shifts ───────────────────────────────────────────────────────────────
  getShifts: (params?: {
    branch_id?: string;
    is_active?: boolean;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.is_active !== undefined)
      q.set('is_active', String(params.is_active));
    if (params?.search) q.set('search', params.search);
    return apiFetch<any>(`/shifts?${q}`);
  },
  createShift: (data: any) =>
    apiFetch<any>('/shifts', { method: 'POST', body: JSON.stringify(data) }),
  updateShift: (id: string, data: any) =>
    apiFetch<any>(`/shifts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  disableShift: (id: string) =>
    apiFetch<any>(`/shifts/${id}/disable`, { method: 'PATCH' }),
  enableShift: (id: string) =>
    apiFetch<any>(`/shifts/${id}/enable`, { method: 'PATCH' }),
  assignShift: (shiftId: string, data: any) =>
    apiFetch<any>(`/shifts/${shiftId}/assign`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  downloadShiftTemplate: () => apiFetch<Blob>('/shifts/template'),
  importShiftsExcel: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<any>('/shifts/import', { method: 'POST', body: fd });
  },
  removeAssignment: (
    shiftId: string,
    assignmentId: string,
    data: { scope: 'single_day' | 'future_days'; date: string; reason?: string | null }
  ) =>
    apiFetch<any>(`/shifts/${shiftId}/assignments/${assignmentId}/remove`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deleteShift: (shiftId: string, data?: { reason?: string | null }) =>
    apiFetch<any>(`/shifts/${shiftId}`, {
      method: 'DELETE',
      body: JSON.stringify(data || {}),
    }),
  restoreShift: (shiftId: string) =>
    apiFetch<any>(`/shifts/${shiftId}/restore`, {
      method: 'POST',
    }),
  getShiftHistory: (params?: {
    page?: number;
    limit?: number;
    search?: string;
    date?: string;
    type?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.search) q.set('search', params.search);
    if (params?.date) q.set('date', params.date);
    if (params?.type) q.set('type', params.type);
    return apiFetch<any>(`/shifts/history?${q}`);
  },

  // ── Attendance ────────────────────────────────────────────────────────────
  getAttendance: (params?: {
    page?: number;
    limit?: number;
    branch_id?: string;
    user_id?: string;
    start_date?: string;
    end_date?: string;
    status?: string;
    group_by_day?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.start_date) q.set('start_date', params.start_date);
    if (params?.end_date) q.set('end_date', params.end_date);
    if (params?.status) q.set('status', params.status);
    if (params?.group_by_day) q.set('group_by_day', 'true');
    return apiFetch<any>(`/attendance?${q}`);
  },
  getActiveAttendance: (branchId?: string) => {
    const q = branchId ? `?branch_id=${branchId}` : '';
    return apiFetch<any[]>(`/attendance/active${q}`);
  },
  createManualAttendance: (data: any) =>
    apiFetch<any>('/attendance/manual', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  forceCheckout: (id: string) =>
    apiFetch<any>(`/attendance/${id}/force-checkout`, { method: 'POST' }),
  unlockCheckin: (id: string) =>
    apiFetch<any>(`/attendance/${id}/unlock-checkin`, { method: 'POST' }),
  deleteAttendance: (id: string) =>
    apiFetch<any>(`/attendance/${id}`, { method: 'DELETE' }),

  // ── Patrol ────────────────────────────────────────────────────────────────
  getPatrolQrs: (branchId?: string, isActive?: boolean) => {
    const q = new URLSearchParams();
    if (branchId) q.set('branch_id', branchId);
    if (isActive !== undefined) q.set('is_active', String(isActive));
    return apiFetch<any[]>(`/patrol/qrs?${q}`);
  },
  createPatrolQr: (data: any) =>
    apiFetch<any>('/patrol/qrs', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getPatrolQrImageBlob: (id: string) =>
    apiFetch<Blob>(`/patrol/qrs/${id}/image`),
  getPatrolLogs: (params?: {
    page?: number;
    limit?: number;
    branch_id?: string;
    qr_id?: string;
    user_id?: string;
    is_anomaly?: boolean;
    start_date?: string;
    end_date?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.qr_id) q.set('qr_id', params.qr_id);
    if (params?.user_id) q.set('user_id', params.user_id);
    if (params?.is_anomaly !== undefined)
      q.set('is_anomaly', String(params.is_anomaly));
    if (params?.start_date) q.set('start_date', params.start_date);
    if (params?.end_date) q.set('end_date', params.end_date);
    return apiFetch<any>(`/patrol/logs?${q}`);
  },
  exportPatrolLogsExcel: (params?: {
    branch_id?: string;
    is_anomaly?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.is_anomaly !== undefined)
      q.set('is_anomaly', String(params.is_anomaly));
    return apiFetch<Blob>(`/patrol/logs/export?${q}`);
  },

  // ── Alerts ────────────────────────────────────────────────────────────────
  getAlerts: (params?: { branch_id?: string; status?: string }) => {
    const q = new URLSearchParams();
    if (params?.branch_id) q.set('branch_id', params.branch_id);
    if (params?.status) q.set('status', params.status);
    return apiFetch<any[]>(`/management/alerts?${q}`);
  },
  updateAlertStatus: (id: string, status: 'acknowledged' | 'resolved') =>
    apiFetch<any>(`/management/alerts/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
};
