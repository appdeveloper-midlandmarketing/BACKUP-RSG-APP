import type { ClientBranchItem } from '../types';

const LOCATION_TZ_STORAGE_KEY = 'rsg_client_gps_location_timezone';
let activeLocationTimeZone: string | null = null;
const locationTzListeners = new Set<(tz: string) => void>();

export interface BranchTimeZoneEntry {
  timeZone: string;
  timeZoneLabel?: string;
}

export type BranchTimeZoneMap = Map<string, BranchTimeZoneEntry>;

/**
 * Validates whether a string is a recognized IANA time zone identifier.
 */
export function isValidIanaTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 100) return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the viewer's own browser IANA time zone (never hardcoded to Europe/London).
 */
export function getViewerTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimeZone(tz)) return tz.trim();
  } catch {
    // Ignore Intl errors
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
 * Returns the active GPS/location IANA time zone for the Client Portal.
 * Priority: live GPS-detected zone -> cached GPS zone -> browser's own IANA zone.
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
  return getViewerTimeZone();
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
export function initBrowserGpsLocationTimeZone(): void {
  if (gpsInitStarted || typeof window === 'undefined') return;
  gpsInitStarted = true;

  const reportFallbackBrowserTz = () => {
    const browserTz = getViewerTimeZone();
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

export const FALLBACK_BRANCH_TIMEZONE = getViewerTimeZone();

/**
 * Resolves the active GPS location time zone so all Client Portal views operate in the
 * location where the product is being used (e.g. IST in India, GMT/BST in the UK).
 */
export function resolveTimeZone(
  _tz?: unknown,
  _fallback?: string
): string {
  return getActiveLocationTimeZone();
}

/**
 * Returns the active GPS location time zone for any branch.
 */
export function getBranchTimeZone(
  _branch:
    | { timeZone?: string | null; timezone?: string | null }
    | null
    | undefined,
  _fallback?: string
): string {
  return getActiveLocationTimeZone();
}

/**
 * Builds a lookup map of branch_id -> { timeZone, timeZoneLabel } anchored to the active GPS location.
 */
export function buildBranchTimeZoneMap(
  branches:
    | Array<{
        id?: string | null;
        branch_id?: string | null;
        timeZone?: string | null;
        timezone?: string | null;
        timeZoneLabel?: string | null;
      }>
    | null
    | undefined
): BranchTimeZoneMap {
  const map: BranchTimeZoneMap = new Map();
  if (!Array.isArray(branches)) return map;
  const activeTz = getActiveLocationTimeZone();
  const activeLabel = getShortZoneLabel(activeTz);
  for (const b of branches) {
    const id = (b.id || b.branch_id || '').trim();
    if (!id) continue;
    map.set(id, { timeZone: activeTz, timeZoneLabel: activeLabel });
  }
  return map;
}

/**
 * Resolves the active GPS location time zone for any branch-linked record.
 */
export function resolveRecordTimeZone(
  _record:
    | {
        branchTimeZone?: string | null;
        branch_timezone?: string | null;
        timeZone?: string | null;
        timezone?: string | null;
        branch_id?: string | null;
        branchId?: string | null;
        branch?: { timeZone?: string | null; timezone?: string | null } | null;
      }
    | null
    | undefined,
  _branchMap?: BranchTimeZoneMap | null,
  _fallback?: string
): string {
  return getActiveLocationTimeZone();
}

/**
 * Returns the unique list of IANA time zones across a list of branches.
 */
export function getUniqueBranchTimeZones(
  branches: Array<Pick<ClientBranchItem, 'timezone' | 'timeZone'>> | null | undefined
): string[] {
  if (!Array.isArray(branches) || branches.length === 0) return [];
  const seen = new Set<string>();
  for (const b of branches) {
    seen.add(getBranchTimeZone(b));
  }
  return Array.from(seen);
}

/**
 * Returns the DST-aware short time zone label for an IANA time zone at `refDate`
 * (e.g., "IST", "GMT", "BST", "EST", "EDT", "CET", "CEST").
 * Normalizes Windows/Chromium ICU numeric offsets like "GMT+5:30" or "GMT+1"
 * into standard abbreviations when unambiguous.
 */
export function getShortZoneLabel(
  timeZone: string | null | undefined,
  refDate: Date | string = new Date(),
  _apiLabel?: string | null
): string {
  const tz = resolveTimeZone(timeZone);
  const dt = refDate instanceof Date ? refDate : new Date(refDate);
  const safeDate = Number.isNaN(dt.getTime()) ? new Date() : dt;

  // Known canonical overrides where Windows ICU returns GMT+... instead of abbreviation
  if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') return 'IST';
  if (tz === 'Asia/Dubai' || tz === 'Asia/Muscat') return 'GST';
  if (tz === 'Asia/Singapore') return 'SGT';
  if (tz === 'Asia/Tokyo') return 'JST';
  if (tz === 'Asia/Shanghai' || tz === 'Asia/Hong_Kong') {
    return tz === 'Asia/Hong_Kong' ? 'HKT' : 'CST';
  }
  if (tz === 'Asia/Kathmandu' || tz === 'Asia/Katmandu') return 'NPT';
  if (tz === 'Asia/Karachi') return 'PKT';
  if (tz === 'Asia/Dhaka') return 'BST';
  if (tz === 'Asia/Colombo') return 'IST';
  if (tz === 'Asia/Riyadh' || tz === 'Asia/Qatar' || tz === 'Asia/Kuwait' || tz === 'Asia/Bahrain') {
    return 'AST';
  }
  if (tz === 'Asia/Manila') return 'PHT';
  if (tz === 'Asia/Bangkok' || tz === 'Asia/Ho_Chi_Minh' || tz === 'Asia/Jakarta') return 'ICT';
  if (tz === 'Asia/Seoul') return 'KST';
  if (tz === 'Africa/Lagos') return 'WAT';
  if (tz === 'Africa/Johannesburg') return 'SAST';
  if (tz === 'Africa/Nairobi') return 'EAT';

  const preferredLocales: string[] = [];
  if (tz.startsWith('Europe/London') || tz.startsWith('Europe/Dublin')) {
    preferredLocales.push('en-GB');
  } else if (tz.startsWith('Australia/')) {
    preferredLocales.push('en-AU');
  } else if (tz.startsWith('Pacific/Auckland')) {
    preferredLocales.push('en-NZ');
  } else if (tz.startsWith('America/')) {
    preferredLocales.push('en-US');
  } else if (tz.startsWith('Asia/')) {
    preferredLocales.push('en-IN', 'en-GB');
  } else {
    preferredLocales.push('en-GB', 'en-US');
  }

  let rawLabel = '';
  for (const locale of preferredLocales) {
    try {
      const parts = new Intl.DateTimeFormat(locale, {
        timeZone: tz,
        timeZoneName: 'short',
      }).formatToParts(safeDate);
      const val = parts.find((p) => p.type === 'timeZoneName')?.value?.trim() || '';
      if (val) {
        rawLabel = val;
        if (!/^GMT[+-]/i.test(val) && !/^UTC[+-]/i.test(val)) {
          return val;
        }
      }
    } catch {
      // Try next locale
    }
  }

  // Normalize DST-aware European zones when ICU returns GMT+1 / GMT+2 / GMT+3
  if (tz === 'Europe/London') {
    return rawLabel === 'GMT+1' || rawLabel === 'UTC+1' || rawLabel === 'BST' ? 'BST' : 'GMT';
  }
  if (tz === 'Europe/Dublin') {
    return rawLabel === 'GMT+1' || rawLabel === 'UTC+1' || rawLabel === 'IST' ? 'IST' : 'GMT';
  }
  if (
    tz.startsWith('Europe/') &&
    (rawLabel === 'GMT+1' || rawLabel === 'UTC+1' || rawLabel === 'GMT+2' || rawLabel === 'UTC+2')
  ) {
    if (
      tz === 'Europe/Athens' ||
      tz === 'Europe/Bucharest' ||
      tz === 'Europe/Helsinki' ||
      tz === 'Europe/Sofia' ||
      tz === 'Europe/Tallinn' ||
      tz === 'Europe/Riga' ||
      tz === 'Europe/Vilnius' ||
      tz === 'Europe/Kyiv' ||
      tz === 'Europe/Kiev'
    ) {
      return rawLabel.endsWith('+3') ? 'EEST' : 'EET';
    }
    return rawLabel.endsWith('+2') ? 'CEST' : 'CET';
  }
  if (tz.startsWith('Europe/') && (rawLabel === 'GMT+3' || rawLabel === 'UTC+3')) {
    if (tz === 'Europe/Istanbul') return 'TRT';
    if (tz === 'Europe/Moscow') return 'MSK';
    return 'EEST';
  }

  if (rawLabel) return rawLabel;
  return tz.split('/').pop()?.replace(/_/g, ' ') || tz;
}

/**
 * Formats a branch time zone for display: "Asia/Kolkata (IST)".
 */
export function formatBranchZoneName(
  timeZone: string | null | undefined,
  refDate: Date = new Date(),
  apiLabel?: string | null
): string {
  const tz = resolveTimeZone(timeZone);
  const label = getShortZoneLabel(tz, refDate, apiLabel);
  return `${tz} (${label})`;
}

// ── Plain-date (YYYY-MM-DD) helpers — NEVER use new Date("YYYY-MM-DD") ──────

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isPlainDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDaysPlain(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export function getDayOfWeekPlain(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

export function formatPlainDate(
  dateStr: string | null | undefined,
  opts?: { includeWeekday?: boolean; includeYear?: boolean }
): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  if (!isPlainDate(clean)) return dateStr;
  const [y, m, d] = clean.split('-').map(Number);
  const parts: string[] = [];
  if (opts?.includeWeekday) {
    parts.push(SHORT_WEEKDAYS[getDayOfWeekPlain(clean)]);
  }
  parts.push(`${d} ${SHORT_MONTHS[m - 1]}`);
  if (opts?.includeYear) {
    parts.push(String(y));
  }
  return parts.join(' ');
}

export function getPlainWeekdayShort(dateStr: string): string {
  if (!isPlainDate(dateStr)) return dateStr;
  return SHORT_WEEKDAYS[getDayOfWeekPlain(dateStr)];
}

export function getPlainDayMonthSlash(dateStr: string): string {
  if (!isPlainDate(dateStr)) return dateStr;
  const [, m, d] = dateStr.split('-').map(Number);
  return `${d}/${m}`;
}

/**
 * Returns local calendar date & clock parts of `date` in `timeZone` using Intl.DateTimeFormat.
 */
export function getLocalPartsInZone(
  date: Date | string = new Date(),
  timeZone: string = FALLBACK_BRANCH_TIMEZONE
): {
  date: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  minutesSinceMidnight: number;
} {
  const tz = resolveTimeZone(timeZone);
  const dt = date instanceof Date ? date : new Date(date);
  const safe = Number.isNaN(dt.getTime()) ? new Date() : dt;

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(safe);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year) || safe.getUTCFullYear();
  const month = Number(map.month) || safe.getUTCMonth() + 1;
  const day = Number(map.day) || safe.getUTCDate();
  const hour = (Number(map.hour) || 0) % 24;
  const minute = Number(map.minute) || 0;
  const second = Number(map.second) || 0;

  return {
    date: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    year,
    month,
    day,
    hour,
    minute,
    second,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

/**
 * Returns today's plain YYYY-MM-DD calendar date in `timeZone`.
 */
export function getTodayInZone(timeZone: string = FALLBACK_BRANCH_TIMEZONE, now: Date = new Date()): string {
  return getLocalPartsInZone(now, timeZone).date;
}

/**
 * Converts a plain YYYY-MM-DD date at local 00:00:00 in `timeZone` to a UTC millisecond timestamp.
 */
export function zonedStartOfDayUtcMs(dateStr: string, timeZone: string): number {
  const tz = resolveTimeZone(timeZone);
  const [y, m, d] = dateStr.split('-').map(Number);
  // Start with UTC midnight guess and adjust by observed zone offset (DST-safe two-pass)
  let utcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  for (let pass = 0; pass < 2; pass++) {
    const p = getLocalPartsInZone(new Date(utcMs), tz);
    const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const diff = localAsUtc - Date.UTC(y, m - 1, d, 0, 0, 0, 0);
    if (diff === 0) break;
    utcMs -= diff;
  }
  return utcMs;
}

// ── Timestamp & Wall-Clock Formatting ────────────────────────────────────────

function parseIsoInstant(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const str = String(value).trim();
  if (!str) return null;
  // Do NOT parse plain YYYY-MM-DD or plain "YYYY-MM-DD HH:mm" wall-clock strings as UTC instants
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/.test(str)) return null;
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parsePlainDateAndWallClock(value: string): { date: string; time: string } | null {
  const m = value.trim().match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const [hh, mm] = m[2].split(':');
  return {
    date: m[1],
    time: `${hh.padStart(2, '0')}:${mm}`,
  };
}

function getRefDateFromPlainDate(dateStr?: string | null): Date {
  if (dateStr && isPlainDate(dateStr.slice(0, 10))) {
    const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  }
  return new Date();
}

/**
 * Formats an instant as "HH:mm LABEL" (e.g. "14:03 IST") in `timeZone`.
 * Also handles plain "HH:mm" or "YYYY-MM-DD HH:mm" strings gracefully.
 */
export function formatTimeInZone(
  value: string | Date | null | undefined,
  timeZone: string | null | undefined,
  opts?: { includeSeconds?: boolean; refDate?: string | Date }
): string {
  if (!value) return '—';
  const tz = resolveTimeZone(timeZone);

  if (typeof value === 'string') {
    const hhmmMatch = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (hhmmMatch) {
      const ref =
        opts?.refDate instanceof Date
          ? opts.refDate
          : typeof opts?.refDate === 'string'
          ? getRefDateFromPlainDate(opts.refDate)
          : new Date();
      const label = getShortZoneLabel(tz, ref);
      const hh = hhmmMatch[1].padStart(2, '0');
      const mm = hhmmMatch[2];
      const ss = opts?.includeSeconds && hhmmMatch[3] ? `:${hhmmMatch[3]}` : '';
      return `${hh}:${mm}${ss} ${label}`;
    }

    const plainPair = parsePlainDateAndWallClock(value);
    if (plainPair) {
      const label = getShortZoneLabel(tz, getRefDateFromPlainDate(plainPair.date));
      return `${plainPair.time} ${label}`;
    }
  }

  const dt = parseIsoInstant(value);
  if (!dt) return typeof value === 'string' ? value : '—';

  const timeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    second: opts?.includeSeconds ? '2-digit' : undefined,
    hourCycle: 'h23',
  }).format(dt);
  const label = getShortZoneLabel(tz, dt);
  return `${timeStr} ${label}`;
}

/**
 * Formats an instant's date in `timeZone` (e.g. "24 Dec" or "24 Dec 2026").
 */
export function formatDateInZone(
  value: string | Date | null | undefined,
  timeZone: string | null | undefined,
  opts?: { includeYear?: boolean; includeWeekday?: boolean }
): string {
  if (!value) return '—';
  const tz = resolveTimeZone(timeZone);

  if (typeof value === 'string') {
    if (isPlainDate(value.trim())) {
      return formatPlainDate(value.trim(), opts);
    }
    const plainPair = parsePlainDateAndWallClock(value);
    if (plainPair) {
      return formatPlainDate(plainPair.date, opts);
    }
  }

  const dt = parseIsoInstant(value);
  if (!dt) return typeof value === 'string' ? value : '—';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    weekday: opts?.includeWeekday ? 'short' : undefined,
    day: 'numeric',
    month: 'short',
    year: opts?.includeYear ? 'numeric' : undefined,
  }).format(dt);
}

/**
 * Formats an instant as "24 Dec, 14:03 IST" (or "24 Dec 2026, 14:03 IST") in `timeZone`.
 * Handles both ISO UTC instants and corrected plain "YYYY-MM-DD HH:mm" wall-clock strings.
 */
export function formatDateTimeInZone(
  value: string | Date | null | undefined,
  timeZone: string | null | undefined,
  opts?: { includeYear?: boolean; includeSeconds?: boolean }
): string {
  if (!value) return '—';
  const tz = resolveTimeZone(timeZone);

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (isPlainDate(trimmed)) {
      return formatPlainDate(trimmed, { includeYear: opts?.includeYear });
    }
    const plainPair = parsePlainDateAndWallClock(trimmed);
    if (plainPair) {
      const datePart = formatPlainDate(plainPair.date, { includeYear: opts?.includeYear });
      const label = getShortZoneLabel(tz, getRefDateFromPlainDate(plainPair.date));
      return `${datePart}, ${plainPair.time} ${label}`;
    }
  }

  const dt = parseIsoInstant(value);
  if (!dt) return typeof value === 'string' ? value : '—';

  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    day: 'numeric',
    month: 'short',
    year: opts?.includeYear ? 'numeric' : undefined,
  }).format(dt);
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    second: opts?.includeSeconds ? '2-digit' : undefined,
    hourCycle: 'h23',
  }).format(dt);
  const label = getShortZoneLabel(tz, dt);

  return `${datePart}, ${timePart} ${label}`;
}

