import { Paths, Directory, File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { IncidentCategory, MobileIncident } from './types';

const DRAFTS_KEY = 'rsg_incident_drafts';
const PENDING_UPLOADS_KEY = 'rsg_pending_incident_uploads';
const CACHED_CATEGORIES_KEY = 'rsg_cached_incident_categories';

// In-memory fallback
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

export const incidentsStorage = {
  /**
   * Ensures the persistent incidents media directory exists on disk.
   */
  ensureMediaDirectory: async (): Promise<Directory | null> => {
    if (Platform.OS === 'web') return null;
    try {
      const dir = new Directory(Paths.document, 'incidents');
      if (!dir.exists) {
        dir.create({ idempotent: true });
      }
      return dir;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[IncidentsStorage] Failed to create media directory:', err);
      return null;
    }
  },

  /**
   * Persists a newly captured or picked file permanently so it can never be lost.
   * Requirement 5: "save the incident and photos on the phone... Never lose the photos."
   */
  persistMediaFile: async (sourceUri: string, originalName: string): Promise<string> => {
    if (Platform.OS === 'web') return sourceUri;
    try {
      const incidentsDir = await incidentsStorage.ensureMediaDirectory();
      if (!incidentsDir) return sourceUri;

      const timestamp = Date.now();
      const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const src = new File(sourceUri);
      const dest = new File(incidentsDir, `${timestamp}_${safeName}`);

      await src.copy(dest);
      return dest.uri;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[IncidentsStorage] Failed to copy file to persistent storage, using sourceUri:', err);
      return sourceUri;
    }
  },

  /**
   * Saves or updates a draft incident.
   */
  saveDraft: async (incident: MobileIncident): Promise<void> => {
    const drafts = await incidentsStorage.getDrafts();
    const existingIndex = drafts.findIndex((d) => d.id === incident.id);
    if (existingIndex >= 0) {
      drafts[existingIndex] = { ...incident, status: 'draft', updated_at: new Date().toISOString() };
    } else {
      drafts.unshift({ ...incident, status: 'draft', created_at: new Date().toISOString() });
    }
    await setStoreItem(DRAFTS_KEY, JSON.stringify(drafts));
  },

  /**
   * Retrieves all locally saved drafts.
   */
  getDrafts: async (): Promise<MobileIncident[]> => {
    const raw = await getStoreItem(DRAFTS_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Deletes a draft.
   */
  deleteDraft: async (id: string): Promise<void> => {
    const drafts = await incidentsStorage.getDrafts();
    const filtered = drafts.filter((d) => d.id !== id);
    await setStoreItem(DRAFTS_KEY, JSON.stringify(filtered));
  },

  /**
   * Queues an incident for offline submission.
   * Requirement 5: "If the internet is off, save the incident and photos on the phone and send them when the internet comes back. Show 'Pending upload' until the server confirms. Never lose the photos."
   */
  queuePendingUpload: async (incident: MobileIncident): Promise<void> => {
    const pending = await incidentsStorage.getPendingUploads();
    const existingIndex = pending.findIndex((p) => p.id === incident.id);
    const itemToSave: MobileIncident = {
      ...incident,
      isPendingUpload: true,
      status: 'submitted',
      updated_at: new Date().toISOString(),
    };

    if (existingIndex >= 0) {
      pending[existingIndex] = itemToSave;
    } else {
      pending.unshift(itemToSave);
    }
    await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(pending));
  },

  /**
   * Retrieves all pending offline uploads.
   */
  getPendingUploads: async (): Promise<MobileIncident[]> => {
    const raw = await getStoreItem(PENDING_UPLOADS_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Removes an incident from pending uploads after confirmed server response.
   */
  removePendingUpload: async (id: string): Promise<void> => {
    const pending = await incidentsStorage.getPendingUploads();
    const filtered = pending.filter((p) => p.id !== id);
    await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(filtered));
  },

  /**
   * Updates error status or state on a pending upload.
   */
  updatePendingUploadState: async (id: string, updates: Partial<MobileIncident>): Promise<void> => {
    const pending = await incidentsStorage.getPendingUploads();
    const itemIndex = pending.findIndex((p) => p.id === id);
    if (itemIndex >= 0) {
      pending[itemIndex] = { ...pending[itemIndex], ...updates };
      await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(pending));
    }
  },

  /**
   * Updates error status on a pending upload.
   */
  updatePendingUploadError: async (
    id: string,
    errorMsg: string,
    needsAttention = false,
    retryCount = 0,
    nextRetryAt = 0
  ): Promise<void> => {
    const pending = await incidentsStorage.getPendingUploads();
    const item = pending.find((p) => p.id === id);
    if (item) {
      item.uploadError = errorMsg;
      item.needsAttention = needsAttention;
      item.needsAttentionReason = needsAttention ? errorMsg : null;
      item.retryCount = retryCount;
      item.nextRetryAt = nextRetryAt;
      item.isSyncingNow = false;
      await setStoreItem(PENDING_UPLOADS_KEY, JSON.stringify(pending));
    }
  },

  /**
   * Caches categories locally for offline use.
   */
  cacheCategories: async (categories: IncidentCategory[]): Promise<void> => {
    await setStoreItem(CACHED_CATEGORIES_KEY, JSON.stringify(categories));
  },

  /**
   * Retrieves cached categories.
   */
  getCachedCategories: async (): Promise<IncidentCategory[]> => {
    const raw = await getStoreItem(CACHED_CATEGORIES_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },
};
