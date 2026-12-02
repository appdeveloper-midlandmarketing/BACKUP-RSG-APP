import { ApiError } from '../../api/client';
import { timesheetsApi } from './api';
import { timesheetsStorage } from './storage';
import type { PendingCorrectionUpload } from './types';

type SyncListener = (pendingList: PendingCorrectionUpload[]) => void;

export function isRetryableTransportOrServerError(err: unknown): boolean {
  if (err instanceof ApiError) {
    if (err.isNetworkError || err.isTimeout) return true;
    if (err.status >= 500) return true;
    if (err.status >= 400 && err.status < 500) return false;
    return err.status === 0;
  }
  const status = (err as any)?.response?.status ?? (err as any)?.status ?? 0;
  if (status >= 400 && status < 500) return false;
  return status === 0 || status >= 500;
}

class TimesheetsSyncManager {
  private timer: ReturnType<typeof setInterval> | null = null;
  private isRunning = false;
  private isSyncing = false;
  private listeners: Set<SyncListener> = new Set();

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.checkAndSync();
    this.timer = setInterval(() => {
      this.checkAndSync();
    }, 8000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isRunning = false;
  }

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    timesheetsStorage.getPendingCorrections().then((list) => listener(list));
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(list: PendingCorrectionUpload[]): void {
    this.listeners.forEach((cb) => {
      try {
        cb(list);
      } catch {
        // ignore listener errors
      }
    });
  }

  /**
   * Automatically retries ONLY items that failed with network or 5xx errors.
   * Items flagged with `needs_attention` (4xx errors) are NEVER auto-retried.
   */
  async checkAndSync(): Promise<void> {
    if (this.isSyncing) return;
    const pendingList = await timesheetsStorage.getPendingCorrections();
    if (pendingList.length === 0) return;

    const eligible = pendingList.filter((item) => !item.needs_attention && !item.is_syncing);
    if (eligible.length === 0) return;

    this.isSyncing = true;
    try {
      for (const item of eligible) {
        await this.syncItem(item.id, false);
      }
    } finally {
      this.isSyncing = false;
      this.notify(await timesheetsStorage.getPendingCorrections());
    }
  }

  async syncItem(
    id: string,
    force = false
  ): Promise<{ success: boolean; error?: string; statusCode?: number }> {
    const list = await timesheetsStorage.getPendingCorrections();
    const item = list.find((p) => p.id === id);
    if (!item) return { success: false, error: 'Correction not found in offline queue' };

    if (!force && item.needs_attention) {
      return {
        success: false,
        error: item.last_error || 'Correction rejected by server (4xx)',
        statusCode: item.last_error_status,
      };
    }

    await timesheetsStorage.updatePendingCorrection(id, {
      is_syncing: true,
      last_error: null,
    });
    this.notify(await timesheetsStorage.getPendingCorrections());

    try {
      await timesheetsApi.requestCorrection({
        timesheet_id: item.timesheet_id || undefined,
        timesheet_day_id: item.timesheet_day_id || undefined,
        date: item.date,
        requested_check_in: item.requested_check_in,
        requested_check_out: item.requested_check_out,
        requested_break_minutes: item.requested_break_minutes,
        reason: item.reason,
        request_id: item.request_id,
      });

      await timesheetsStorage.removePendingCorrection(id);
      this.notify(await timesheetsStorage.getPendingCorrections());
      return { success: true };
    } catch (err: any) {
      const status = err instanceof ApiError ? err.status : err?.response?.status ?? 0;
      const errorMsg =
        (err instanceof ApiError && err.message) ||
        err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to upload correction';

      // Retry ONLY network and 5xx errors; NEVER retry 4xx errors automatically
      const is4xx = status >= 400 && status < 500;

      await timesheetsStorage.updatePendingCorrection(id, {
        is_syncing: false,
        retry_count: (item.retry_count || 0) + 1,
        last_error: errorMsg,
        last_error_status: status,
        needs_attention: is4xx,
      });

      this.notify(await timesheetsStorage.getPendingCorrections());
      return { success: false, error: errorMsg, statusCode: status };
    }
  }

  async queueCorrection(data: {
    timesheet_id: string | null;
    timesheet_day_id: string | null;
    date: string;
    shift_name: string | null;
    original_check_in: string | null;
    original_check_out: string | null;
    requested_check_in: string;
    requested_check_out: string;
    requested_break_minutes: number;
    reason: string;
    request_id: string;
    last_error?: string;
    last_error_status?: number;
  }): Promise<PendingCorrectionUpload> {
    const id = `pending-ts-corr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const pendingItem: PendingCorrectionUpload = {
      id,
      request_id: data.request_id,
      timesheet_id: data.timesheet_id,
      timesheet_day_id: data.timesheet_day_id,
      date: data.date,
      shift_name: data.shift_name,
      original_check_in: data.original_check_in,
      original_check_out: data.original_check_out,
      requested_check_in: data.requested_check_in,
      requested_check_out: data.requested_check_out,
      requested_break_minutes: data.requested_break_minutes,
      reason: data.reason,
      created_at: new Date().toISOString(),
      retry_count: 0,
      last_error: data.last_error || 'Waiting for internet connection',
      last_error_status: data.last_error_status ?? 0,
      needs_attention: false,
      is_syncing: false,
    };

    await timesheetsStorage.savePendingCorrection(pendingItem);
    this.notify(await timesheetsStorage.getPendingCorrections());
    return pendingItem;
  }

  async discardPending(id: string): Promise<void> {
    await timesheetsStorage.removePendingCorrection(id);
    this.notify(await timesheetsStorage.getPendingCorrections());
  }
}

export const timesheetsSyncManager = new TimesheetsSyncManager();
