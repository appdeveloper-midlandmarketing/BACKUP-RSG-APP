import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { SosMobileAlert, PendingOfflineSos } from './types';

const ACTIVE_SOS_KEY = 'rsg_active_sos_alert';
const PENDING_OFFLINE_SOS_KEY = 'rsg_pending_offline_sos';
const CACHED_CONTROL_ROOM_PHONE_KEY = 'rsg_control_room_phone';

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

export const sosStorage = {
  /**
   * Saves the current active SOS alert on device.
   */
  saveActiveAlert: async (alert: SosMobileAlert): Promise<void> => {
    await setItem(ACTIVE_SOS_KEY, JSON.stringify(alert));
  },

  /**
   * Retrieves the current active SOS alert on device.
   */
  getActiveAlert: async (): Promise<SosMobileAlert | null> => {
    try {
      const raw = await getItem(ACTIVE_SOS_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  /**
   * Clears the active SOS alert once resolved and dismissed.
   */
  clearActiveAlert: async (): Promise<void> => {
    await deleteItem(ACTIVE_SOS_KEY);
  },

  /**
   * Saves an offline SOS request to retry in background.
   */
  savePendingOfflineSos: async (item: PendingOfflineSos): Promise<void> => {
    const list = await sosStorage.getPendingOfflineSos();
    const filtered = list.filter((p) => p.requestId !== item.requestId);
    filtered.push(item);
    await setItem(PENDING_OFFLINE_SOS_KEY, JSON.stringify(filtered));
  },

  /**
   * Retrieves pending offline SOS items.
   */
  getPendingOfflineSos: async (): Promise<PendingOfflineSos[]> => {
    try {
      const raw = await getItem(PENDING_OFFLINE_SOS_KEY);
      if (!raw) return [];
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Removes a pending offline SOS once sent successfully to server.
   */
  removePendingOfflineSos: async (requestId: string): Promise<void> => {
    const list = await sosStorage.getPendingOfflineSos();
    const filtered = list.filter((p) => p.requestId !== requestId);
    await setItem(PENDING_OFFLINE_SOS_KEY, JSON.stringify(filtered));
  },

  /**
   * Clears all pending offline SOS items.
   */
  clearPendingOfflineSos: async (): Promise<void> => {
    await deleteItem(PENDING_OFFLINE_SOS_KEY);
  },

  /**
   * Caches control room emergency number.
   */
  saveControlRoomPhone: async (phone: string): Promise<void> => {
    await setItem(CACHED_CONTROL_ROOM_PHONE_KEY, phone);
  },

  /**
   * Retrieves cached control room emergency number.
   */
  getControlRoomPhone: async (): Promise<string> => {
    const phone = await getItem(CACHED_CONTROL_ROOM_PHONE_KEY);
    return phone || '+44 800 002 9494';
  },
};
