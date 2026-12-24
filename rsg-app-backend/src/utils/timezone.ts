import { AsyncLocalStorage } from 'async_hooks';
import { find as findGeoTz } from 'geo-tz';

export const FALLBACK_TIMEZONE = 'UTC';

const requestTimeZoneStorage = new AsyncLocalStorage<string | null>();
let lastKnownLocationTimeZone: string | null = null;

/**
 * Runs a callback with a request-scoped GPS/location IANA timezone.
 */
export function runWithLocationTimeZone<T>(tz: string | null, fn: () => T): T {
  const valid = isValidIanaTimeZone(tz) ? tz.trim() : null;
  if (valid) {
    lastKnownLocationTimeZone = valid;
  }
  return requestTimeZoneStorage.run(valid, fn);
}

/**
 * Updates the last known GPS-detected operational IANA timezone (used by background cron jobs).
 */
export function setLastKnownLocationTimeZone(tz: string | null | undefined): void {
  if (isValidIanaTimeZone(tz)) {
    lastKnownLocationTimeZone = tz.trim();
  }
}

/**
 * Returns the active GPS/location IANA timezone for the current request,
 * or the last known GPS-detected operational timezone for background jobs.
 */
export function getActiveLocationTimeZone(): string | null {
  const reqTz = requestTimeZoneStorage.getStore();
  if (isValidIanaTimeZone(reqTz)) {
    return reqTz.trim();
  }
  if (isValidIanaTimeZone(lastKnownLocationTimeZone)) {
    return lastKnownLocationTimeZone;
  }
  return null;
}

/**
 * Returns ONLY the request-scoped GPS/location timezone (null outside HTTP requests).
 */
export function getRequestLocationTimeZone(): string | null {
  const reqTz = requestTimeZoneStorage.getStore();
  return isValidIanaTimeZone(reqTz) ? reqTz.trim() : null;
}

export interface LocalDateTimeParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  seconds: string; // SS
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  minutesFromMidnight: number;
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
}

/**
 * Checks whether a value is a valid IANA timezone identifier supported by Intl.
 */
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

/**
 * Validates and returns an explicit IANA timezone string without applying the active GPS override.
 */
export function resolveExplicitTimeZone(tz?: string | null, fallback = FALLBACK_TIMEZONE): string {
  if (isValidIanaTimeZone(tz)) {
    return tz.trim();
  }
  return isValidIanaTimeZone(fallback) ? fallback : FALLBACK_TIMEZONE;
}

/**
 * Resolves the effective IANA timezone.
 * Follows the active GPS/device location timezone when present (so using the product in India
 * runs in IST and in the UK runs in GMT/BST), falling back to the explicit timezone or fallback.
 */
export function resolveTimeZone(tz?: string | null, fallback = FALLBACK_TIMEZONE): string {
  const activeLocationTz = getActiveLocationTimeZone();
  if (activeLocationTz) {
    return activeLocationTz;
  }
  return resolveExplicitTimeZone(tz, fallback);
}

/**
 * Checks whether coordinates represent a usable geographic pin (rejects NaN, out-of-range, and 0,0).
 */
export function hasValidCoordinates(lat: unknown, lng: unknown): boolean {
  const latNum = typeof lat === 'number' ? lat : Number(lat);
  const lngNum = typeof lng === 'number' ? lng : Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return false;
  if (latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) return false;
  // Treat (0, 0) as unset / Null Island placeholder
  if (Math.abs(latNum) < 0.000001 && Math.abs(lngNum) < 0.000001) return false;
  return true;
}

/**
 * Detects an IANA time zone offline from latitude & longitude using geo-tz.
 * Returns null if coordinates are invalid or cannot be resolved to a valid IANA zone.
 */
