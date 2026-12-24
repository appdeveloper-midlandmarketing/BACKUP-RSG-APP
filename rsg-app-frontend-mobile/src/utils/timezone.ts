import * as Location from 'expo-location';
import { offlineDb } from '../services/database';

/**
 * GPS-Location IANA Timezone & Plain-Date Utilities (Mobile)
 *
 * Rules:
 * - Instants (clock-in/out, scans, alerts, device_time, server_time) remain UTC ISO strings.
 * - All display and shift-window logic uses the active GPS/location IANA timezone via Intl.DateTimeFormat
 *   (e.g., Asia/Kolkata -> IST when used in India, Europe/London -> GMT/BST when used in the UK).
 * - Never hardcode Europe/London / GMT, never use fixed UTC offsets, and never use
 *   `new Date("YYYY-MM-DD")` for date-only values.
 */

const LOCATION_TZ_STORAGE_KEY = 'rsg_mobile_gps_location_timezone';
let activeLocationTimeZone: string | null = null;
const locationTzListeners = new Set<(tz: string) => void>();
let lastSyncedCoords: { lat: number; lng: number; atMs: number } | null = null;

export const DEFAULT_BRANCH_TIMEZONE = 'UTC';

const ZONE_ALIAS_MAP: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Europe/Belfast': 'Europe/London',
  'GB': 'Europe/London',
  'UTC': 'Etc/UTC',
  'Etc/GMT': 'Etc/UTC',
};

/**
 * Canonical short zone labels for IANA zones where some mobile ICU builds emit "GMT+5:30"
 * instead of the familiar abbreviation. Only used when Intl returns a raw "GMT±..." offset
 * for non-DST zones (so DST zones like Europe/London still switch cleanly between GMT and BST).
 */
const CANONICAL_NON_DST_LABELS: Record<string, string> = {
  'Asia/Kolkata': 'IST',
  'Asia/Calcutta': 'IST',
  'Asia/Colombo': 'IST',
  'Asia/Dubai': 'GST',
  'Asia/Muscat': 'GST',
  'Asia/Riyadh': 'AST',
  'Asia/Qatar': 'AST',
  'Asia/Kuwait': 'AST',
  'Asia/Bahrain': 'AST',
  'Asia/Karachi': 'PKT',
  'Asia/Dhaka': 'BST',
  'Asia/Kathmandu': 'NPT',
  'Asia/Singapore': 'SGT',
  'Asia/Kuala_Lumpur': 'MYT',
  'Asia/Hong_Kong': 'HKT',
  'Asia/Tokyo': 'JST',
  'Asia/Seoul': 'KST',
  'Asia/Shanghai': 'CST',
  'Asia/Bangkok': 'ICT',
  'Asia/Manila': 'PHT',
  'Africa/Lagos': 'WAT',
  'Africa/Nairobi': 'EAT',
  'Africa/Johannesburg': 'SAST',
  'Etc/UTC': 'UTC',
  'UTC': 'UTC',
};

const WEEKDAY_SHORT_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  date: string; // YYYY-MM-DD
  hhmm: string; // HH:mm
  minutesSinceMidnight: number;
  weekday: number; // 0 = Sun .. 6 = Sat
}

export function normalizeZoneAlias(tz: string): string {
  const trimmed = tz.trim();
  return ZONE_ALIAS_MAP[trimmed] || trimmed;
}

export function isValidIanaTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed) return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function getDeviceTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimeZone(tz)) return tz;
  } catch {
    // ignore
  }
  return 'UTC';
}

export function isDeviceTimeZoneDifferent(branchTimeZone: string | null | undefined): boolean {
  if (!isValidIanaTimeZone(branchTimeZone)) return false;
  const deviceTz = getDeviceTimeZone();
  return normalizeZoneAlias(deviceTz) !== normalizeZoneAlias(branchTimeZone);
}

