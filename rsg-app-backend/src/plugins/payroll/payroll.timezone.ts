/**
 * Self-contained DST-safe branch timezone and minute-overlap utilities for the Payroll plugin.
 */

import type { WeekdayName } from './types';
import { getActiveLocationTimeZone } from '../../utils/timezone';

const DEFAULT_TIMEZONE = 'Europe/London';

const WEEKDAY_NAMES: WeekdayName[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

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
  weekdayName: WeekdayName;
}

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

export function getDayOfWeekPlainDate(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0)).getUTCDay();
}

export function getWeekdayNamePlainDate(dateStr: string): WeekdayName {
  return WEEKDAY_NAMES[getDayOfWeekPlainDate(dateStr)];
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
    weekdayName: WEEKDAY_NAMES[dayOfWeek],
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
  return h * 60 + m;
}

export function isMinuteInNightWindow(
  minuteOfDay: number,
  windowStartHhmm: string,
  windowEndHhmm: string
): boolean {
  const start = parseHhmmToMinutes(windowStartHhmm);
  const end = parseHhmmToMinutes(windowEndHhmm);
  if (start === end) return false;
  if (start < end) {
    return minuteOfDay >= start && minuteOfDay < end;
  }
  // Overnight window (e.g. 22:00 to 06:00)
  return minuteOfDay >= start || minuteOfDay < end;
}
