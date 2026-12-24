/**
 * Branch-timezone and DST-safe calendar date/time utilities.
 *
 * Rules enforced:
 * - All calendar dates are plain `YYYY-MM-DD` strings.
 * - Shift times and guard daily groupings are evaluated in the branch's IANA timezone
 *   (e.g. `Europe/London`), so spring-forward / fall-back DST transitions compute exact
 *   elapsed durations without off-by-one-hour bugs.
 */

import { getActiveLocationTimeZone } from '../../utils/timezone';

const DEFAULT_TIMEZONE = 'Europe/London';

export interface LocalDateTimeParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  seconds: string; // SS
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
}

/**
 * Validates and returns a safe IANA timezone string, falling back to Europe/London.
 */
export function resolveTimezone(tz?: string | null): string {
  const activeLocationTz = getActiveLocationTimeZone();
  const candidate = activeLocationTz || tz?.trim() || DEFAULT_TIMEZONE;
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/**
 * Extracts plain YYYY-MM-DD and HH:mm parts of a UTC Date in the target IANA timezone.
 */
export function getLocalPartsInTimezone(utcDate: Date, timeZone?: string | null): LocalDateTimeParts {
  const tz = resolveTimezone(timeZone);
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

  return { date, time, seconds, year, month, day, hour, minute, dayOfWeek };
}

/**
 * Converts a plain `YYYY-MM-DD` date + `HH:mm` local time in an IANA timezone into a UTC Date.
 * Uses iterative offset resolution so DST spring-forward and fall-back transitions resolve accurately.
 */
export function zonedLocalToUtc(dateStr: string, timeStr: string, timeZone?: string | null): Date {
  const tz = resolveTimezone(timeZone);
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);

  const targetAsUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);

  const getOffsetMs = (utcMs: number): number => {
    const p = getLocalPartsInTimezone(new Date(utcMs), tz);
    const localAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
    return localAsUtcMs - utcMs;
  };

  // First approximation
  const offset1 = getOffsetMs(targetAsUtcMs);
  const utcGuess1 = targetAsUtcMs - offset1;

  // Second refinement handles crossing a DST boundary between naive UTC and local wall-clock time
  const offset2 = getOffsetMs(utcGuess1);
  const utcFinal = targetAsUtcMs - offset2;

  return new Date(utcFinal);
}

/**
 * Adds `days` calendar days to a plain `YYYY-MM-DD` string using pure calendar arithmetic.
 */
export function addDaysPlainDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 0, 0, 0));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

/**
 * Returns 0 (Sunday) .. 6 (Saturday) for a plain `YYYY-MM-DD` calendar date.
 */
export function getDayOfWeekPlainDate(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0)).getUTCDay();
}

/**
 * Normalizes any plain `YYYY-MM-DD` date (or current date in branch timezone)
 * to its Monday-to-Sunday week range `{ weekStart, weekEnd, dates }`.
 */
export function getWeekRange(dateOrWeekStart?: string, timeZone?: string | null): {
  weekStart: string;
  weekEnd: string;
  dates: string[];
} {
  const baseDate =
    dateOrWeekStart && /^\d{4}-\d{2}-\d{2}$/.test(dateOrWeekStart)
      ? dateOrWeekStart
      : getLocalPartsInTimezone(new Date(), timeZone).date;

  const dow = getDayOfWeekPlainDate(baseDate); // 0=Sun, 1=Mon..6=Sat
  const daysSinceMonday = dow === 0 ? 6 : dow - 1;
  const weekStart = addDaysPlainDate(baseDate, -daysSinceMonday);
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    dates.push(addDaysPlainDate(weekStart, i));
  }
  const weekEnd = dates[6];
  return { weekStart, weekEnd, dates };
}

/**
 * Computes start/end UTC instants and exact elapsed minutes for a shift on `workDate`
 * in the branch timezone, supporting overnight shifts and DST transitions.
 */
export function computeShiftWindowInTimezone(
  workDate: string,
  startTime: string,
  endTime: string,
  timeZone?: string | null
): {
  startUtc: Date;
  endUtc: Date;
  grossMinutes: number;
  isOvernight: boolean;
} {
  const isOvernight = endTime <= startTime;
  const endDate = isOvernight ? addDaysPlainDate(workDate, 1) : workDate;
  const startUtc = zonedLocalToUtc(workDate, startTime, timeZone);
  const endUtc = zonedLocalToUtc(endDate, endTime, timeZone);
  const grossMinutes = Math.max(0, Math.round((endUtc.getTime() - startUtc.getTime()) / 60000));
  return { startUtc, endUtc, grossMinutes, isOvernight };
}

/**
 * Parses either `HH:mm` or ISO datetime string into branch-local `HH:mm`.
 */
export function normalizeToBranchTime(value: string, timeZone?: string | null): string {
  if (/^\d{2}:\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid time value: ${value}`);
  }
  return getLocalPartsInTimezone(parsed, timeZone).time;
}

/**
 * Computes actual net minutes, break/lunch deductions, regular hours, and overtime hours
 * for a work day given local `HH:mm` check-in/out times in the branch timezone.
 */
export function computeWorkedHoursForDay(params: {
  workDate: string;
  checkInTime: string;
  checkOutTime: string;
  timeZone?: string | null;
  shift?: {
    start_time: string;
    end_time: string;
    lunch_deduction_minutes: number;
    overtime_enabled: boolean;
    overtime_limit_hours: number;
  } | null;
  breakMinutes?: number;
  lunchDeductionOverride?: number | null;
}): {
  checkInUtc: Date;
  checkOutUtc: Date;
  grossMinutes: number;
  breakMinutes: number;
  lunchDeductionMinutes: number;
  netMinutes: number;
  actualHours: number;
  regularHours: number;
  overtimeHours: number;
} {
  const { workDate, checkInTime, checkOutTime, timeZone, shift } = params;
  const { startUtc: checkInUtc, endUtc: checkOutUtc, grossMinutes } = computeShiftWindowInTimezone(
    workDate,
    checkInTime,
    checkOutTime,
    timeZone
  );

  const breakMinutes = Math.max(0, Math.round(params.breakMinutes ?? 0));

  let lunchDeductionMinutes = 0;
  if (params.lunchDeductionOverride !== undefined && params.lunchDeductionOverride !== null) {
    lunchDeductionMinutes = Math.max(0, Math.round(params.lunchDeductionOverride));
  } else if (shift && shift.lunch_deduction_minutes > 0 && grossMinutes > shift.lunch_deduction_minutes) {
    lunchDeductionMinutes = shift.lunch_deduction_minutes;
  }

  const netMinutes = Math.max(0, grossMinutes - lunchDeductionMinutes - breakMinutes);
  const actualHours = Number((netMinutes / 60).toFixed(2));

  let overtimeHours = 0;
  if (shift && shift.overtime_enabled) {
    const scheduled = computeShiftWindowInTimezone(
      workDate,
      shift.start_time,
      shift.end_time,
      timeZone
    ).grossMinutes;
    if (netMinutes > scheduled) {
      const extraMinutes = netMinutes - scheduled;
      const maxOtMinutes = Math.max(0, shift.overtime_limit_hours) * 60;
      const credited = Math.min(extraMinutes, maxOtMinutes);
      overtimeHours = Number((credited / 60).toFixed(2));
    }
  }

  const regularHours = Number(Math.max(0, actualHours - overtimeHours).toFixed(2));

  return {
    checkInUtc,
    checkOutUtc,
    grossMinutes,
    breakMinutes,
    lunchDeductionMinutes,
    netMinutes,
    actualHours,
    regularHours,
    overtimeHours,
  };
}