/**
 * Returns the active GPS/location IANA time zone for the mobile app.
 * Priority: live GPS-detected zone -> cached GPS zone -> device's own IANA zone.
 */
export function getActiveLocationTimeZone(): string {
  if (isValidIanaTimeZone(activeLocationTimeZone)) {
    return activeLocationTimeZone;
  }
  return getDeviceTimeZone();
}

export function setActiveLocationTimeZone(tz: string | null | undefined): void {
  if (!isValidIanaTimeZone(tz)) return;
  const clean = tz.trim();
  const prev = getActiveLocationTimeZone();
  activeLocationTimeZone = clean;
  offlineDb.setCache(LOCATION_TZ_STORAGE_KEY, clean).catch(() => {});
  if (clean !== prev) {
    locationTzListeners.forEach((cb) => cb(clean));
  }
}

export function subscribeLocationTimeZone(cb: (tz: string) => void): () => void {
  locationTzListeners.add(cb);
  return () => {
    locationTzListeners.delete(cb);
  };
}

/**
 * Resolves GPS coordinates (lat, lng) to an IANA timezone via the backend offline geo-tz endpoint
 * (`GET /timezone/detect`) and updates the active location timezone. Throttled to avoid excess calls.
 */
export async function syncLocationTimeZoneFromCoords(
  lat: number,
  lng: number,
  apiFetcher?: (lat: number, lng: number) => Promise<string | null>
): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)) {
    return null;
  }

  const now = Date.now();
  if (
    lastSyncedCoords &&
    now - lastSyncedCoords.atMs < 10 * 60 * 1000 &&
    Math.abs(lastSyncedCoords.lat - lat) < 0.05 &&
    Math.abs(lastSyncedCoords.lng - lng) < 0.05
  ) {
    return activeLocationTimeZone;
  }
  lastSyncedCoords = { lat, lng, atMs: now };

  try {
    let detected: string | null = null;
    if (apiFetcher) {
      detected = await apiFetcher(lat, lng);
    } else {
      // Lazy require avoids circular import with api/client.ts
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { apiClient } = require('../api/client');
      const res = await apiClient.get('/timezone/detect', { params: { lat, lng } });
      detected = res?.data?.data?.timeZone || res?.data?.timeZone || null;
    }
    if (isValidIanaTimeZone(detected)) {
      setActiveLocationTimeZone(detected);
      return detected.trim();
    }
  } catch {
    // Offline or unreachable — keep cached / device IANA timezone
  }
  return activeLocationTimeZone;
}

let mobileGpsInitStarted = false;
export async function initMobileGpsLocationTimeZone(): Promise<void> {
  if (mobileGpsInitStarted) return;
  mobileGpsInitStarted = true;

  try {
    const stored = await offlineDb.getCache<string>(LOCATION_TZ_STORAGE_KEY);
    if (isValidIanaTimeZone(stored)) {
      activeLocationTimeZone = stored.trim();
      locationTzListeners.forEach((cb) => cb(activeLocationTimeZone!));
    }
  } catch {
    // ignore
  }

  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (perm.granted) {
      const lastKnown = await Location.getLastKnownPositionAsync();
      if (lastKnown?.coords) {
        const tz = await syncLocationTimeZoneFromCoords(
          lastKnown.coords.latitude,
          lastKnown.coords.longitude
        );
        if (tz) return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (pos?.coords) {
        const tz = await syncLocationTimeZoneFromCoords(
          pos.coords.latitude,
          pos.coords.longitude
        );
        if (tz) return;
      }
    }
  } catch {
    // ignore GPS errors — fall back to device IANA timezone
  }

  // Fallback: report device's own IANA timezone (e.g. Asia/Kolkata in India, Europe/London in UK)
  const deviceTz = getDeviceTimeZone();
  setActiveLocationTimeZone(deviceTz);
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { apiClient } = require('../api/client');
    await apiClient.post('/timezone/active', { timeZone: deviceTz });
  } catch {
    // ignore when offline
  }
}

