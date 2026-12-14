import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TRACKING_CONTEXT_KEY = 'rsg_bg_geofence_tracking_context';

export interface BackgroundGeofenceContext {
  userId: string;
  shiftId: string;
  branchId: string;
  branchName: string;
  branchLat: number;
  branchLng: number;
  radiusMeters: number;
  consecutiveOutsideCount: number;
  autoCheckedOutAt?: string;
}

const memoryStore = new Map<string, string>();

async function setItem(key: string, value: string): Promise<void> {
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

async function getItem(key: string): Promise<string | null> {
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

async function deleteItem(key: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
        return;
      }
      memoryStore.delete(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    memoryStore.delete(key);
  }
}

export const backgroundGeofenceStorage = {
  async getContext(): Promise<BackgroundGeofenceContext | null> {
    const raw = await getItem(TRACKING_CONTEXT_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.shiftId || typeof parsed.branchLat !== 'number') {
        return null;
      }
      return parsed as BackgroundGeofenceContext;
    } catch {
      return null;
    }
  },

  async saveContext(ctx: BackgroundGeofenceContext): Promise<void> {
    await setItem(TRACKING_CONTEXT_KEY, JSON.stringify(ctx));
  },

  async clearContext(): Promise<void> {
    await deleteItem(TRACKING_CONTEXT_KEY);
  },
};
