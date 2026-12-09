import { AppState } from 'react-native';
import { ApiError, isRateLimited } from '../../api/client';
import { payrollMobileApi, formatPayrollApiError } from './api';
import { emitPayrollDataChanged } from './navigationBridge';
import { payrollStorage } from './storage';
import type { PendingPayQueryItem } from './types';

type SyncListener = (items: PendingPayQueryItem[]) => void;

export function isRetryablePayrollError(err: unknown): boolean {
  if (err instanceof ApiError) {
    if (err.isNetworkError || err.isTimeout || err.status === 0) return true;
    // Retry ONLY 5xx server errors; NEVER retry 4xx client errors
    return err.status >= 500 && err.status < 600;
  }
  return false;
}

class PayrollSyncManager {
  private timer: ReturnType<typeof setInterval> | null = null;
  private activeUserId: string | null = null;
  private isSyncing = false;
  private listeners = new Set<SyncListener>();
  private appStateSub: { remove: () => void } | null = null;

  start(userId: string): void {
    if (!userId) return;
    if (this.activeUserId === userId && this.timer) return;

    this.stop();
    this.activeUserId = userId;
    this.checkAndSync().catch(() => {});

    this.timer = setInterval(() => {
      if (!AppState.currentState || AppState.currentState === 'active') {
        this.checkAndSync().catch(() => {});
      }
    }, 8000);

    this.appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        this.checkAndSync().catch(() => {});
      }
    });
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.appStateSub) {
      this.appStateSub.remove();
      this.appStateSub = null;
    }
    this.activeUserId = null;
  }

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    if (this.activeUserId) {
      payrollStorage
        .getPendingUploads(this.activeUserId)
        .then((list) => listener(list))
        .catch(() => {});
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async notify(): Promise<void> {
    if (!this.activeUserId) return;
    const list = await payrollStorage.getPendingUploads(this.activeUserId);
    this.listeners.forEach((cb) => {
      try {
        cb(list);
      } catch {
        // ignore listener error
      }
    });
  }

  async checkAndSync(): Promise<void> {
    const uid = this.activeUserId;
    if (!uid || this.isSyncing || isRateLimited()) return;

    const list = await payrollStorage.getPendingUploads(uid);
    const eligible = list.filter((x) => !x.needs_attention && !x.is_syncing);
    if (eligible.length === 0) return;

    this.isSyncing = true;
    try {
      for (const item of eligible) {
        await this.syncItem(uid, item.id, false);
      }
    } finally {
      this.isSyncing = false;
      await this.notify();
    }
  }

  async syncItem(
    userId: string,
    id: string,
    force = false
  ): Promise<{ success: boolean; error?: string }> {
    const list = await payrollStorage.getPendingUploads(userId);
    const item = list.find((x) => x.id === id);
    if (!item) return { success: false, error: 'Item no longer in queue.' };
    if (!force && item.needs_attention) {
      return { success: false, error: item.last_error || 'Rejected by server (4xx).' };
    }

    await payrollStorage.updatePendingUpload(userId, id, {
      is_syncing: true,
      last_error: null,
    });
    await this.notify();

    try {
      if (item.kind === 'create_ticket') {
        await payrollMobileApi.createMyTicket({
          request_id: item.request_id,
          category: item.category || 'other',
          work_date: item.work_date,
          period_id: item.period_id,
          subject: item.subject,
          message: item.message,
          attachments: item.attachments,
        });
      } else if (item.kind === 'reply_message' && item.ticket_id) {
        await payrollMobileApi.replyToMyTicket(item.ticket_id, {
          request_id: item.request_id,
          message: item.message,
          attachments: item.attachments,
        });
      }

      await payrollStorage.removePendingUpload(userId, id);
      await this.notify();
      emitPayrollDataChanged();
      return { success: true };
    } catch (err) {
      const msg = formatPayrollApiError(err, 'Failed to upload pay query');
      const retryable = isRetryablePayrollError(err);
      await payrollStorage.updatePendingUpload(userId, id, {
        is_syncing: false,
        attempts: item.attempts + 1,
        // Never auto-retry 4xx errors
        needs_attention: !retryable,
        last_error: msg,
      });
      await this.notify();
      return { success: false, error: msg };
    }
  }
}

export const payrollSyncManager = new PayrollSyncManager();