/**
 * Resolves the active GPS/location IANA timezone so all shifts, rotas, check-ins, and screens
 * automatically operate in the physical location where the product is being used
 * (e.g., IST in India, GMT/BST in the UK).
 */
export function resolveBranchTimeZone(..._sources: unknown[]): string {
  return getActiveLocationTimeZone();
}

export function getShortZoneLabel(timeZone: string, date: Date = new Date()): string {
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : getActiveLocationTimeZone();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(safeDate);
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value?.trim() || '';
    if (raw) {
      if (/^(GMT|UTC)[+-]/.test(raw) && CANONICAL_NON_DST_LABELS[tz]) {
        return CANONICAL_NON_DST_LABELS[tz];
      }
      return raw;
    }
  } catch {
    // fallback below
  }
  return CANONICAL_NON_DST_LABELS[tz] || tz.split('/').pop()?.replace(/_/g, ' ') || 'UTC';
}

export function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, '0');
}

export function parsePlainDate(ymd: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!ymd || typeof ymd !== 'string') return null;
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function toPlainDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

export function addDaysPlain(ymd: string, deltaDays: number): string {
  const parsed = parsePlainDate(ymd);
  if (!parsed) return ymd;
  const d = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays));
  return toPlainDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Signed difference in whole calendar days: endYmd - startYmd.
 */
export function diffDaysPlain(startYmd: string, endYmd: string): number {
  const s = parsePlainDate(startYmd);
  const e = parsePlainDate(endYmd);
  if (!s || !e) return 0;
  const sUtc = Date.UTC(s.year, s.month - 1, s.day);
  const eUtc = Date.UTC(e.year, e.month - 1, e.day);
  return Math.round((eUtc - sUtc) / 86_400_000);
}

/**
 * Day of week for a plain YYYY-MM-DD date: 0 = Sun, 1 = Mon .. 6 = Sat.
 */
export function getDayOfWeekPlain(ymd: string): number {
  const parsed = parsePlainDate(ymd);
  if (!parsed) return 0;
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
}

export function getDaysInMonthPlain(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function getMondayOfWeekPlain(ymd: string): string {
  const dow = getDayOfWeekPlain(ymd); // 0=Sun..6=Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysPlain(ymd, diffToMonday);
}

export function formatPlainDate(
  ymd: string | null | undefined,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
  locale: string = 'en-GB'
): string {
  const parsed = parsePlainDate(ymd);
  if (!parsed) return ymd || '—';
  // Noon UTC guarantees no timezone day-shift when formatted in UTC.
  const utcMidday = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(utcMidday);
  } catch {
    return toPlainDate(parsed.year, parsed.month, parsed.day);
  }
}

export function getLocalPartsInZone(
  input: Date | string | number,
  timeZone: string
): LocalDateTimeParts {
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : getActiveLocationTimeZone();
  const date = input instanceof Date ? input : new Date(input);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(safeDate);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year || 1970);
  const month = Number(map.month || 1);
  const day = Number(map.day || 1);
  const rawHour = Number(map.hour || 0);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute || 0);
  const second = Number(map.second || 0);
  const weekday = WEEKDAY_SHORT_TO_INDEX[map.weekday || 'Sun'] ?? getDayOfWeekPlain(toPlainDate(year, month, day));

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    date: toPlainDate(year, month, day),
    hhmm: `${pad2(hour)}:${pad2(minute)}`,
    minutesSinceMidnight: hour * 60 + minute,
    weekday,
  };
}

export function getTodayInZone(timeZone: string, now: Date = new Date()): string {
  return getLocalPartsInZone(now, timeZone).date;
}

export function parseTimeToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function normalizeHHmm(hhmm: string | null | undefined): string {
  if (!hhmm) return '--:--';
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return hhmm.trim();
  return `${pad2(Number(m[1]))}:${m[2]}`;
}

