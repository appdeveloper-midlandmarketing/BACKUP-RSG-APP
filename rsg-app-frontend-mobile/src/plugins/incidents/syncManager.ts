import { incidentsStorage } from './storage';
import { incidentsApi } from './api';
import type { MobileIncident } from './types';

type SyncListener = (pendingList: MobileIncident[]) => void;

class IncidentsSyncManager {
  private timer: any = null;
  private isRunning = false;
  private isSyncing = false;
  private listeners: Set<SyncListener> = new Set();

  /**
   * Starts the background auto-retry loop.
   * Requirement 3: "Retry automatically when the internet or server comes back, with a growing delay between tries."
   */
  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.checkAndSync();
    this.timer = setInterval(() => {
      this.checkAndSync();
    }, 5000);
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
    incidentsStorage.getPendingUploads().then((list) => listener(list));
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(list: MobileIncident[]): void {
    this.listeners.forEach((cb) => {
      try {
        cb(list);
      } catch {
        // ignore
      }
    });
  }

  /**
   * Background tick: evaluates each pending item's backoff and attempts sync.
   */
  async checkAndSync(): Promise<void> {
    if (this.isSyncing) return;
    const pendingList = await incidentsStorage.getPendingUploads();
    if (pendingList.length === 0) return;

    const now = Date.now();
    const eligible = pendingList.filter((item) => {
      // Don't retry items that need manual attention (400, 404, validation errors)
      if (item.needsAttention) return false;
      // Honor growing delay backoff
      if (item.nextRetryAt && item.nextRetryAt > now) return false;
      return true;
    });

    if (eligible.length === 0) return;

    this.isSyncing = true;
    try {
      for (const item of eligible) {
        await this.syncItem(item.id, false);
      }
    } finally {
      this.isSyncing = false;
      const updatedList = await incidentsStorage.getPendingUploads();
      this.notify(updatedList);
    }
  }

  /**
   * Syncs a specific incident, optionally forcing a retry even if marked Needs Attention.
   */
  async syncItem(id: string, force = false): Promise<{ success: boolean; error?: string }> {
    const pendingList = await incidentsStorage.getPendingUploads();
    const item = pendingList.find((p) => p.id === id);
    if (!item) return { success: false, error: 'Item not found' };

    if (!force && item.needsAttention) {
      return { success: false, error: item.needsAttentionReason || 'Needs attention' };
    }

    // Mark as currently syncing
    await incidentsStorage.updatePendingUploadState(id, {
      isSyncingNow: true,
      uploadError: null,
      uploadProgress: 5,
    });
    this.notify(await incidentsStorage.getPendingUploads());

    try {
      await incidentsApi.createIncident(
        {
          title: item.title,
          category_id: item.category_id,
          severity: item.severity,
          location_name: item.location_name,
          lat: item.lat,
          lng: item.lng,
          time_of_event: item.time_of_event,
          description: item.description,
          actions_taken: item.actions_taken,
          witnesses: item.witnesses || undefined,
          status: 'submitted',
          branch_id: item.branch_id,
          shift_id: item.shift_id || undefined,
          request_id: item.request_id || `req-inc-${item.id}`,
          attachments: item.attachments || [],
        },
        (progress, currentPhoto, totalPhotos) => {
          incidentsStorage.updatePendingUploadState(id, {
            uploadProgress: progress,
            currentPhotoIndex: currentPhoto,
            totalPhotos,
          });
          incidentsStorage.getPendingUploads().then((l) => this.notify(l));
        }
      );

      // Successfully confirmed by server! Safe to remove from pending queue now.
      await incidentsStorage.removePendingUpload(id);
      const remaining = await incidentsStorage.getPendingUploads();
      this.notify(remaining);
      return { success: true };
    } catch (err: any) {
      const status = err?.status || err?.response?.status;
      const isClientError = status === 400 || status === 404 || status === 422 || status === 403;
      const serverMessage =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'Upload failed';

      const currentRetry = (item.retryCount || 0) + 1;
      // Exponential backoff: 5s, 7.5s, 11s, 16s, up to max 60s
      const delayMs = Math.min(60000, Math.round(5000 * Math.pow(1.5, currentRetry)));
      const nextRetryAt = Date.now() + delayMs;

      await incidentsStorage.updatePendingUploadError(
        id,
        serverMessage,
        isClientError, // mark needsAttention if 400/404
        currentRetry,
        nextRetryAt
      );

      const updated = await incidentsStorage.getPendingUploads();
      this.notify(updated);
      return { success: false, error: serverMessage };
    }
  }

  /**
   * Synchronizes all pending offline incidents with the backend server.
   */
  async syncPendingUploads(
    onItemSync?: (id: string, success: boolean, error?: string) => void,
    forceAll = false
  ): Promise<{ synced: number; failed: number }> {
    const pendingList = await incidentsStorage.getPendingUploads();
    if (pendingList.length === 0) return { synced: 0, failed: 0 };

    let synced = 0;
    let failed = 0;

    for (const pending of pendingList) {
      if (!forceAll && pending.needsAttention) {
        continue;
      }
      const res = await this.syncItem(pending.id, forceAll);
      if (res.success) {
        synced++;
        onItemSync?.(pending.id, true);
      } else {
        failed++;
        onItemSync?.(pending.id, false, res.error);
      }
    }

    return { synced, failed };
  }

  /**
   * Discards a pending report after explicit user confirmation.
   */
  async deleteItem(id: string): Promise<void> {
    await incidentsStorage.removePendingUpload(id);
    const updated = await incidentsStorage.getPendingUploads();
    this.notify(updated);
  }
}

export const syncManager = new IncidentsSyncManager();
