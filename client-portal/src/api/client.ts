import {
  ClientUser,
  ClientDashboardData,
  ClientBranchItem,
  ClientAttendanceResponse,
  ClientPatrolLogItem,
  ClientApprovedIncidentItem,
  ClientRequestItem,
  ClientAccessLogItem,
} from '../types';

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
const ACCESS_TOKEN_KEY = 'rsg_client_access_token';
const REFRESH_TOKEN_KEY = 'rsg_client_refresh_token';
const CLIENT_USER_KEY = 'rsg_client_user';

export const getAccessToken = (): string | null =>
  localStorage.getItem(ACCESS_TOKEN_KEY) || localStorage.getItem('token') || localStorage.getItem('accessToken');

export const getRefreshToken = (): string | null =>
  localStorage.getItem(REFRESH_TOKEN_KEY) || localStorage.getItem('refreshToken');

export const getStoredClientUser = (): ClientUser | null => {
  const raw = localStorage.getItem(CLIENT_USER_KEY) || localStorage.getItem('user') || localStorage.getItem('client');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const setClientAuthSession = (auth: {
  accessToken?: string;
  token?: string;
  refreshToken?: string;
  client?: ClientUser | null;
  user?: ClientUser | null;
}) => {
  const token = auth.accessToken || auth.token || '';
  const refreshToken = auth.refreshToken || '';
  const user = auth.client || auth.user || null;

  if (token) {
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
    localStorage.setItem('token', token);
  }
  if (refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
  if (user) {
    const serialized = JSON.stringify(user);
    localStorage.setItem(CLIENT_USER_KEY, serialized);
    localStorage.setItem('user', serialized);
  }
};

export const clearClientAuthSession = () => {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem('token');
  localStorage.removeItem('accessToken');
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem('refreshToken');
  localStorage.removeItem(CLIENT_USER_KEY);
  localStorage.removeItem('user');
  localStorage.removeItem('client');
};

// ─── Refresh Token Queuing ────────────────────────────────────────────────────
let isRefreshing = false;
let refreshSubscribers: Array<{ resolve: (token: string) => void; reject: (err: Error) => void }> = [];

const subscribeTokenRefresh = () =>
  new Promise<string>((resolve, reject) => {
    refreshSubscribers.push({ resolve, reject });
  });
const onRefreshed = (token: string) => {
  refreshSubscribers.forEach((sub) => sub.resolve(token));
  refreshSubscribers = [];
};
const onRefreshFailed = (err: Error) => {
  refreshSubscribers.forEach((sub) => sub.reject(err));
  refreshSubscribers = [];
};

// Vite dev server proxies /api and /client to http://127.0.0.1:4000
const API_BASE = '/api';

export async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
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
    return h;
  };

  let response: Response;
  try {
    response = await fetch(fullUrl, { ...options, headers: makeHeaders() });
  } catch {
    throw new ApiClientError(
      'Unable to connect to the backend server. Please verify your connection or that the service is running.',
      0,
      'NETWORK_ERROR',
      true
    );
  }

  // Handle 401 Silent Token Refresh ONLY for expired tokens on protected routes
  const isAuthEndpoint =
    endpoint.includes('/client/auth/login') ||
    endpoint.includes('/client/auth/refresh') ||
    endpoint.includes('/client/auth/logout') ||
    endpoint.includes('/client/auth/forgot-password') ||
    endpoint.includes('/client/auth/reset-password');

  if (response.status === 401 && !isAuthEndpoint) {
    const refreshToken = getRefreshToken();

    if (!refreshToken) {
      clearClientAuthSession();
      window.dispatchEvent(new Event('rsg:client-unauthorized'));
      throw new ApiClientError(
        'Client session expired. Please log in again.',
        401,
        'SESSION_EXPIRED',
        false
      );
    }

    let retryToken: string;
    if (!isRefreshing) {
      isRefreshing = true;
      try {
        const refreshRes = await fetch(`${API_BASE}/client/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });

        if (!refreshRes.ok) throw new Error('refresh failed');

        const rd = await refreshRes.json();
        const refreshData = rd.data !== undefined ? rd.data : rd;
        const newAccess: string = refreshData.accessToken || refreshData.token;
        const newRefresh: string | undefined = refreshData.refreshToken;

        if (newAccess) {
          localStorage.setItem(ACCESS_TOKEN_KEY, newAccess);
          localStorage.setItem('token', newAccess);
        }
        if (newRefresh) {
          localStorage.setItem(REFRESH_TOKEN_KEY, newRefresh);
        }

        isRefreshing = false;
        retryToken = newAccess;
        onRefreshed(newAccess);
      } catch {
        isRefreshing = false;
        clearClientAuthSession();
        window.dispatchEvent(new Event('rsg:client-unauthorized'));
        const sessionErr = new ApiClientError(
          'Client session expired. Please log in again.',
          401,
          'SESSION_EXPIRED',
          false
        );
        onRefreshFailed(sessionErr);
        throw sessionErr;
      }
    } else {
      retryToken = await subscribeTokenRefresh();
    }

    try {
      response = await fetch(fullUrl, {
        ...options,
        headers: makeHeaders(retryToken),
      });
    } catch {
      throw new ApiClientError(
        'Unable to connect to the server after token refresh.',
        0,
        'NETWORK_ERROR',
        true
      );
    }
  }

  // Error responses
  if (!response.ok) {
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
      // non-JSON error
    }
    throw new ApiClientError(errorMsg, response.status, errorCode, false);
  }

  // Binary downloads
  const ct = response.headers.get('content-type') || '';
  if (
    ct.includes('application/pdf') ||
    ct.includes('application/vnd.openxmlformats') ||
    ct.includes('application/octet-stream')
  ) {
    return (await response.blob()) as unknown as T;
  }

  const json = await response.json();
  return json.data !== undefined ? json.data : json;
}

// ─── Client Portal API Client ────────────────────────────────────────────────
export const clientApi = {
  // 1. Auth APIs
  login: async (email: string, password: string) => {
    const raw = await apiFetch<any>('/client/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    const payload = raw?.data !== undefined ? raw.data : raw;
    const accessToken: string = payload.accessToken || payload.token || '';
    const refreshToken: string = payload.refreshToken || '';
    const client: ClientUser = payload.client || payload.user || payload;

    return {
      accessToken,
      token: accessToken,
      refreshToken,
      client,
      user: client,
    };
  },

  logout: async () => {
    const refreshToken = getRefreshToken();
    try {
      if (refreshToken) {
        await apiFetch('/client/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        });
      }
    } finally {
      clearClientAuthSession();
    }
  },

  forgotPassword: async (email: string) => {
    return apiFetch<{ message: string }>('/client/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  resetPassword: async (token: string, password: string) => {
    return apiFetch<{ message: string }>('/client/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    });
  },

  getMe: async () => {
    const raw = await apiFetch<any>('/client/auth/me');
    const data = raw?.data !== undefined ? raw.data : raw;
    return (data?.client || data?.user || data) as ClientUser;
  },

  // 2. Read-Only APIs
  getDashboard: async () => {
    return apiFetch<ClientDashboardData>('/client/dashboard');
  },

  getBranches: async () => {
    return apiFetch<ClientBranchItem[]>('/client/branches');
  },

  getAttendance: async (params?: { start_date?: string; end_date?: string; branch_id?: string }) => {
    const q = new URLSearchParams();
    if (params?.start_date) q.append('start_date', params.start_date);
    if (params?.end_date) q.append('end_date', params.end_date);
    if (params?.branch_id) q.append('branch_id', params.branch_id);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return apiFetch<ClientAttendanceResponse>(`/client/attendance${qs}`);
  },

  getPatrols: async (params?: { start_date?: string; end_date?: string; branch_id?: string }) => {
    const q = new URLSearchParams();
    if (params?.start_date) q.append('start_date', params.start_date);
    if (params?.end_date) q.append('end_date', params.end_date);
    if (params?.branch_id) q.append('branch_id', params.branch_id);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return apiFetch<{ items: ClientPatrolLogItem[]; disclaimer: string; total: number }>(
      `/client/patrol${qs}`
    );
  },

  getIncidents: async (params?: {
    start_date?: string;
    end_date?: string;
    branch_id?: string;
    severity?: string;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.start_date) q.append('start_date', params.start_date);
    if (params?.end_date) q.append('end_date', params.end_date);
    if (params?.branch_id) q.append('branch_id', params.branch_id);
    if (params?.severity) q.append('severity', params.severity);
    if (params?.search) q.append('search', params.search);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return apiFetch<ClientApprovedIncidentItem[]>(`/client/incidents${qs}`);
  },

  getIncidentById: async (id: string) => {
    return apiFetch<ClientApprovedIncidentItem>(`/client/incidents/${id}`);
  },

  downloadIncidentPdf: async (id: string) => {
    return apiFetch<Blob>(`/client/incidents/${id}/pdf`);
  },

  downloadMonthlyReport: async (month?: string, format: 'pdf' | 'excel' = 'pdf') => {
    const q = new URLSearchParams();
    if (month) q.append('month', month);
    q.append('format', format);
    return apiFetch<Blob>(`/client/reports/monthly?${q.toString()}`);
  },

  // 3. Requests
  createRequest: async (data: {
    branch_id?: string | null;
    incident_id?: string | null;
    type: 'comment' | 'action_request';
    title: string;
    message: string;
  }) => {
    return apiFetch<ClientRequestItem>('/client/requests', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getRequests: async () => {
    return apiFetch<ClientRequestItem[]>('/client/requests');
  },

  // 4. Access Logs
  getAccessLogs: async () => {
    return apiFetch<ClientAccessLogItem[]>('/client/access-logs');
  },
};
