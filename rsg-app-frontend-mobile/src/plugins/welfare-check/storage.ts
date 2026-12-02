import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { PendingWelfareResponse } from './types';

const PENDING_RESPONSES_KEY = 'rsg_pending_welfare_responses';
const LAST_ACK_KEY = 'rsg_last_welfare_ack';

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

export const welfareStorage = {
  /**
   * Saves an offline welfare check response.
   */
  savePendingResponse: async (item: PendingWelfareResponse): Promise<void> => {
    const list = await welfareStorage.getPendingResponses();
    // Avoid duplicate requests
    const filtered = list.filter((p) => p.requestId !== item.requestId);
    filtered.push(item);
    await setItem(PENDING_RESPONSES_KEY, JSON.stringify(filtered));
  },

  /**
   * Retrieves all pending responses saved on device.
   */
  getPendingResponses: async (): Promise<PendingWelfareResponse[]> => {
    try {
      const raw = await getItem(PENDING_RESPONSES_KEY);
      if (!raw) return [];
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  /**
   * Removes a pending response once sent successfully.
   */
  removePendingResponse: async (requestId: string): Promise<void> => {
    const list = await welfareStorage.getPendingResponses();
    const updated = list.filter((p) => p.requestId !== requestId);
    await setItem(PENDING_RESPONSES_KEY, JSON.stringify(updated));
  },

  /**
   * Saves the latest acknowledged confirmation and next scheduled check time.
   */
  saveLastAck: async (info: { checkId: string; nextCheckTimeStr: string }): Promise<void> => {
    await setItem(LAST_ACK_KEY, JSON.stringify(info));
  },

  /**
   * Retrieves the latest acknowledged confirmation.
   */
  getLastAck: async (): Promise<{ checkId: string; nextCheckTimeStr: string } | null> => {
    try {
      const raw = await getItem(LAST_ACK_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  /**
   * Clears state on checkout.
   */
  clearDutyState: async (): Promise<void> => {
    await deleteItem(LAST_ACK_KEY);
  },
};
