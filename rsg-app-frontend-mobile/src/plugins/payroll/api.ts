import { apiClient, apiFetch, ApiError } from '../../api/client';
import { API_URL } from '../../config';
import type {
  GuardDaysResponse,
  GuardPeriodDetailResponse,
  GuardPeriodSummary,
  LocalPayQueryAttachment,
  PayQueryCategory,
  PayQueryMessage,
  PayQueryStatus,
  PayQueryTicket,
} from './types';

export function formatPayrollApiError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) {
      return err.message || 'Access denied: you can only view or query your own pay.';
    }
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function isForbiddenPayrollError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403;
}

export function getPayrollAttachmentUrl(fileUrl: string): string {
  if (!fileUrl) return '';
  if (fileUrl.startsWith('http://') || fileUrl.startsWith('https://')) {
    return fileUrl;
  }
  const base = API_URL.replace(/\/+$/, '');
  const rel = fileUrl.startsWith('/') ? fileUrl : `/${fileUrl}`;
  return `${base}${rel}`;
}

export const payrollMobileApi = {
  getMyDays: async (from: string, to: string): Promise<GuardDaysResponse> => {
    const q = new URLSearchParams({ from, to });
    return apiFetch<GuardDaysResponse>(`/payroll/me/days?${q.toString()}`);
  },

  getMyPeriods: async (limit = 25, offset = 0): Promise<{ periods: GuardPeriodSummary[] }> => {
    const q = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    return apiFetch<{ periods: GuardPeriodSummary[] }>(`/payroll/me/periods?${q.toString()}`);
  },

  getMyPeriodDetail: async (periodId: string): Promise<GuardPeriodDetailResponse> => {
    return apiFetch<GuardPeriodDetailResponse>(`/payroll/me/periods/${periodId}`);
  },

  listMyTickets: async (params?: {
    status?: PayQueryStatus;
    category?: PayQueryCategory;
    period_id?: string;
  }): Promise<PayQueryTicket[]> => {
    const q = new URLSearchParams();
    if (params?.status) q.set('status', params.status);
    if (params?.category) q.set('category', params.category);
    if (params?.period_id) q.set('period_id', params.period_id);
    const qs = q.toString();
    return apiFetch<PayQueryTicket[]>(`/payroll/me/tickets${qs ? `?${qs}` : ''}`);
  },

  getMyTicketDetail: async (
    ticketId: string
  ): Promise<{ ticket: PayQueryTicket; messages: PayQueryMessage[] }> => {
    return apiFetch<{ ticket: PayQueryTicket; messages: PayQueryMessage[] }>(
      `/payroll/me/tickets/${ticketId}`
    );
  },

  createMyTicket: async (
    payload: {
      request_id: string;
      category: PayQueryCategory;
      work_date?: string | null;
      period_id?: string | null;
      subject?: string;
      message: string;
      attachments?: LocalPayQueryAttachment[];
    },
    onProgress?: (pct: number) => void
  ): Promise<{
    ticket: PayQueryTicket;
    messages: PayQueryMessage[];
    idempotent_replay: boolean;
  }> => {
    const files = payload.attachments || [];
    if (files.length === 0) {
      return apiFetch(`/payroll/me/tickets`, {
        method: 'POST',
        body: {
          request_id: payload.request_id,
          category: payload.category,
          ...(payload.work_date ? { work_date: payload.work_date } : {}),
          ...(payload.period_id ? { period_id: payload.period_id } : {}),
          ...(payload.subject?.trim() ? { subject: payload.subject.trim() } : {}),
          message: payload.message.trim(),
        },
      });
    }

    const fd = new FormData();
    fd.append('request_id', payload.request_id);
    fd.append('category', payload.category);
    if (payload.work_date) fd.append('work_date', payload.work_date);
    if (payload.period_id) fd.append('period_id', payload.period_id);
    if (payload.subject?.trim()) fd.append('subject', payload.subject.trim());
    fd.append('message', payload.message.trim());

    for (const file of files) {
      fd.append('files', {
        uri: file.uri,
        name: file.name,
        type: file.type,
      } as any);
    }

    const res = await apiClient.post('/payroll/me/tickets', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (evt) => {
        if (evt.total && evt.total > 0) {
          onProgress?.(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
        }
      },
    });
    return res.data?.data ?? res.data;
  },

  replyToMyTicket: async (
    ticketId: string,
    payload: {
      request_id: string;
      message: string;
      attachments?: LocalPayQueryAttachment[];
    },
    onProgress?: (pct: number) => void
  ): Promise<{
    ticket: PayQueryTicket;
    message: PayQueryMessage;
    idempotent_replay: boolean;
  }> => {
    const files = payload.attachments || [];
    if (files.length === 0) {
      return apiFetch(`/payroll/me/tickets/${ticketId}/messages`, {
        method: 'POST',
        body: {
          request_id: payload.request_id,
          message: payload.message.trim(),
        },
      });
    }

    const fd = new FormData();
    fd.append('request_id', payload.request_id);
    fd.append('message', payload.message.trim());
    for (const file of files) {
      fd.append('files', {
        uri: file.uri,
        name: file.name,
        type: file.type,
      } as any);
    }

    const res = await apiClient.post(`/payroll/me/tickets/${ticketId}/messages`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (evt) => {
        if (evt.total && evt.total > 0) {
          onProgress?.(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
        }
      },
    });
    return res.data?.data ?? res.data;
  },

  reopenMyTicket: async (
    ticketId: string,
    payload: { request_id: string; reason: string }
  ): Promise<{
    ticket: PayQueryTicket;
    messages: PayQueryMessage[];
    idempotent_replay: boolean;
  }> => {
    return apiFetch(`/payroll/me/tickets/${ticketId}/reopen`, {
      method: 'POST',
      body: payload,
    });
  },
};
