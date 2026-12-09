import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { offlineDb } from '../../services/database';
import type {
  CachedWeekPayload,
  GuardDaysResponse,
  GuardPeriodSummary,
  PayQueryMessage,
  PayQueryTicket,
  PendingPayQueryItem,
} from './types';

const memoryPrefs = new Map<string, string>();

function userScope(userId: string, suffix: string): string {
  return `payroll_${userId}_${suffix}`;
}

async function setPref(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
      memoryPrefs.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    memoryPrefs.set(key, value);
  }
}

async function getPref(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
      return memoryPrefs.get(key) || null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return memoryPrefs.get(key) || null;
  }
}

export const payrollStorage = {
  /**
   * Remembers the guard's "Hide amounts" privacy toggle locally on device.
   */
  getHideAmounts: async (userId: string): Promise<boolean> => {
    const val = await getPref(`rsg_payroll_hide_${userId}`);
    return val === 'true';
  },

  setHideAmounts: async (userId: string, hidden: boolean): Promise<void> => {
    await setPref(`rsg_payroll_hide_${userId}`, hidden ? 'true' : 'false');
  },

  /**
   * Copies picked camera/gallery/PDF files into persistent app storage so offline retries retain them.
   */
  persistAttachment: async (sourceUri: string, originalName: string): Promise<string> => {
    if (Platform.OS === 'web') return sourceUri;
    try {
      const FileSystem = await import('expo-file-system');
      if (FileSystem.Directory && FileSystem.Paths && FileSystem.File) {
        const dir = new FileSystem.Directory(FileSystem.Paths.document, 'payroll_attachments');
        if (!dir.exists) {
          dir.create({ idempotent: true });
        }
        const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const src = new FileSystem.File(sourceUri);
        const dest = new FileSystem.File(dir, `${Date.now()}_${safeName}`);
        await src.copy(dest);
        return dest.uri;
      }
    } catch {
      // Fall back to original URI cleanly
    }
    return sourceUri;
  },

  cachePeriods: async (userId: string, periods: GuardPeriodSummary[]): Promise<void> => {
    await offlineDb.setCache(userScope(userId, 'periods'), {
      periods,
      cached_at: new Date().toISOString(),
    });
  },

  getCachedPeriods: async (
    userId: string
  ): Promise<{ periods: GuardPeriodSummary[]; cached_at: string } | null> => {
    return offlineDb.getCache<{ periods: GuardPeriodSummary[]; cached_at: string }>(
      userScope(userId, 'periods')
    );
  },

  cacheWeek: async (userId: string, payload: CachedWeekPayload): Promise<void> => {
    await offlineDb.setCache(userScope(userId, `week_${payload.start_date}`), payload);
  },

  getCachedWeek: async (userId: string, startDate: string): Promise<CachedWeekPayload | null> => {
    return offlineDb.getCache<CachedWeekPayload>(userScope(userId, `week_${startDate}`));
  },

  cacheDaysRange: async (
    userId: string,
    from: string,
    to: string,
    data: GuardDaysResponse
  ): Promise<void> => {
    await offlineDb.setCache(userScope(userId, `days_${from}_${to}`), {
      ...data,
      cached_at: new Date().toISOString(),
    });
  },

  getCachedDaysRange: async (
    userId: string,
    from: string,
    to: string
  ): Promise<(GuardDaysResponse & { cached_at: string }) | null> => {
    return offlineDb.getCache<GuardDaysResponse & { cached_at: string }>(
      userScope(userId, `days_${from}_${to}`)
    );
  },

  cacheTickets: async (userId: string, tickets: PayQueryTicket[]): Promise<void> => {
    await offlineDb.setCache(userScope(userId, 'tickets'), {
      tickets,
      cached_at: new Date().toISOString(),
    });
  },

  getCachedTickets: async (
    userId: string
  ): Promise<{ tickets: PayQueryTicket[]; cached_at: string } | null> => {
    return offlineDb.getCache<{ tickets: PayQueryTicket[]; cached_at: string }>(
      userScope(userId, 'tickets')
    );
  },

  cacheTicketDetail: async (
    userId: string,
    ticketId: string,
    ticket: PayQueryTicket,
    messages: PayQueryMessage[]
  ): Promise<void> => {
    await offlineDb.setCache(userScope(userId, `ticket_${ticketId}`), {
      ticket,
      messages,
      cached_at: new Date().toISOString(),
    });
  },

  getCachedTicketDetail: async (
    userId: string,
    ticketId: string
  ): Promise<{
    ticket: PayQueryTicket;
    messages: PayQueryMessage[];
    cached_at: string;
  } | null> => {
    return offlineDb.getCache<{
      ticket: PayQueryTicket;
      messages: PayQueryMessage[];
      cached_at: string;
    }>(userScope(userId, `ticket_${ticketId}`));
  },

  /**
   * Tracks last seen admin reply/resolution timestamp per ticket so new replies show a badge cleanly.
   */
  getSeenReplyMap: async (userId: string): Promise<Record<string, string>> => {
    const map = await offlineDb.getCache<Record<string, string>>(userScope(userId, 'seen_replies'));
    return map || {};
  },

  markTicketReplySeen: async (
    userId: string,
    ticketId: string,
    seenTimestamp: string
  ): Promise<void> => {
    const map = await payrollStorage.getSeenReplyMap(userId);
    map[ticketId] = seenTimestamp;
    await offlineDb.setCache(userScope(userId, 'seen_replies'), map);
  },

  getNotificationBaseline: async (
    userId: string
  ): Promise<{ initialized: boolean; lastNotifiedKeyByTicket: Record<string, string> }> => {
    const res = await offlineDb.getCache<{
      initialized: boolean;
      lastNotifiedKeyByTicket: Record<string, string>;
    }>(userScope(userId, 'notif_baseline'));
    return res || { initialized: false, lastNotifiedKeyByTicket: {} };
  },

  saveNotificationBaseline: async (
    userId: string,
    baseline: { initialized: boolean; lastNotifiedKeyByTicket: Record<string, string> }
  ): Promise<void> => {
    await offlineDb.setCache(userScope(userId, 'notif_baseline'), baseline);
  },

  /**
   * Pending offline queries & replies queue (FIFO).
   */
  getPendingUploads: async (userId: string): Promise<PendingPayQueryItem[]> => {
    const list = await offlineDb.getCache<PendingPayQueryItem[]>(userScope(userId, 'pending_queue'));
    return Array.isArray(list) ? list : [];
  },

  enqueuePendingUpload: async (userId: string, item: PendingPayQueryItem): Promise<void> => {
    const list = await payrollStorage.getPendingUploads(userId);
    if (list.some((x) => x.request_id === item.request_id)) return;
    list.push(item);
    await offlineDb.setCache(userScope(userId, 'pending_queue'), list);
  },

  updatePendingUpload: async (
    userId: string,
    id: string,
    patch: Partial<PendingPayQueryItem>
  ): Promise<void> => {
    const list = await payrollStorage.getPendingUploads(userId);
    const next = list.map((x) => (x.id === id ? { ...x, ...patch } : x));
    await offlineDb.setCache(userScope(userId, 'pending_queue'), next);
  },

  removePendingUpload: async (userId: string, id: string): Promise<void> => {
    const list = await payrollStorage.getPendingUploads(userId);
    const next = list.filter((x) => x.id !== id);
    await offlineDb.setCache(userScope(userId, 'pending_queue'), next);
  },
};
