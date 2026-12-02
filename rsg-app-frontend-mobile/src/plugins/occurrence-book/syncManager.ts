import { occurrenceStorage } from './storage';
import { occurrenceBookApi } from './api';
import { ApiError } from '../../api/client';
import type { OccurrencePendingUpload } from './types';

type SyncListener = (pendingList: OccurrencePendingUpload[]) => void;

class OccurrenceSyncManager {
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
    occurrenceStorage.getPendingUploads().then((list) => listener(list));
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(list: OccurrencePendingUpload[]): void {
    this.listeners.forEach((cb) => {
      try {
        cb(list);
      } catch {
        // ignore
      }
    });
  }

  /**
   * Background tick: evaluates each eligible pending item and attempts upload.
   * "retry only network and 5xx errors, never 4xx"
   */
  async checkAndSync(): Promise<void> {
    if (this.isSyncing) return;
    const pendingList = await occurrenceStorage.getPendingUploads();
    if (pendingList.length === 0) return;

    // Filter eligible: skip 4xx errors marked with needs_attention
    const eligible = pendingList.filter((item) => !item.needs_attention && !item.is_syncing);
    if (eligible.length === 0) return;

    this.isSyncing = true;
    try {
      for (const item of eligible) {
        await this.syncItem(item.id, false);
      }
    } finally {
      this.isSyncing = false;
      const updatedList = await occurrenceStorage.getPendingUploads();
      this.notify(updatedList);
    }
  }

  /**
   * Synchronizes a single pending upload item.
   * If `force` is true, attempts retry even if it previously got a 4xx error.
   */
  async syncItem(id: string, force = false): Promise<{ success: boolean; error?: string }> {
    const list = await occurrenceStorage.getPendingUploads();
    const item = list.find((p) => p.id === id);
    if (!item) return { success: false, error: 'Item not found in pending queue' };

    if (!force && item.needs_attention) {
      return { success: false, error: item.last_error || 'Requires user attention (4xx error)' };
    }

    await occurrenceStorage.updatePendingUpload(id, {
      is_syncing: true,
      last_error: null,
      upload_progress: 5,
    });
    this.notify(await occurrenceStorage.getPendingUploads());

    try {
      if (item.kind === 'entry') {
        const formData = new FormData();
        formData.append('branch_id', item.branch_id);
        formData.append('type', item.data.type);
        // Preserves the real event time from when guard actually recorded it!
        formData.append('time_of_event', item.time_of_event);
        formData.append('narrative', item.data.narrative);
        if (item.data.shift_id) {
          formData.append('shift_id', item.data.shift_id);
        }
        formData.append('request_id', item.request_id);

        if (item.files && item.files.length > 0) {
          item.files.forEach((file) => {
            formData.append('files', {
              uri: file.uri,
              name: file.name,
              type: file.type,
            } as any);
          });
        }

        await occurrenceBookApi.createEntry(formData, (progress) => {
          occurrenceStorage.updatePendingUpload(id, { upload_progress: progress });
        });
      } else if (item.kind === 'correction') {
        const formData = new FormData();
        formData.append('correction_reason', item.data.correction_reason);
        if (item.data.narrative) formData.append('narrative', item.data.narrative);
        if (item.data.type) formData.append('type', item.data.type);
        // Preserve event time
        formData.append('time_of_event', item.time_of_event);
        formData.append('request_id', item.request_id);

        if (item.files && item.files.length > 0) {
          item.files.forEach((file) => {
            formData.append('files', {
              uri: file.uri,
              name: file.name,
              type: file.type,
            } as any);
          });
        }

        await occurrenceBookApi.createCorrection(item.target_id!, formData, (progress) => {
          occurrenceStorage.updatePendingUpload(id, { upload_progress: progress });
        });
      } else if (item.kind === 'handover') {
        await occurrenceBookApi.createHandover({
          branch_id: item.branch_id,
          shift_id: item.data.shift_id,
          notes: item.data.notes,
          checklist: item.data.checklist,
          outstanding_actions: item.data.outstanding_actions,
          ack_deadline_minutes: item.data.ack_deadline_minutes || 60,
          request_id: item.request_id,
        });
      }

      // Success! Remove from pending uploads
      await occurrenceStorage.removePendingUpload(id);
      this.notify(await occurrenceStorage.getPendingUploads());
      return { success: true };
    } catch (err: any) {
      const status = err instanceof ApiError ? err.status : err?.response?.status || 0;
      const errorMsg =
        (err instanceof ApiError && err.message) ||
        err?.response?.data?.error?.message ||
        err?.message ||
        'Upload failed';

      // Domain rule:
      // "retry only network and 5xx errors, never 4xx"
      const is4xx = status >= 400 && status < 500;
      const needsAttention = is4xx;

      await occurrenceStorage.updatePendingUpload(id, {
        is_syncing: false,
        attempt_count: (item.attempt_count || 0) + 1,
        last_error: errorMsg,
        last_error_status: status,
        needs_attention: needsAttention,
        upload_progress: 0,
      });

      this.notify(await occurrenceStorage.getPendingUploads());
      return { success: false, error: errorMsg };
    }
  }

