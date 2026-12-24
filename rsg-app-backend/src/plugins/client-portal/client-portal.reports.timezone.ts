/**
 * Self-contained DST-safe branch timezone & plain-date utilities for Client Portal reports.
 *
 * Domain rules:
 * - Dates are plain YYYY-MM-DD strings.
 * - A day belongs to its branch's IANA timezone (Europe/London by default).
 * - An overnight shift belongs to the calendar day it starts.
 */

import { getActiveLocationTimeZone } from '../../utils/timezone';

export const DEFAULT_REPORT_TIMEZONE = 'Europe/London';

export interface LocalDateTimeParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  minutesFromMidnight: number;
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
}

export function resolveTimezone(tz?: string | null): string {
  const activeLocationTz = getActiveLocationTimeZone();
  const candidate = activeLocationTz || tz?.trim() || DEFAULT_REPORT_TIMEZONE;
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_REPORT_TIMEZONE;
  }
}

export function isValidPlainDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getDayOfWeekPlainDate(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0)).getUTCDay();
}

export function addDaysPlainDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 0, 0, 0));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

export function enumeratePlainDates(fromDate: string, toDate: string): string[] {
  const dates: string[] = [];
  let cur = fromDate;
  while (cur <= toDate) {
    dates.push(cur);
    cur = addDaysPlainDate(cur, 1);
  }
  return dates;
}

export function getLocalPartsInTimezone(
  utcDate: Date,
  timeZone?: string | null
): LocalDateTimeParts {
  const tz = resolveTimezone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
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

  const date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const dayOfWeek = getDayOfWeekPlainDate(date);

  return {
    date,
    time,
    year,
    month,
    day,
    hour,
    minute,
    minutesFromMidnight: hour * 60 + minute,
    dayOfWeek,
  };
}

export function zonedLocalToUtc(
  dateStr: string,
  timeStr: string,
  timeZone?: string | null
): Date {
  const tz = resolveTimezone(timeZone);
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);

  const targetAsUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);

  const getOffsetMs = (utcMs: number): number => {
    const p = getLocalPartsInTimezone(new Date(utcMs), tz);
    const localAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
    return localAsUtcMs - utcMs;
  };

  const offset1 = getOffsetMs(targetAsUtcMs);
  const utcGuess1 = targetAsUtcMs - offset1;
  const offset2 = getOffsetMs(utcGuess1);
  return new Date(targetAsUtcMs - offset2);
}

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

export function parseHhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function getCurrentMondayPlainDate(todayStr: string): string {
  const dow = getDayOfWeekPlainDate(todayStr); // 0=Sun, 1=Mon..6=Sat
  const daysSinceMonday = dow === 0 ? 6 : dow - 1;
  return addDaysPlainDate(todayStr, -daysSinceMonday);
}

export function getMonthBounds(monthStr: string): {
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  daysCount: number;
  previousMonth: string;
} {
  const [year, month] = monthStr.split('-').map(Number);
  const daysCount = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDate = `${monthStr}-01`;
  const endDate = `${monthStr}-${String(daysCount).padStart(2, '0')}`;

  const prevDate = new Date(Date.UTC(year, month - 2, 1));
  const previousMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;

  return { year, month, startDate, endDate, daysCount, previousMonth };
}

/**
 * Returns the date exactly 24 calendar months prior to `todayStr` (YYYY-MM-DD),
 * clamping Feb 29 to Feb 28 when the target year is not a leap year.
 */
export function getTwentyFourMonthsAgoDate(todayStr: string): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  const targetYear = y - 2;
  const maxDayInMonth = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDayInMonth);
  return `${String(targetYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function getTwentyFourMonthsAgoMonth(currentMonthStr: string): string {
  const [y, m] = currentMonthStr.split('-').map(Number);
  return `${String(y - 2).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

/**
 * Groups the days of a month into Monday-Sunday weeks clipped to the month boundaries.
 */
export function clipMonthWeeks(monthStr: string): Array<{
  weekNumber: number;
  startDate: string;
  endDate: string;
  dates: string[];
  isClipped: boolean;
}> {
  const { startDate, endDate } = getMonthBounds(monthStr);
  const weeks: Array<{
    weekNumber: number;
    startDate: string;
    endDate: string;
    dates: string[];
    isClipped: boolean;
  }> = [];

  let cursor = startDate;
  let weekNumber = 1;

  while (cursor <= endDate) {
    const dow = getDayOfWeekPlainDate(cursor); // 0=Sun, 1=Mon..6=Sat
    const daysUntilSunday = dow === 0 ? 0 : 7 - dow;
    const weekSunday = addDaysPlainDate(cursor, daysUntilSunday);
    const clippedEnd = weekSunday > endDate ? endDate : weekSunday;
    const dates = enumeratePlainDates(cursor, clippedEnd);
    const isClipped = dow !== 1 || clippedEnd !== weekSunday || dates.length < 7;

    weeks.push({
      weekNumber,
      startDate: cursor,
      endDate: clippedEnd,
      dates,
      isClipped,
    });

    cursor = addDaysPlainDate(clippedEnd, 1);
    weekNumber++;
  }

  return weeks;
}
