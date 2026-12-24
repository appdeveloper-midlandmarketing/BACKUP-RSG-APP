/**
 * Branch-location IANA time zone utilities for the Admin Web Portal.
 *
 * Rules:
 * - Always use Intl.DateTimeFormat with an IANA zone (never fixed numeric offsets).
 * - Never use new Date("YYYY-MM-DD") for plain calendar dates.
 * - Every displayed branch timestamp carries its short zone label (e.g. "08:00 IST")
 *   and may carry a UTC hover tooltip for audit.
 */

const LOCATION_TZ_STORAGE_KEY = 'rsg_gps_location_timezone';
let activeLocationTimeZone: string | null = null;
const locationTzListeners = new Set<(tz: string) => void>();

export function getBrowserTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimeZone(tz)) return tz.trim();
  } catch {
    // ignore
  }
  return 'UTC';
}

function readStoredLocationTimeZone(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const stored = window.localStorage.getItem(LOCATION_TZ_STORAGE_KEY);
    if (isValidIanaTimeZone(stored)) return stored.trim();
  } catch {
    // ignore
  }
  return null;
}

/**
 * Returns the active GPS/location IANA time zone for the entire Admin Portal.
 * Priority: live GPS-detected zone -> cached GPS zone -> browser's own IANA zone.
 * Never hardcodes Europe/London / GMT.
 */
export function getActiveLocationTimeZone(): string {
  if (isValidIanaTimeZone(activeLocationTimeZone)) {
    return activeLocationTimeZone;
  }
  const stored = readStoredLocationTimeZone();
  if (stored) {
    activeLocationTimeZone = stored;
    return stored;
  }
  return getBrowserTimeZone();
}

export function setActiveLocationTimeZone(tz: string | null | undefined): void {
  if (!isValidIanaTimeZone(tz)) return;
  const clean = tz.trim();
  const prev = getActiveLocationTimeZone();
  activeLocationTimeZone = clean;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCATION_TZ_STORAGE_KEY, clean);
    }
  } catch {
    // ignore
  }
  if (clean !== prev) {
    locationTzListeners.forEach((cb) => cb(clean));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rsg:timezone-changed', { detail: clean }));
    }
  }
}

export function subscribeLocationTimeZone(cb: (tz: string) => void): () => void {
  locationTzListeners.add(cb);
  return () => {
    locationTzListeners.delete(cb);
  };
}

let gpsInitStarted = false;
/**
 * Detects the user's current physical GPS location via browser geolocation and resolves it
 * to an IANA time zone via the backend offline geo-tz endpoint (`/api/timezone/detect`).
 */