export function detectTimeZoneFromCoordinates(lat: number, lng: number): string | null {
  if (!hasValidCoordinates(lat, lng)) {
    return null;
  }
  try {
    const zones = findGeoTz(lat, lng);
    if (!Array.isArray(zones) || zones.length === 0) {
      return null;
    }
    const candidate = zones[0];
    return isValidIanaTimeZone(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

const FIXED_SHORT_ZONE_LABELS: Record<string, string> = {
  'Asia/Kolkata': 'IST',
  'Asia/Calcutta': 'IST',
  'Asia/Colombo': 'IST',
  'Asia/Dubai': 'GST',
  'Asia/Muscat': 'GST',
  'Asia/Singapore': 'SGT',
  'Asia/Tokyo': 'JST',
  'Asia/Seoul': 'KST',
  'Asia/Hong_Kong': 'HKT',
  'Asia/Shanghai': 'CST',
  'Asia/Karachi': 'PKT',
  'Asia/Dhaka': 'BST',
  'Asia/Kathmandu': 'NPT',
  'Asia/Riyadh': 'AST',
  'Asia/Qatar': 'AST',
  'Asia/Kuwait': 'AST',
  'Asia/Bahrain': 'AST',
  'Asia/Manila': 'PHT',
  'Asia/Bangkok': 'ICT',
  'Asia/Jakarta': 'WIB',
  'Africa/Johannesburg': 'SAST',
  'Africa/Lagos': 'WAT',
  'Africa/Nairobi': 'EAT',
  'UTC': 'UTC',
  'Etc/UTC': 'UTC',
  'Etc/GMT': 'GMT',
};

const LOCALE_HINT_BY_PREFIX: Array<[string, string]> = [
  ['Europe/London', 'en-GB'],
  ['Europe/', 'en-GB'],
  ['Asia/Kolkata', 'en-IN'],
  ['Australia/', 'en-AU'],
  ['Pacific/Auckland', 'en-NZ'],
  ['America/', 'en-US'],
  ['Canada/', 'en-CA'],
];

const isNumericOffsetLabel = (label: string): boolean =>
  /^(GMT|UTC)[+-]\d/i.test(label.trim());

/**
 * Returns a human-readable short timezone abbreviation for an IANA timezone at a given instant,
 * e.g. "IST", "GMT", "BST", "EST", "EDT", "CET", "CEST".
 * Always DST-aware for zones that observe daylight saving.
 */
export function getTimeZoneShortLabel(timeZone: string, date: Date = new Date()): string {
  const tz = resolveExplicitTimeZone(timeZone);
  if (FIXED_SHORT_ZONE_LABELS[tz]) {
    return FIXED_SHORT_ZONE_LABELS[tz];
  }

  const refDate = Number.isNaN(date.getTime()) ? new Date() : date;

  // Special handling for Europe/London so summer always reports BST and winter GMT
  if (tz === 'Europe/London') {
    const offsetMin = getTimeZoneOffsetMinutes(refDate, tz);
    return offsetMin === 60 ? 'BST' : 'GMT';
  }

  const localesToTry: string[] = [];
  for (const [prefix, loc] of LOCALE_HINT_BY_PREFIX) {
    if (tz.startsWith(prefix)) {
      localesToTry.push(loc);
      break;
    }
  }
  if (!localesToTry.includes('en-GB')) localesToTry.push('en-GB');
  if (!localesToTry.includes('en-US')) localesToTry.push('en-US');

  let fallbackLabel = tz;
  for (const locale of localesToTry) {
    try {
      const parts = new Intl.DateTimeFormat(locale, {
        timeZone: tz,
        timeZoneName: 'short',
      }).formatToParts(refDate);
      const val = parts.find((p) => p.type === 'timeZoneName')?.value?.trim();
      if (val) {
        fallbackLabel = val;
        if (!isNumericOffsetLabel(val)) {
          return val;
        }
      }
    } catch {
      // try next locale
    }
  }

  // Central/Eastern European zones often render as GMT+1 / GMT+2 under en-GB on some ICU builds
  if (tz.startsWith('Europe/')) {
    const offsetMin = getTimeZoneOffsetMinutes(refDate, tz);
    if (offsetMin === 0) return 'GMT';
    if (offsetMin === 60) return 'CET';
    if (offsetMin === 120) return 'CEST';
    if (offsetMin === 180) return 'EEST';
  }

  return fallbackLabel;
}

/**
 * Returns 0 (Sunday) .. 6 (Saturday) for a plain YYYY-MM-DD calendar date.
 */
export function getDayOfWeekPlainDate(dateStr: string): number {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0)).getUTCDay();
}

/**
 * Adds `days` calendar days to a plain YYYY-MM-DD string using pure UTC calendar arithmetic.
 */
export function addDaysPlainDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 0, 0, 0));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

/**
 * Extracts local YYYY-MM-DD and HH:mm parts of a UTC Date in the target IANA timezone.
 */
export function getLocalPartsInTimeZone(
  utcDate: Date,
  timeZone?: string | null
): LocalDateTimeParts {
  const tz = resolveExplicitTimeZone(timeZone ?? getActiveLocationTimeZone());
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(utcDate);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour === '24' ? '0' : map.hour);
  const minute = Number(map.minute);
  const seconds = map.second || '00';

  const date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const dayOfWeek = getDayOfWeekPlainDate(date);

  return {
    date,
    time,
    seconds,
    year,
    month,
    day,
    hour,
    minute,
    minutesFromMidnight: hour * 60 + minute,
    dayOfWeek,
  };
}

