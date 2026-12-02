import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type {
  OccurrenceEntryType,
  OccurrenceHandoverTemplate,
  OccurrencePendingUpload,
  LocalAttachment,
} from './types';

const PENDING_UPLOADS_KEY = 'rsg_ob_pending_uploads';
const CACHED_TYPES_KEY = 'rsg_ob_cached_entry_types';
const CACHED_TEMPLATES_KEY = 'rsg_ob_cached_handover_templates';

// In-memory fallback for environments without SecureStore or during rapid tests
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

export const occurrenceStorage = {
  /**
   * Persists an attachment file securely so offline captures are never lost.
   */
  persistAttachment: async (sourceUri: string, originalName: string): Promise<string> => {
    if (Platform.OS === 'web') return sourceUri;
    try {
      // Dynamic import to support both native and test environments
      const FileSystem = await import('expo-file-system');
      if (FileSystem.Directory && FileSystem.Paths && FileSystem.File) {
        const obDir = new FileSystem.Directory(FileSystem.Paths.document, 'occurrence_attachments');
        if (!obDir.exists) {
          obDir.create({ idempotent: true });
        }
        const timestamp = Date.now();
        const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const src = new FileSystem.File(sourceUri);
        const dest = new FileSystem.File(obDir, `${timestamp}_${safeName}`);
        await src.copy(dest);
        return dest.uri;
      }
    } catch {
      // Fallback: use sourceUri if FileSystem is unavailable
    }
    return sourceUri;
  },

  /**
   * Caches server entry types for offline use.
   */
  cacheEntryTypes: async (types: OccurrenceEntryType[]): Promise<void> => {
    await setStoreItem(CACHED_TYPES_KEY, JSON.stringify(types));
  },

  /**
   * Retrieves cached entry types.
   */
  getCachedEntryTypes: async (): Promise<OccurrenceEntryType[]> => {
    const raw = await getStoreItem(CACHED_TYPES_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Caches handover templates for offline use.
   */
  cacheHandoverTemplates: async (templates: OccurrenceHandoverTemplate[]): Promise<void> => {
    await setStoreItem(CACHED_TEMPLATES_KEY, JSON.stringify(templates));
  },

  /**
   * Retrieves cached handover templates.
   */
  getCachedHandoverTemplates: async (): Promise<OccurrenceHandoverTemplate[]> => {
    const raw = await getStoreItem(CACHED_TEMPLATES_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Saves an item to the pending uploads queue.
   */
  queuePendingUpload: async (upload: OccurrencePendingUpload): Promise<void> => {
    const list = await occurrenceStorage.getPendingUploads();
    const existingIndex = list.findIndex((item) => item.id === upload.id);
    if (existingIndex >= 0) {
      list[existingIndex] = upload;
    } else {
      list.unshift(upload);
    }
    await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(list));
  },

  /**
   * Retrieves all pending uploads.
   */
  getPendingUploads: async (): Promise<OccurrencePendingUpload[]> => {
    const raw = await getStoreItem(PENDING_UPLOADS_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Removes an item from the pending uploads list after successful server sync.
   */
  removePendingUpload: async (id: string): Promise<void> => {
    const list = await occurrenceStorage.getPendingUploads();
    const filtered = list.filter((item) => item.id !== id);
    await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(filtered));
  },

  /**
   * Updates state on a pending upload.
   */
  updatePendingUpload: async (id: string, updates: Partial<OccurrencePendingUpload>): Promise<void> => {
    const list = await occurrenceStorage.getPendingUploads();
    const index = list.findIndex((item) => item.id === id);
    if (index >= 0) {
      list[index] = { ...list[index], ...updates };
      await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(list));
    }
  },
};
