import type { ClientBranchItem, ClientOpenExceptionItem } from '../../types';
import {
  addDaysPlain,
  getTodayInZone,
  getViewerTimeZone,
  zonedStartOfDayUtcMs,
} from '../../utils/timezone';

export type TimeRangeFilter = 'today' | '7d' | '30d';

export interface DashboardFilters {
  branchId: string;
  timeRange: TimeRangeFilter;
}

export interface TimeRangeBounds {
  range: TimeRangeFilter;
  days: number;
  label: string;
  start: Date;
  end: Date;
  startMs: number;
  endMs: number;
  prevStart: Date;
  prevEnd: Date;
  prevStartMs: number;
  prevEndMs: number;
  startYmd: string;
  endYmd: string;
  prevStartYmd: string;
  prevEndYmd: string;
  /** Padded ±1 local day for UTC-filtered backend endpoints so local boundary items are never clipped */
  apiStartYmd: string;
  apiEndYmd: string;
  prevApiStartYmd: string;
  prevApiEndYmd: string;
  /** Plain YYYY-MM-DD list covering the selected period (length 1, 7, or 30) */
  localDates: string[];
  /** Plain YYYY-MM-DD list covering the immediately preceding period */
  prevLocalDates: string[];
}

export interface ParsedBranchCoords {
  valid: boolean;
  lat: number | null;
  lng: number | null;
  reason: string | null;
}

const PLACEHOLDER_NAMES = new Set([
  'system',
  'system administrator',
  'admin',
  'administrator',
  'user',
  'test',
  'client',
]);

/**
 * Extracts a safe first name for greeting lines, returning null when empty
 * or equal to a known placeholder (System, Admin, User, Test, Client, case-insensitive).
 */
export function getClientGreetingFirstName(rawName?: string | null): string | null {
  if (!rawName) return null;
  const normalized = rawName.trim().replace(/\s+/g, ' ');
  if (!normalized) return null;
  if (PLACEHOLDER_NAMES.has(normalized.toLowerCase())) return null;
  const firstWord = normalized.split(' ')[0];
  if (!firstWord || PLACEHOLDER_NAMES.has(firstWord.toLowerCase())) return null;
  return firstWord;
}