/**
 * Formats a wall-clock HH:mm range in a branch's zone, e.g. "08:00 – 16:00 IST".
 */
export function formatWallClockRangeWithZone(
  startHhmm: string | null | undefined,
  endHhmm: string | null | undefined,
  timeZone: string | null | undefined,
  refDateStr?: string | null
): string {
  if (!startHhmm || !endHhmm) return 'Unscheduled';
  const tz = resolveTimeZone(timeZone);
  const label = getShortZoneLabel(tz, getRefDateFromPlainDate(refDateStr));
  return `${startHhmm} – ${endHhmm} ${label}`;
}

/**
 * Formats an instant in the viewer's own local time zone for hover tooltips.
 * Example: "Your local time: 24 Dec 2026, 08:33 GMT"
 */
export function formatViewerLocalTooltip(
  value: string | Date | null | undefined,
  opts?: { includeSeconds?: boolean; prefix?: string }
): string | undefined {
  const dt = parseIsoInstant(value);
  if (!dt) return undefined;
  const viewerTz = getViewerTimeZone();
  const formatted = formatDateTimeInZone(dt, viewerTz, {
    includeYear: true,
    includeSeconds: opts?.includeSeconds,
  });
  const prefix = opts?.prefix ?? 'Your local time';
  return `${prefix}: ${formatted}`;
}

/**
 * Formats a compact branch timestamp: if the instant falls on today's branch calendar date,
 * returns "14:03 IST"; otherwise returns "24 Dec, 14:03 IST".
 */
export function formatCompactBranchTime(
  value: string | Date | null | undefined,
  timeZone: string | null | undefined
): string {
  if (!value) return '—';
  const tz = resolveTimeZone(timeZone);
  const dt = parseIsoInstant(value);
  if (!dt) return formatDateTimeInZone(value, tz);

  const eventDate = getLocalPartsInZone(dt, tz).date;
  const todayInBranch = getTodayInZone(tz);
  if (eventDate === todayInBranch) {
    return formatTimeInZone(dt, tz);
  }
  return formatDateTimeInZone(dt, tz);
}
