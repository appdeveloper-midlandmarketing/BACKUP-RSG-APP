import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { pushService } from './pushService';
import {
  DEFAULT_BASELINE_STATE,
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationBaselineState,
  NotificationItem,
  NotificationPreferences,
} from './types';

type SeenListener = (seenIds: string[] | 'all') => void;
const seenListeners = new Set<SeenListener>();

function emitSeen(seenIds: string[] | 'all'): void {
  seenListeners.forEach((listener) => {
    try {
      listener(seenIds);
    } catch {
      // ignore listener errors
    }
  });
}

const HISTORY_KEY_PREFIX = 'rsg_notif_history_';
const BASELINE_KEY_PREFIX = 'rsg_notif_baseline_';
const PREFS_KEY_PREFIX = 'rsg_notif_prefs_';
const MAX_HISTORY_ITEMS = 100;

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

function trimArray(items: string[], max = 200): string[] {
  if (items.length <= max) return items;
  return items.slice(items.length - max);
}

export const notificationStorage = {
  getHistory: async (userId: string): Promise<NotificationItem[]> => {
    try {
      const raw = await getItem(`${HISTORY_KEY_PREFIX}${userId}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveHistory: async (userId: string, items: NotificationItem[]): Promise<void> => {
    const trimmed = items.slice(0, MAX_HISTORY_ITEMS);
    await setItem(`${HISTORY_KEY_PREFIX}${userId}`, JSON.stringify(trimmed));
  },

  prependNotifications: async (
    userId: string,
    newItems: NotificationItem[]
  ): Promise<NotificationItem[]> => {
    if (newItems.length === 0) {
      return notificationStorage.getHistory(userId);
    }
    const existing = await notificationStorage.getHistory(userId);
    const existingIds = new Set(existing.map((item) => item.id));
    const uniqueNew = newItems.filter((item) => !existingIds.has(item.id));
    const merged = [...uniqueNew, ...existing].slice(0, MAX_HISTORY_ITEMS);
    await notificationStorage.saveHistory(userId, merged);
    return merged;
  },

  subscribeNotificationsSeen: (listener: SeenListener): (() => void) => {
    seenListeners.add(listener);
    return () => {
      seenListeners.delete(listener);
    };
  },

  notifySeen: (seenIds: string[] | 'all'): void => {
    if (seenIds !== 'all' && seenIds.length > 0) {
      pushService.dismissNotificationsByIds(seenIds).catch(() => {});
    }
    emitSeen(seenIds);
  },

  markAsRead: async (userId: string, notificationId: string): Promise<NotificationItem[]> => {
    const existing = await notificationStorage.getHistory(userId);
    const updated = existing.map((item) =>
      item.id === notificationId ? { ...item, read: true } : item
    );
    await notificationStorage.saveHistory(userId, updated);
    const unreadCount = updated.filter((item) => !item.read).length;
    pushService.dismissNotificationById(notificationId).catch(() => {});
    pushService.syncBadgeCount(unreadCount).catch(() => {});
    emitSeen([notificationId]);
    return updated;
  },

  markAllAsRead: async (userId: string): Promise<NotificationItem[]> => {
    const existing = await notificationStorage.getHistory(userId);
    const updated = existing.map((item) => ({ ...item, read: true }));
    await notificationStorage.saveHistory(userId, updated);
    const ids = existing.map((item) => item.id);
    pushService.dismissNotificationsByIds(ids).catch(() => {});
    pushService.syncBadgeCount(0).catch(() => {});
    emitSeen('all');
    return updated;
  },

  clearHistory: async (userId: string): Promise<void> => {
    const existing = await notificationStorage.getHistory(userId);
    await deleteItem(`${HISTORY_KEY_PREFIX}${userId}`);
    const ids = existing.map((item) => item.id);
    pushService.dismissNotificationsByIds(ids).catch(() => {});
    pushService.syncBadgeCount(0).catch(() => {});
    emitSeen('all');
  },

  getBaseline: async (userId: string): Promise<NotificationBaselineState> => {
    try {
      const raw = await getItem(`${BASELINE_KEY_PREFIX}${userId}`);
      if (!raw) return { ...DEFAULT_BASELINE_STATE };
      const parsed = JSON.parse(raw);
      return {
        initialized: Boolean(parsed.initialized),
        notifiedWelfareIds: Array.isArray(parsed.notifiedWelfareIds)
          ? parsed.notifiedWelfareIds
          : [],
        knownHandoverIds: Array.isArray(parsed.knownHandoverIds)
          ? parsed.knownHandoverIds
          : [],
        knownShiftKeys: Array.isArray(parsed.knownShiftKeys)
          ? parsed.knownShiftKeys
          : [],
        knownLeaveStatuses:
          parsed.knownLeaveStatuses && typeof parsed.knownLeaveStatuses === 'object'
            ? parsed.knownLeaveStatuses
            : {},
        knownCheckoutIds: Array.isArray(parsed.knownCheckoutIds)
          ? parsed.knownCheckoutIds
          : [],
      };
    } catch {
      return { ...DEFAULT_BASELINE_STATE };
    }
  },

  saveBaseline: async (
    userId: string,
    state: NotificationBaselineState
  ): Promise<void> => {
    const sanitized: NotificationBaselineState = {
      initialized: state.initialized,
      notifiedWelfareIds: trimArray(state.notifiedWelfareIds, 100),
      knownHandoverIds: trimArray(state.knownHandoverIds, 200),
      knownShiftKeys: trimArray(state.knownShiftKeys, 200),
      knownLeaveStatuses: state.knownLeaveStatuses,
      knownCheckoutIds: trimArray(state.knownCheckoutIds, 200),
    };
    await setItem(`${BASELINE_KEY_PREFIX}${userId}`, JSON.stringify(sanitized));
  },

  getPreferences: async (userId: string): Promise<NotificationPreferences> => {
    try {
      const raw = await getItem(`${PREFS_KEY_PREFIX}${userId}`);
      if (!raw) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
      return {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        ...JSON.parse(raw),
      };
    } catch {
      return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    }
  },

  savePreferences: async (
    userId: string,
    prefs: NotificationPreferences
  ): Promise<void> => {
    await setItem(`${PREFS_KEY_PREFIX}${userId}`, JSON.stringify(prefs));
  },
};