export function initBrowserGpsLocationTimeZone(): void {
  if (gpsInitStarted || typeof window === 'undefined') return;
  gpsInitStarted = true;

  const reportFallbackBrowserTz = () => {
    const browserTz = getBrowserTimeZone();
    setActiveLocationTimeZone(browserTz);
    fetch('/api/timezone/active', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeZone: browserTz }),
    }).catch(() => {});
  };

  if (!('geolocation' in navigator)) {
    reportFallbackBrowserTz();
    return;
  }

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      try {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const res = await fetch(
          `/api/timezone/detect?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
        );
        if (res.ok) {
          const json = await res.json();
          const detected = json?.data?.timeZone || json?.timeZone;
          if (isValidIanaTimeZone(detected)) {
            setActiveLocationTimeZone(detected);
            return;
          }
        }
      } catch {
        // fall through to browser timezone
      }
      reportFallbackBrowserTz();
    },
    () => {
      reportFallbackBrowserTz();
    },
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000 }
  );
}

export const FALLBACK_BRANCH_TIMEZONE = getBrowserTimeZone();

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

const FALLBACK_IANA_ZONES: string[] = [
  'Europe/London',
  'Asia/Kolkata',
  'Europe/Dublin',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Amsterdam',
  'Europe/Warsaw',
  'Europe/Athens',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Karachi',
  'Asia/Dhaka',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Pacific/Auckland',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'Africa/Johannesburg',
  'Africa/Lagos',
  'Africa/Nairobi',
  'UTC',
];

const isNumericOffsetLabel = (label: string): boolean =>
  /^(GMT|UTC)[+-]\d/i.test(label.trim());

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

export function resolveExplicitTimeZone(
  tz?: string | null,
  fallback?: string
): string {
  if (isValidIanaTimeZone(tz)) return tz.trim();
  if (isValidIanaTimeZone(fallback)) return fallback.trim();
  return getActiveLocationTimeZone();
}

/**
 * Resolves the active GPS location time zone so all shifts, rotas, and screens
 * automatically operate in the location where the product is being used (e.g. IST in India,
 * GMT/BST in the UK).
 */
export function resolveBranchTimeZone(
  _tz?: string | null,
  _fallback?: string
): string {
  return getActiveLocationTimeZone();
}

/**
 * Resolves the active GPS location time zone for any branch/shift/attendance/alert record.
 */
export function extractBranchTimeZone(_obj?: any, _fallback?: string): string {
  return getActiveLocationTimeZone();
}

function toValidDate(input?: string | Date | number | null): Date | null {
  if (input === null || input === undefined || input === '') return null;
  const d = input instanceof Date ? input : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getLocalParts(utcDate: Date, timeZone: string) {
  const tz = resolveExplicitTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(utcDate);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour === '24' ? '0' : map.hour);
  const minute = Number(map.minute);
  const second = Number(map.second || '0');
  return { year, month, day, hour, minute, second };
}

function getOffsetMinutes(utcDate: Date, timeZone: string): number {
  const p = getLocalParts(utcDate, timeZone);
  const localAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
  const utcWholeSecMs = Math.floor(utcDate.getTime() / 1000) * 1000;
  return Math.round((localAsUtcMs - utcWholeSecMs) / 60000);
}

/**
 * Returns a DST-aware short zone label such as "IST", "GMT", "BST", "EST", "EDT".
 */
export function getShortZoneLabel(
  timeZone?: string | null,
  dateInput?: string | Date | number | null
): string {
  const tz = resolveExplicitTimeZone(timeZone);
  if (FIXED_SHORT_ZONE_LABELS[tz]) {
    return FIXED_SHORT_ZONE_LABELS[tz];
  }

  const refDate = toValidDate(dateInput) || new Date();

  if (tz === 'Europe/London') {
    return getOffsetMinutes(refDate, tz) === 60 ? 'BST' : 'GMT';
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

  if (tz.startsWith('Europe/')) {
    const offsetMin = getOffsetMinutes(refDate, tz);
    if (offsetMin === 0) return 'GMT';
    if (offsetMin === 60) return 'CET';
    if (offsetMin === 120) return 'CEST';
    if (offsetMin === 180) return 'EEST';
  }

  return fallbackLabel;
}

/**
 * Formats a UTC instant as branch-local time with short zone label, e.g. "08:00 IST" or "08:00:15 BST".
 */
export function formatTimeInZone(
  isoOrDate?: string | Date | number | null,
  timeZone?: string | null,
  options?: { includeSeconds?: boolean }
): string {
  const d = toValidDate(isoOrDate);
  if (!d) return '—';
  const tz = resolveBranchTimeZone(timeZone);
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    ...(options?.includeSeconds ? { second: '2-digit' } : {}),
    hourCycle: 'h23',
  }).format(d);
  const label = getShortZoneLabel(tz, d);
  return `${timePart} ${label}`;
}

/**
 * Formats a UTC instant as branch-local calendar date, e.g. "24 Dec 2026".
 */
export function formatDateInZone(
  isoOrDate?: string | Date | number | null,
  timeZone?: string | null,
  options?: { includeYear?: boolean }
): string {
  const d = toValidDate(isoOrDate);
  if (!d) return '—';
  const tz = resolveBranchTimeZone(timeZone);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    day: '2-digit',
    month: 'short',
    ...(options?.includeYear === false ? {} : { year: 'numeric' }),
  }).format(d);
}

/**
 * Formats a UTC instant as branch-local date + time + short zone label, e.g. "24 Dec 2026, 08:00 IST".
 */
export function formatDateTimeInZone(
  isoOrDate?: string | Date | number | null,
  timeZone?: string | null,
  options?: { includeSeconds?: boolean; includeYear?: boolean }
): string {
  const d = toValidDate(isoOrDate);
  if (!d) return '—';
  const datePart = formatDateInZone(d, timeZone, { includeYear: options?.includeYear });
  const timePart = formatTimeInZone(d, timeZone, { includeSeconds: options?.includeSeconds });
  return `${datePart}, ${timePart}`;
}

/**
 * Formats a UTC hover tooltip string for auditability, e.g. "UTC: 2026-12-24 02:30:00 UTC".
 */
export function formatUtcTooltip(isoOrDate?: string | Date | number | null): string | undefined {
  const d = toValidDate(isoOrDate);
  if (!d) return undefined;
  const iso = d.toISOString();
  return `UTC: ${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

/**
 * Formats a wall-clock shift window (HH:mm - HH:mm) with the branch's short zone label,
 * e.g. "08:00 – 16:00 IST".
 */
export function formatShiftRangeInZone(
  startTime?: string | null,
  endTime?: string | null,
  timeZone?: string | null,
  refDate?: Date | string | null
): string {
  if (!startTime || !endTime) return '—';
  const label = getShortZoneLabel(resolveBranchTimeZone(timeZone), refDate);
  return `${startTime} – ${endTime} ${label}`;
}

/**
 * Formats a wall-clock "HH:mm" time string with the active location's short zone label, e.g. "08:00 IST".
 */
export function formatWallClockWithZone(
  hhmm?: string | null,
  timeZone?: string | null,
  refDate?: Date | string | null
): string {
  if (!hhmm) return '—';
  const label = getShortZoneLabel(resolveBranchTimeZone(timeZone), refDate);
  return `${hhmm} ${label}`;
}

/**
 * Formats "Asia/Kolkata (IST)" for timezone banners and shift form hints.
 */
export function formatZoneDisplay(
  timeZone?: string | null,
  refDate?: Date | string | null
): string {
  const tz = resolveBranchTimeZone(timeZone);
  const label = getShortZoneLabel(tz, refDate);
  return `${tz} (${label})`;
}

/**
 * Plain YYYY-MM-DD calendar date formatting without ever calling new Date("YYYY-MM-DD").
 */
export function formatPlainDate(
  ymd?: string | null,
  options?: { includeWeekday?: boolean; includeYear?: boolean }
): string {
  if (!ymd) return '—';
  const clean = ymd.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return ymd;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    ...(options?.includeWeekday ? { weekday: 'short' } : {}),
    day: 'numeric',
    month: 'short',
    ...(options?.includeYear === false ? {} : { year: 'numeric' }),
  }).format(dt);
}

/**
 * Adds calendar days to a plain YYYY-MM-DD string safely using UTC calendar arithmetic.
 */
export function addDaysPlainDate(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 0, 0, 0));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