  /**
   * Helper to queue a new offline entry
   */
  async queueEntry(
    branchId: string,
    data: { type: string; narrative: string; shift_id?: string },
    timeOfEvent: string,
    files: Array<{ uri: string; name: string; type: string; size?: number }>,
    requestId: string
  ): Promise<OccurrencePendingUpload> {
    // Persist attachments so they are safely stored on the phone
    const persistedFiles = await Promise.all(
      files.map(async (f) => ({
        ...f,
        uri: await occurrenceStorage.persistAttachment(f.uri, f.name),
      }))
    );

    const upload: OccurrencePendingUpload = {
      id: `pending-entry-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'entry',
      branch_id: branchId,
      request_id: requestId,
      data,
      files: persistedFiles,
      time_of_event: timeOfEvent,
      created_at: new Date().toISOString(),
      attempt_count: 0,
      status: 'pending',
      needs_attention: false,
    };

    await occurrenceStorage.queuePendingUpload(upload);
    this.notify(await occurrenceStorage.getPendingUploads());

    // Trigger immediate sync attempt in case device is online
    this.syncItem(upload.id, false);
    return upload;
  }

  /**
   * Helper to queue an offline correction
   */
  async queueCorrection(
    targetEntryId: string,
    branchId: string,
    data: { correction_reason: string; narrative?: string; type?: string },
    timeOfEvent: string,
    files: Array<{ uri: string; name: string; type: string; size?: number }>,
    requestId: string
  ): Promise<OccurrencePendingUpload> {
    const persistedFiles = await Promise.all(
      files.map(async (f) => ({
        ...f,
        uri: await occurrenceStorage.persistAttachment(f.uri, f.name),
      }))
    );

    const upload: OccurrencePendingUpload = {
      id: `pending-corr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'correction',
      target_id: targetEntryId,
      branch_id: branchId,
      request_id: requestId,
      data,
      files: persistedFiles,
      time_of_event: timeOfEvent,
      created_at: new Date().toISOString(),
      attempt_count: 0,
      status: 'pending',
      needs_attention: false,
    };

    await occurrenceStorage.queuePendingUpload(upload);
    this.notify(await occurrenceStorage.getPendingUploads());
    this.syncItem(upload.id, false);
    return upload;
  }

  /**
   * Helper to queue an offline handover
   */
  async queueHandover(
    branchId: string,
    payload: {
      shift_id?: string | null;
      notes?: string | null;
      checklist: Array<{ title: string; completed: boolean; notes?: string }>;
      outstanding_actions: Array<{
        description: string;
        priority: 'low' | 'medium' | 'high';
        status: 'open' | 'resolved';
      }>;
      ack_deadline_minutes?: number;
    },
    requestId: string
  ): Promise<OccurrencePendingUpload> {
    const upload: OccurrencePendingUpload = {
      id: `pending-ho-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'handover',
      branch_id: branchId,
      request_id: requestId,
      data: payload,
      time_of_event: new Date().toISOString(),
      created_at: new Date().toISOString(),
      attempt_count: 0,
      status: 'pending',
      needs_attention: false,
    };

    await occurrenceStorage.queuePendingUpload(upload);
    this.notify(await occurrenceStorage.getPendingUploads());
    this.syncItem(upload.id, false);
    return upload;
  }
}

export const occurrenceSyncManager = new OccurrenceSyncManager();