/**
 * Returns a Date near noon in the branch's timezone for the given plain YYYY-MM-DD date,
 * used to look up the DST-accurate short zone label (e.g., GMT vs BST) for that date.
 */
function referenceDateForYmd(ymd?: string | null): Date {
  const parsed = parsePlainDate(ymd);
  if (!parsed) return new Date();
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0));
}

export function formatTimeInZone(
  isoOrDate: string | Date | number | null | undefined,
  timeZone: string,
  opts: { includeSeconds?: boolean; includeZone?: boolean } = {}
): string {
  if (isoOrDate == null || isoOrDate === '') return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : getActiveLocationTimeZone();
  const parts = getLocalPartsInZone(d, tz);
  const timeStr = opts.includeSeconds
    ? `${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`
    : parts.hhmm;
  if (opts.includeZone === false) return timeStr;
  const label = getShortZoneLabel(tz, d);
  return `${timeStr} ${label}`;
}

export function formatDateInZone(
  isoOrDate: string | Date | number | null | undefined,
  timeZone: string,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
  locale: string = 'en-GB'
): string {
  if (isoOrDate == null || isoOrDate === '') return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : getActiveLocationTimeZone();
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: tz }).format(d);
  } catch {
    return getLocalPartsInZone(d, tz).date;
  }
}

export function formatDateTimeInZone(
  isoOrDate: string | Date | number | null | undefined,
  timeZone: string,
  opts: { includeYear?: boolean; includeSeconds?: boolean } = {}
): string {
  if (isoOrDate == null || isoOrDate === '') return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : getActiveLocationTimeZone();
  const datePart = formatDateInZone(
    d,
    tz,
    opts.includeYear
      ? { day: '2-digit', month: 'short', year: 'numeric' }
      : { day: '2-digit', month: 'short' }
  );
  const timePart = formatTimeInZone(d, tz, { includeSeconds: opts.includeSeconds, includeZone: true });
  return `${datePart}, ${timePart}`;
}

export function formatWallClockWithZone(
  hhmm: string | null | undefined,
  timeZone: string,
  refDateYmd?: string | null
): string {
  const clean = normalizeHHmm(hhmm);
  if (clean === '--:--') return clean;
  const label = getShortZoneLabel(timeZone, referenceDateForYmd(refDateYmd));
  return `${clean} ${label}`;
}

/**
 * Formats a shift start/end wall-clock window in the branch's local time, e.g.:
 * "08:00 to 16:00 IST"
 */
export function formatShiftRangeInZone(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  timeZone: string,
  refDateYmd?: string | null
): string {
  const start = normalizeHHmm(startTime);
  const end = normalizeHHmm(endTime);
  const label = getShortZoneLabel(timeZone, referenceDateForYmd(refDateYmd));
  return `${start} to ${end} ${label}`;
}

/**
 * Converts a branch-local wall-clock date ("YYYY-MM-DD") and time ("HH:mm") in an IANA timezone
 * into a UTC ISO string (ending in "Z"), handling DST transitions without fixed offsets.
 */
export function zonedWallClockToUtcIso(
  ymd: string,
  hhmm: string,
  timeZone: string
): string | null {
  const parsedDate = parsePlainDate(ymd);
  const mins = parseTimeToMinutes(hhmm);
  if (!parsedDate || mins == null) return null;
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : getActiveLocationTimeZone();

  const targetHour = Math.floor(mins / 60);
  const targetMinute = mins % 60;
  const targetAsUtcMs = Date.UTC(
    parsedDate.year,
    parsedDate.month - 1,
    parsedDate.day,
    targetHour,
    targetMinute,
    0,
    0
  );

  // Iteratively converge from UTC guess to the true UTC instant in `tz`
  let guessMs = targetAsUtcMs;
  for (let i = 0; i < 4; i++) {
    const actual = getLocalPartsInZone(new Date(guessMs), tz);
    const actualAsUtcMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      0,
      0
    );
    const diffMs = targetAsUtcMs - actualAsUtcMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs).toISOString();
}
