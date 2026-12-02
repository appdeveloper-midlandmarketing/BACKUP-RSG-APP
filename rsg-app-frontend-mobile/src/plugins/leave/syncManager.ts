import { leaveStorage } from './storage';
import { leaveApi } from './api';
import { ApiError } from '../../api/client';
import type { LeavePendingUpload, LocalLeaveAttachment } from './types';

type SyncListener = (pendingList: LeavePendingUpload[]) => void;

class LeaveSyncManager {
  private timer: any = null;
  private isRunning = false;
  private isSyncing = false;
  private listeners: Set<SyncListener> = new Set();

  /**
   * Starts periodic sync background runner.
   */
  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.checkAndSync();
    this.timer = setInterval(() => {
      this.checkAndSync();
    }, 6000);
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
    leaveStorage.getPendingUploads().then((list) => listener(list));
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(list: LeavePendingUpload[]): void {
    this.listeners.forEach((cb) => {
      try {
        cb(list);
      } catch {
        // ignore
      }
    });
  }

  /**
   * Evaluates pending queue and attempts upload.
   * Domain rule: "retry only network and 5xx errors, never 4xx"
   */
  async checkAndSync(): Promise<void> {
    if (this.isSyncing) return;
    const pendingList = await leaveStorage.getPendingUploads();
    if (pendingList.length === 0) return;

    // Filter eligible: skip items flagged with needs_attention (4xx errors) or currently syncing
    const eligible = pendingList.filter((item) => !item.needs_attention && !item.is_syncing);
    if (eligible.length === 0) return;

    this.isSyncing = true;
    try {
      for (const item of eligible) {
        await this.syncItem(item.id, false);
      }
    } finally {
      this.isSyncing = false;
      const updatedList = await leaveStorage.getPendingUploads();
      this.notify(updatedList);
    }
  }

  /**
   * Synchronizes a single pending upload item.
   * If `force` is true, attempts retry even if it previously got a 4xx error.
   */
  async syncItem(id: string, force = false): Promise<{ success: boolean; error?: string }> {
    const list = await leaveStorage.getPendingUploads();
    const item = list.find((p) => p.id === id);
    if (!item) return { success: false, error: 'Item not found in pending queue' };

    if (!force && item.needs_attention) {
      return { success: false, error: item.last_error || 'Requires user attention (4xx error)' };
    }

    await leaveStorage.updatePendingUpload(id, {
      is_syncing: true,
      last_error: null,
      upload_progress: 10,
    });
    this.notify(await leaveStorage.getPendingUploads());

    try {
      const formData = new FormData();
      formData.append('request_id', item.request_id);
      formData.append('leave_type_id', item.leave_type_id);
      formData.append('start_date', item.start_date);
      formData.append('end_date', item.end_date);
      formData.append('is_half_day', String(item.is_half_day));
      if (item.is_half_day && item.half_day_period) {
        formData.append('half_day_period', item.half_day_period);
      }
      if (item.reason?.trim()) {
        formData.append('reason', item.reason.trim());
      }

      if (item.attachment) {
        formData.append('file', {
          uri: item.attachment.uri,
          name: item.attachment.name,
          type: item.attachment.type,
        } as any);
      }

      await leaveApi.createLeaveRequest(formData, (progress) => {
        leaveStorage.updatePendingUpload(id, { upload_progress: progress });
      });

      // Successfully submitted: remove from pending queue
      await leaveStorage.removePendingUpload(id);
      this.notify(await leaveStorage.getPendingUploads());
      return { success: true };
    } catch (err: any) {
      const status = err instanceof ApiError ? err.status : err?.response?.status || 0;
      const errorMsg =
        (err instanceof ApiError && err.message) ||
        err?.response?.data?.error?.message ||
        err?.message ||
        'Upload failed';

      // Domain rule:
      // "retry only network and 5xx errors, never 4xx; a Pending uploads list with the real error and a Retry button"
      const is4xx = status >= 400 && status < 500;
      const needsAttention = is4xx;

      await leaveStorage.updatePendingUpload(id, {
        is_syncing: false,
        retry_count: (item.retry_count || 0) + 1,
        last_error: errorMsg,
        last_error_status: status,
        needs_attention: needsAttention,
        upload_progress: 0,
      });

      this.notify(await leaveStorage.getPendingUploads());
      return { success: false, error: errorMsg };
    }
  }

  /**
   * Queues a new leave request for offline synchronization.
   */
  async queueRequest(data: {
    leave_type_id: string;
    leave_type_label?: string;
    start_date: string;
    end_date: string;
    is_half_day: boolean;
    half_day_period?: 'morning' | 'afternoon' | null;
    days_count: number;
    reason?: string | null;
    attachment?: LocalLeaveAttachment | null;
    request_id?: string;
  }): Promise<LeavePendingUpload> {
    const id = `pending-leave-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const requestId = data.request_id || `req-leave-mob-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    let savedAttachment: LocalLeaveAttachment | null = null;
    if (data.attachment) {
      const safeUri = await leaveStorage.persistAttachment(data.attachment.uri, data.attachment.name);
      savedAttachment = {
        ...data.attachment,
        uri: safeUri,
      };
    }

    const pendingItem: LeavePendingUpload = {
      id,
      request_id: requestId,
      leave_type_id: data.leave_type_id,
      leave_type_label: data.leave_type_label,
      start_date: data.start_date,
      end_date: data.end_date,
      is_half_day: data.is_half_day,
      half_day_period: data.half_day_period,
      days_count: data.days_count,
      reason: data.reason,
      attachment: savedAttachment,
      created_at: new Date().toISOString(),
      retry_count: 0,
      last_error: null,
      needs_attention: false,
      is_syncing: false,
      upload_progress: 0,
    };

    await leaveStorage.savePendingUpload(pendingItem);
    this.notify(await leaveStorage.getPendingUploads());
    return pendingItem;
  }
}

export const leaveSyncManager = new LeaveSyncManager();