/**
 * Returns the timezone offset in minutes from UTC at a given instant (positive east of UTC, e.g. +330 for IST).
 */
export function getTimeZoneOffsetMinutes(utcDate: Date, timeZone?: string | null): number {
  const p = getLocalPartsInTimeZone(utcDate, timeZone);
  const localAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, Number(p.seconds), 0);
  const utcWholeSecMs = Math.floor(utcDate.getTime() / 1000) * 1000;
  return Math.round((localAsUtcMs - utcWholeSecMs) / 60000);
}

/**
 * Converts a plain YYYY-MM-DD date + HH:mm (or HH:mm:ss) wall-clock time in an IANA timezone into a UTC Date.
 * DST-safe via iterative offset refinement.
 */
export function zonedLocalToUtc(
  dateStr: string,
  timeStr: string,
  timeZone?: string | null
): Date {
  const tz = resolveTimeZone(timeZone);
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const timeParts = timeStr.split(':').map(Number);
  const hh = timeParts[0] || 0;
  const mm = timeParts[1] || 0;
  const ss = timeParts[2] || 0;

  const targetAsUtcMs = Date.UTC(y, m - 1, d, hh, mm, ss, 0);

  const getOffsetMs = (utcMs: number): number => {
    const p = getLocalPartsInTimeZone(new Date(utcMs), tz);
    const localAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, Number(p.seconds), 0);
    return localAsUtcMs - utcMs;
  };

  const offset1 = getOffsetMs(targetAsUtcMs);
  const utcGuess1 = targetAsUtcMs - offset1;
  const offset2 = getOffsetMs(utcGuess1);
  return new Date(targetAsUtcMs - offset2);
}

/**
 * Computes exact UTC start and end instants for a local shift on `workDate` (YYYY-MM-DD)
 * in the branch IANA timezone. Overnight shifts (endTime <= startTime) end the next calendar day
 * and belong to `workDate`. DST transitions compute exact elapsed duration.
 */
export function computeShiftWindowUtc(
  workDate: string,
  startTime: string,
  endTime: string,
  timeZone?: string | null
): {
  startUtc: Date;
  endUtc: Date;
  endDate: string;
  grossMinutes: number;
  isOvernight: boolean;
} {
  const isOvernight = endTime <= startTime;
  const endDate = isOvernight ? addDaysPlainDate(workDate, 1) : workDate;
  const startUtc = zonedLocalToUtc(workDate, startTime, timeZone);
  const endUtc = zonedLocalToUtc(endDate, endTime, timeZone);
  const grossMinutes = Math.max(0, Math.round((endUtc.getTime() - startUtc.getTime()) / 60000));
  return { startUtc, endUtc, endDate, grossMinutes, isOvernight };
}

/**
 * Returns the UTC start (local 00:00:00.000) and UTC end (next local day 00:00:00.000 minus 1ms)
 * for a plain YYYY-MM-DD date in an IANA timezone.
 */
export function getDayBoundsUtc(
  dateStr: string,
  timeZone?: string | null
): { startUtc: Date; endUtc: Date } {
  const startUtc = zonedLocalToUtc(dateStr, '00:00:00', timeZone);
  const nextDayStartUtc = zonedLocalToUtc(addDaysPlainDate(dateStr, 1), '00:00:00', timeZone);
  const endUtc = new Date(nextDayStartUtc.getTime() - 1);
  return { startUtc, endUtc };
}

/**
 * Returns today's plain YYYY-MM-DD date in the given IANA timezone.
 */
export function getTodayInTimeZone(timeZone?: string | null, now: Date = new Date()): string {
  return getLocalPartsInTimeZone(now, timeZone).date;
}

/**
 * Enriches a branch object additively with `timeZone` (IANA) and `timeZoneLabel` (e.g. IST, GMT, BST)
 * while preserving every existing field including `timezone`.
 */
export function enrichBranchWithTimeZone<
  T extends { timezone?: string | null }
>(branch: T, refDate: Date = new Date()): T & { timeZone: string; timeZoneLabel: string } {
  const tz = getActiveLocationTimeZone() || resolveExplicitTimeZone(branch.timezone, 'UTC');
  return {
    ...branch,
    timezone: tz,
    timeZone: tz,
    timeZoneLabel: getTimeZoneShortLabel(tz, refDate),
  };
}
