import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';
import { OfflineQueueItem, QueueActionType } from '../types/offline';

const DB_NAME = 'rsg_offline.db';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let sqliteUnavailable = false;

// In-memory fallbacks for web preview or runtimes where native SQLite is unavailable
const fallbackQueue: OfflineQueueItem[] = [];
const fallbackCache = new Map<string, string>();
let fallbackQueueCounter = 1;

type CacheListener = (data: unknown) => void;
const cacheListeners = new Map<string, Set<CacheListener>>();

function initDatabaseSync(db: SQLite.SQLiteDatabase): void {
  db.execSync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS offline_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT UNIQUE NOT NULL,
      action_type TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      retry_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      last_attempt TEXT
    );

    CREATE TABLE IF NOT EXISTS local_cache (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

function getDatabaseSync(): SQLite.SQLiteDatabase | null {
  if (Platform.OS === 'web' || sqliteUnavailable) return null;

  if (!dbInstance) {
    try {
      // Use sync APIs to avoid Expo Modules v2 suspend exports failing when runtime lacks async context.
      const db = SQLite.openDatabaseSync(DB_NAME);
      initDatabaseSync(db);
      dbInstance = db;
    } catch (err) {
      sqliteUnavailable = true;
      dbInstance = null;
      // eslint-disable-next-line no-console
      console.warn('Could not initialize native SQLite, falling back to memory queue:', err);
      return null;
    }
  }
  return dbInstance;
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase | null> {
  return getDatabaseSync();
}

function withDb<T>(
  operationName: string,
  onDb: (db: SQLite.SQLiteDatabase) => T,
  onFallback: () => T
): T {
  const db = getDatabaseSync();
  if (!db) {
    return onFallback();
  }
  try {
    return onDb(db);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`SQLite "${operationName}" failed, falling back to memory:`, err);
    return onFallback();
  }
}

export const offlineDb = {
  /**
   * Insert a new action into the offline queue.
   */
  enqueue: async (
    requestId: string,
    actionType: QueueActionType,
    endpoint: string,
    payload: object
  ): Promise<OfflineQueueItem> => {
    const createdAt = new Date().toISOString();
    const payloadStr = JSON.stringify(payload);

    return withDb(
      'enqueue',
      (db) => {
        db.runSync(
          `INSERT OR REPLACE INTO offline_queue 
           (request_id, action_type, endpoint, payload, created_at, status, retry_count)
           VALUES (?, ?, ?, ?, ?, 'pending', 0);`,
          [requestId, actionType, endpoint, payloadStr, createdAt]
        );

        const row = db.getFirstSync<OfflineQueueItem>(
          `SELECT * FROM offline_queue WHERE request_id = ?`,
          [requestId]
        );

        return (
          row || {
            id: Date.now(),
            request_id: requestId,
            action_type: actionType,
            endpoint,
            payload: payloadStr,
            created_at: createdAt,
            status: 'pending',
            retry_count: 0,
            last_error: null,
            last_attempt: null,
          }
        );
      },
      () => {
        const existingIdx = fallbackQueue.findIndex((i) => i.request_id === requestId);
        if (existingIdx >= 0) {
          fallbackQueue.splice(existingIdx, 1);
        }
        const item: OfflineQueueItem = {
          id: fallbackQueueCounter++,
          request_id: requestId,
          action_type: actionType,
          endpoint,
          payload: payloadStr,
          created_at: createdAt,
          status: 'pending',
          retry_count: 0,
          last_error: null,
          last_attempt: null,
        };
        fallbackQueue.unshift(item);
        return item;
      }
    );
  },

  /**
   * Get all pending items ordered by created_at.
   */
  getPending: async (): Promise<OfflineQueueItem[]> => {
    return withDb(
      'getPending',
      (db) =>
        db.getAllSync<OfflineQueueItem>(
          `SELECT * FROM offline_queue WHERE status = 'pending' ORDER BY created_at ASC`
        ),
      () =>
        fallbackQueue
          .filter((item) => item.status === 'pending')
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
    );
  },

  /**
   * Get all queue items (pending, synced, failed) for the queue viewer.
   */
  getAll: async (limit: number = 50): Promise<OfflineQueueItem[]> => {
    return withDb(
      'getAll',
      (db) =>
        db.getAllSync<OfflineQueueItem>(
          `SELECT * FROM offline_queue ORDER BY created_at DESC LIMIT ?`,
          [limit]
        ),
      () =>
        [...fallbackQueue]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, limit)
    );
  },

  /**
   * Count total pending items.
   */
  getPendingCount: async (): Promise<number> => {
    return withDb(
      'getPendingCount',
      (db) => {
        const row = db.getFirstSync<{ count: number }>(
          `SELECT COUNT(*) as count FROM offline_queue WHERE status = 'pending'`
        );
        return row?.count || 0;
      },
      () => fallbackQueue.filter((i) => i.status === 'pending').length
    );
  },

  /**
   * Mark an item as successfully synced with the server.
   */
  markSynced: async (requestId: string): Promise<void> => {
    const now = new Date().toISOString();
    withDb(
      'markSynced',
      (db) => {
        db.runSync(
          `UPDATE offline_queue 
           SET status = 'synced', last_attempt = ? 
           WHERE request_id = ?`,
          [now, requestId]
        );
      },
      () => {
        const item = fallbackQueue.find((i) => i.request_id === requestId);
        if (item) {
          item.status = 'synced';
          item.last_attempt = now;
        }
      }
    );
  },

  /**
   * Mark an item as failed with error details and increment retry counter.
   */
  markFailed: async (requestId: string, error: string): Promise<void> => {
    const now = new Date().toISOString();
    withDb(
      'markFailed',
      (db) => {
        db.runSync(
          `UPDATE offline_queue 
           SET status = 'failed', retry_count = retry_count + 1, last_error = ?, last_attempt = ? 
           WHERE request_id = ?`,
          [error, now, requestId]
        );
      },
      () => {
        const item = fallbackQueue.find((i) => i.request_id === requestId);
        if (item) {
          item.status = 'failed';
          item.retry_count += 1;
          item.last_error = error;
          item.last_attempt = now;
        }
      }
    );
  },

  /**
   * Reset failed items back to pending for manual retry.
   */
  retryAllFailed: async (): Promise<void> => {
    withDb(
      'retryAllFailed',
      (db) => {
        db.runSync(`UPDATE offline_queue SET status = 'pending' WHERE status = 'failed'`);
      },
      () => {
        fallbackQueue.forEach((item) => {
          if (item.status === 'failed') item.status = 'pending';
        });
      }
    );
  },

  /**
   * Save a cache value (e.g. today's rota or active attendance)
   */
  setCache: async (key: string, data: unknown): Promise<void> => {
    const jsonStr = JSON.stringify(data) ?? 'null';
    const now = new Date().toISOString();

    withDb(
      'setCache',
      (db) => {
        db.runSync(
          `INSERT OR REPLACE INTO local_cache (key, value, updated_at) VALUES (?, ?, ?)`,
          [key, jsonStr, now]
        );
      },
      () => {
        fallbackCache.set(key, jsonStr);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(`rsg_cache_${key}`, jsonStr);
        }
      }
    );

    const listeners = cacheListeners.get(key);
    if (listeners && listeners.size > 0) {
      listeners.forEach((listener) => {
        try {
          listener(data);
        } catch {
          // Ignore individual listener errors
        }
      });
    }
  },

  /**
   * Subscribe to updates for a specific cache key. Returns an unsubscribe function.
   */
  subscribeCache: (key: string, listener: CacheListener): (() => void) => {
    let listeners = cacheListeners.get(key);
    if (!listeners) {
      listeners = new Set<CacheListener>();
      cacheListeners.set(key, listeners);
    }
    listeners.add(listener);
    return () => {
      const current = cacheListeners.get(key);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        cacheListeners.delete(key);
      }
    };
  },

  /**
   * Read cached value.
   */
  getCache: async <T>(key: string): Promise<T | null> => {
    return withDb<T | null>(
      'getCache',
      (db) => {
        const row = db.getFirstSync<{ value: string }>(
          `SELECT value FROM local_cache WHERE key = ?`,
          [key]
        );
        return row ? (JSON.parse(row.value) as T) : null;
      },
      () => {
        const memRaw = fallbackCache.get(key);
        if (memRaw !== undefined) {
          return JSON.parse(memRaw) as T;
        }
        if (typeof localStorage !== 'undefined') {
          const raw = localStorage.getItem(`rsg_cache_${key}`);
          return raw ? (JSON.parse(raw) as T) : null;
        }
        return null;
      }
    );
  },
};