export function getInitials(name?: string | null, fallback = 'RS'): string {
  if (!name) return fallback;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatTimeAgo(isoDate?: string | null): string {
  if (!isoDate) return 'just now';
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addLocalDays(d: Date, deltaDays: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  copy.setDate(copy.getDate() + deltaDays);
  return copy;
}

export function getTimeRangeDays(range: TimeRangeFilter): number {
  if (range === 'today') return 1;
  if (range === '30d') return 30;
  return 7;
}

export function getTimeRangeLabel(range: TimeRangeFilter): string {
  if (range === 'today') return 'Today';
  if (range === '30d') return 'Last 30 days';
  return 'Last 7 days';
}

/**
 * Computes exact calendar-date bounds in `timeZone` (branch IANA zone when a single branch
 * or single-zone scope is active, or viewer's IANA zone when mixed):
 * - Today: 00:00 in `timeZone` to now
 * - 7 days / 30 days: includes today as final day (plain YYYY-MM-DD, no off-by-one)
 */
export function getTimeRangeBounds(
  range: TimeRangeFilter,
  now: Date = new Date(),
  timeZone?: string | null
): TimeRangeBounds {
  const tz = timeZone || getViewerTimeZone();
  const days = getTimeRangeDays(range);
  const endYmd = getTodayInZone(tz, now);
  const startYmd = addDaysPlain(endYmd, -(days - 1));
  const prevStartYmd = addDaysPlain(startYmd, -days);
  const prevEndYmd = addDaysPlain(startYmd, -1);

  const startMs = zonedStartOfDayUtcMs(startYmd, tz);
  const endMs = now.getTime();
  const prevStartMs = zonedStartOfDayUtcMs(prevStartYmd, tz);
  const prevEndMs = startMs - 1;

  const localDates: string[] = [];
  const prevLocalDates: string[] = [];
  for (let i = 0; i < days; i++) {
    localDates.push(addDaysPlain(startYmd, i));
    prevLocalDates.push(addDaysPlain(prevStartYmd, i));
  }

  return {
    range,
    days,
    label: getTimeRangeLabel(range),
    start: new Date(startMs),
    end: now,
    startMs,
    endMs,
    prevStart: new Date(prevStartMs),
    prevEnd: new Date(prevEndMs),
    prevStartMs,
    prevEndMs,
    startYmd,
    endYmd,
    prevStartYmd,
    prevEndYmd,
    apiStartYmd: addDaysPlain(startYmd, -1),
    apiEndYmd: addDaysPlain(endYmd, 1),
    prevApiStartYmd: addDaysPlain(prevStartYmd, -1),
    prevApiEndYmd: startYmd,
    localDates,
    prevLocalDates,
  };
}

export function isTimestampWithinMs(
  isoOrDate: string | Date | null | undefined,
  minMs: number,
  maxMs: number
): boolean {
  if (!isoOrDate) return false;
  const ts = isoOrDate instanceof Date ? isoOrDate.getTime() : new Date(isoOrDate).getTime();
  if (Number.isNaN(ts)) return false;
  return ts >= minMs && ts <= maxMs;
}

/**
 * Strictly excludes SOS, welfare, and patrol/checkpoint alerts from
 * client-facing exception feeds so only late and absent operational exceptions appear.
 */
export function isSafeClientException(ex: Pick<ClientOpenExceptionItem, 'type' | 'message'>): boolean {
  const t = (ex.type || '').toLowerCase();
  const msg = (ex.message || '').toLowerCase();
  if (t === 'sos' || t.includes('sos_') || t.includes('_sos')) return false;
  if (t.includes('welfare')) return false;
  if (msg.includes('sos ') && msg.includes('panic')) return false;
  if (
    t.includes('patrol') ||
    t.includes('checkpoint') ||
    t.includes('qr') ||
    t.includes('scan')
  ) {
    return false;
  }
  if (
    msg.includes('patrol') ||
    msg.includes('checkpoint') ||
    /\bqr\b/.test(msg) ||
    msg.includes('has not been scanned')
  ) {
    return false;
  }
  return true;
}

export function parseBranchCoordinates(
  branch: Pick<ClientBranchItem, 'lat' | 'lng'>
): ParsedBranchCoords {
  const latRaw = branch.lat as unknown;
  const lngRaw = branch.lng as unknown;

  const parseNum = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    return Number.isFinite(n) ? n : null;
  };

  const lat = parseNum(latRaw);
  const lng = parseNum(lngRaw);

  if (lat === null || lng === null) {
    return { valid: false, lat, lng, reason: 'Missing or invalid coordinates' };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { valid: false, lat, lng, reason: 'Coordinates out of range' };
  }
  if (lat === 0 && lng === 0) {
    return { valid: false, lat, lng, reason: 'Unset (0, 0) coordinates' };
  }
  return { valid: true, lat, lng, reason: null };
}

export function formatMapCoverageCount(mappedCount: number, totalCount: number): string {
  if (totalCount === 0) return '0 of 0 branches on the map';
  const missing = Math.max(0, totalCount - mappedCount);
  if (missing === 0) {
    return `${mappedCount} of ${totalCount} ${totalCount === 1 ? 'branch' : 'branches'} on the map`;
  }
  return `${mappedCount} of ${totalCount}, ${missing} ${missing === 1 ? 'has' : 'have'} no location`;
}

export function computeOverviewCenter(
  coords: Array<{ lat: number; lng: number }>
): { lat: number; lng: number } {
  if (coords.length === 0) return { lat: 30, lng: 10 };
  if (coords.length === 1) {
    return {
      lat: Math.max(-55, Math.min(60, coords[0].lat)),
      lng: coords[0].lng,
    };
  }
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const c of coords) {
    const phi = (c.lat * Math.PI) / 180;
    const lam = (c.lng * Math.PI) / 180;
    sx += Math.cos(phi) * Math.cos(lam);
    sy += Math.sin(phi);
    sz += Math.cos(phi) * Math.sin(lam);
  }
  const len = Math.hypot(sx, sy, sz);
  if (len < 0.08) return { lat: coords[0].lat, lng: coords[0].lng };
  const lat = (Math.asin(Math.max(-1, Math.min(1, sy / len))) * 180) / Math.PI;
  const lng = (Math.atan2(sz / len, sx / len) * 180) / Math.PI;
  return { lat: Math.max(-55, Math.min(60, lat)), lng };
}

export function isApprovedClientIncident(inc: { status?: string | null; approved_at?: string | null }): boolean {
  const st = (inc.status || '').toLowerCase();
  if (st === 'approved' || st === 'closed') return true;
  if (Boolean(inc.approved_at)) return true;
  return false;
}

export function normalizeMediaUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) {
    return url;
  }
  return `/${url}`;
}
