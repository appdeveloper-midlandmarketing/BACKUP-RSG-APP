import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { LeaveType, LeaveRequest, LeavePendingUpload } from './types';

const PENDING_UPLOADS_KEY = 'rsg_leave_pending_uploads';
const CACHED_TYPES_KEY = 'rsg_leave_cached_types';
const CACHED_REQUESTS_KEY = 'rsg_leave_cached_requests';

// In-memory fallback for environments without SecureStore or rapid test execution
const memoryStore = new Map<string, string>();

async function setStoreItem(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
      memoryStore.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    memoryStore.set(key, value);
  }
}

async function getStoreItem(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
      return memoryStore.get(key) || null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return memoryStore.get(key) || null;
  }
}

export const leaveStorage = {
  /**
   * Persists an attachment file securely so offline captures are never lost.
   */
  persistAttachment: async (sourceUri: string, originalName: string): Promise<string> => {
    if (Platform.OS === 'web') return sourceUri;
    try {
      const FileSystem = await import('expo-file-system');
      if (FileSystem.Directory && FileSystem.Paths && FileSystem.File) {
        const leaveDir = new FileSystem.Directory(FileSystem.Paths.document, 'leave_attachments');
        if (!leaveDir.exists) {
          leaveDir.create({ idempotent: true });
        }
        const timestamp = Date.now();
        const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const src = new FileSystem.File(sourceUri);
        const dest = new FileSystem.File(leaveDir, `${timestamp}_${safeName}`);
        await src.copy(dest);
        return dest.uri;
      }
    } catch {
      // Fallback: use sourceUri if FileSystem is unavailable
    }
    return sourceUri;
  },

  /**
   * Caches leave types with balances for offline viewing.
   */
  cacheLeaveTypes: async (types: LeaveType[]): Promise<void> => {
    await setStoreItem(CACHED_TYPES_KEY, JSON.stringify(types));
  },

  /**
   * Retrieves cached leave types.
   */
  getCachedLeaveTypes: async (): Promise<LeaveType[]> => {
    const raw = await getStoreItem(CACHED_TYPES_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Caches personal leave requests.
   */
  cacheLeaveRequests: async (requests: LeaveRequest[]): Promise<void> => {
    await setStoreItem(CACHED_REQUESTS_KEY, JSON.stringify(requests));
  },

  /**
   * Retrieves cached leave requests.
   */
  getCachedLeaveRequests: async (): Promise<LeaveRequest[]> => {
    const raw = await getStoreItem(CACHED_REQUESTS_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Retrieves all pending leave upload requests.
   */
  getPendingUploads: async (): Promise<LeavePendingUpload[]> => {
    const raw = await getStoreItem(PENDING_UPLOADS_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Saves a new pending upload item into offline storage.
   */
  savePendingUpload: async (upload: LeavePendingUpload): Promise<void> => {
    const current = await leaveStorage.getPendingUploads();
    const updated = [upload, ...current.filter((item) => item.id !== upload.id)];
    await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(updated));
  },

  /**
   * Updates an existing pending upload.
   */
  updatePendingUpload: async (id: string, partial: Partial<LeavePendingUpload>): Promise<void> => {
    const current = await leaveStorage.getPendingUploads();
    const index = current.findIndex((item) => item.id === id);
    if (index === -1) return;
    current[index] = { ...current[index], ...partial };
    await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(current));
  },

  /**
   * Removes a pending upload once successfully synced.
   */
  removePendingUpload: async (id: string): Promise<void> => {
    const current = await leaveStorage.getPendingUploads();
    const filtered = current.filter((item) => item.id !== id);
    await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(filtered));
  },

  /**
   * Clears all pending leave uploads.
   */
  clearPendingUploads: async (): Promise<void> => {
    await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify([]));
  },
};