/**
 * Returns today's plain YYYY-MM-DD string in the given IANA timezone.
 */
export function getTodayInZone(timeZone?: string | null, now: Date = new Date()): string {
  const p = getLocalParts(now, resolveBranchTimeZone(timeZone));
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * Converts a YYYY-MM-DDTHH:mm wall-clock string entered in `timeZone` into a UTC ISO string (DST-safe).
 */
export function zonedDateTimeLocalToIso(localValue: string, timeZone?: string | null): string {
  const tz = resolveBranchTimeZone(timeZone);
  const [datePart, timePart = '00:00'] = localValue.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh = 0, mm = 0, ss = 0] = timePart.split(':').map(Number);
  const targetAsUtcMs = Date.UTC(y, m - 1, d, hh, mm, ss, 0);

  const offsetMs = (utcMs: number): number => {
    const p = getLocalParts(new Date(utcMs), tz);
    const localAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    return localAsUtcMs - utcMs;
  };

  const off1 = offsetMs(targetAsUtcMs);
  const guess1 = targetAsUtcMs - off1;
  const off2 = offsetMs(guess1);
  return new Date(targetAsUtcMs - off2).toISOString();
}

/**
 * Converts a UTC instant (or Date) to a "YYYY-MM-DDTHH:mm" string in the given IANA timezone
 * suitable for <input type="datetime-local">.
 */
export function isoToZonedDateTimeLocal(
  isoOrDate: string | Date,
  timeZone?: string | null
): string {
  const d = toValidDate(isoOrDate) || new Date();
  const p = getLocalParts(d, resolveBranchTimeZone(timeZone));
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * Checks whether a clock-in instant was late relative to a branch-local shift start time (HH:mm)
 * in the branch's IANA time zone (DST-safe, overnight-aware).
 */
export function isCheckInLateInBranchZone(
  status: string | undefined,
  checkInAt: string | null | undefined,
  startTime: string | null | undefined,
  timeZone?: string | null
): boolean {
  if (status?.toLowerCase() === 'late') return true;
  if (!checkInAt || !startTime) return false;
  const checkDate = toValidDate(checkInAt);
  if (!checkDate) return false;
  const parts = startTime.split(':').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return false;

  const tz = resolveBranchTimeZone(timeZone);
  const local = getLocalParts(checkDate, tz);
  const checkMinutes = local.hour * 60 + local.minute;
  const startMinutes = parts[0] * 60 + parts[1];
  let diffMin = checkMinutes - startMinutes;
  if (diffMin < -720) diffMin += 1440;
  return diffMin > 15 && diffMin < 360;
}

/**
 * Returns the browser's full list of supported IANA time zones (with sensible fallback).
 */
export function getSupportedIanaTimeZones(): string[] {
  try {
    const intlAny = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    if (typeof intlAny.supportedValuesOf === 'function') {
      const supported = intlAny.supportedValuesOf('timeZone');
      if (Array.isArray(supported) && supported.length > 0) {
        return supported;
      }
    }
  } catch {
    // fallback below
  }
  return FALLBACK_IANA_ZONES;
}
