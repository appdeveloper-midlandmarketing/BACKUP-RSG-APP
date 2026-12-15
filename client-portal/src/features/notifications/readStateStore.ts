const STORAGE_PREFIX = 'rsg_client_notif_read_v1_';
const MAX_STORED_IDS = 500;

const memoryFallback = new Map<string, string[]>();

function getStorageKey(userId?: string | null): string {
  const cleanId = (userId || '').trim() || 'anonymous';
  return `${STORAGE_PREFIX}${cleanId}`;
}

function normalizeIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.length > 0 && !seen.has(entry)) {
      seen.add(entry);
      out.push(entry);
    }
  }
  if (out.length > MAX_STORED_IDS) {
    return out.slice(out.length - MAX_STORED_IDS);
  }
  return out;
}

export function loadReadNotificationIds(userId?: string | null): Set<string> {
  const key = getStorageKey(userId);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = normalizeIds(JSON.parse(raw));
        memoryFallback.set(key, parsed);
        return new Set(parsed);
      }
    }
  } catch {
    // Fall back safely to memory
  }
  return new Set(memoryFallback.get(key) ?? []);
}

export function saveReadNotificationIds(
  userId: string | null | undefined,
  ids: Iterable<string>
): Set<string> {
  const key = getStorageKey(userId);
  const normalized = normalizeIds(Array.from(ids));
  memoryFallback.set(key, normalized);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, JSON.stringify(normalized));
    }
  } catch {
    // Memory fallback already updated
  }
  return new Set(normalized);
}

export function appendReadNotificationIds(
  userId: string | null | undefined,
  current: ReadonlySet<string>,
  idsToAdd: string[]
): Set<string> {
  if (idsToAdd.length === 0) return new Set(current);
  const ordered = Array.from(current);
  const existing = new Set(ordered);
  let changed = false;

  for (const id of idsToAdd) {
    if (!id) continue;
    if (!existing.has(id)) {
      ordered.push(id);
      existing.add(id);
      changed = true;
    }
  }

  if (!changed) return new Set(current);
  return saveReadNotificationIds(userId, ordered);
}
