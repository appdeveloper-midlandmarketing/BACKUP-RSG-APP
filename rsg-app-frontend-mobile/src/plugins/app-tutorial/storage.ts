import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TUTORIAL_PAGE_KEY_PREFIX = 'rsg_mobile_tutorial_page_v2_';
const memoryFallback = new Map<string, string>();

type ReplayListener = (pageKey?: string) => void;
const replayListeners = new Set<ReplayListener>();

function getPageStorageKey(userId: string, pageKey: string): string {
  const safeUser = String(userId || 'guest').replace(/[^a-zA-Z0-9._-]/g, '_');
  const safePage = String(pageKey || 'Home').replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${TUTORIAL_PAGE_KEY_PREFIX}${safeUser}_${safePage}`;
}

async function getItem(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
      return memoryFallback.get(key) ?? null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

async function setItem(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
      memoryFallback.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    memoryFallback.set(key, value);
  }
}

async function deleteItem(key: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
        return;
      }
      memoryFallback.delete(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    memoryFallback.delete(key);
  }
}

export const tutorialStorage = {
  async hasCompletedPage(userId: string, pageKey: string): Promise<boolean> {
    if (!userId || !pageKey) return true;
    const val = await getItem(getPageStorageKey(userId, pageKey));
    return val === '1';
  },

  async markPageCompleted(userId: string, pageKey: string): Promise<void> {
    if (!userId || !pageKey) return;
    await setItem(getPageStorageKey(userId, pageKey), '1');
  },

  async resetPage(userId: string, pageKey: string): Promise<void> {
    if (!userId || !pageKey) return;
    await deleteItem(getPageStorageKey(userId, pageKey));
  },
};

export function subscribeTutorialReplay(listener: ReplayListener): () => void {
  replayListeners.add(listener);
  return () => {
    replayListeners.delete(listener);
  };
}

export function triggerTutorialReplay(pageKey?: string): void {
  replayListeners.forEach((listener) => {
    try {
      listener(pageKey);
    } catch {
      // Isolate listener errors
    }
  });
}
