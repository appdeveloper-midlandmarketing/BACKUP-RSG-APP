import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type {
  PendingCorrectionUpload,
  Timesheet,
  TimesheetCorrection,
} from './types';

const PENDING_CORRECTIONS_KEY = 'rsg_timesheets_pending_corrections';
const CACHED_CORRECTIONS_KEY = 'rsg_timesheets_cached_corrections';
const CACHED_WEEK_PREFIX = 'rsg_timesheets_cached_week_';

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

export const timesheetsStorage = {
  cacheWeeklyTimesheet: async (weekStart: string, timesheet: Timesheet): Promise<void> => {
    await setStoreItem(`${CACHED_WEEK_PREFIX}${weekStart}`, JSON.stringify(timesheet));
  },

  getCachedWeeklyTimesheet: async (weekStart: string): Promise<Timesheet | null> => {
    const raw = await getStoreItem(`${CACHED_WEEK_PREFIX}${weekStart}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Timesheet;
    } catch {
      return null;
    }
  },

  cacheMyCorrections: async (corrections: TimesheetCorrection[]): Promise<void> => {
    await setStoreItem(CACHED_CORRECTIONS_KEY, JSON.stringify(corrections));
  },

  getCachedMyCorrections: async (): Promise<TimesheetCorrection[]> => {
    const raw = await getStoreItem(CACHED_CORRECTIONS_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw) as TimesheetCorrection[];
    } catch {
      return [];
    }
  },

  getPendingCorrections: async (): Promise<PendingCorrectionUpload[]> => {
    const raw = await getStoreItem(PENDING_CORRECTIONS_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw) as PendingCorrectionUpload[];
    } catch {
      return [];
    }
  },

  savePendingCorrection: async (item: PendingCorrectionUpload): Promise<void> => {
    const current = await timesheetsStorage.getPendingCorrections();
    const updated = [item, ...current.filter((x) => x.id !== item.id && x.request_id !== item.request_id)];
    await setStoreItem(PENDING_CORRECTIONS_KEY, JSON.stringify(updated));
  },

  updatePendingCorrection: async (
    id: string,
    partial: Partial<PendingCorrectionUpload>
  ): Promise<void> => {
    const current = await timesheetsStorage.getPendingCorrections();
    const idx = current.findIndex((x) => x.id === id);
    if (idx === -1) return;
    current[idx] = { ...current[idx], ...partial };
    await setStoreItem(PENDING_CORRECTIONS_KEY, JSON.stringify(current));
  },

  removePendingCorrection: async (id: string): Promise<void> => {
    const current = await timesheetsStorage.getPendingCorrections();
    const filtered = current.filter((x) => x.id !== id);
    await setStoreItem(PENDING_CORRECTIONS_KEY, JSON.stringify(filtered));
  },
};
