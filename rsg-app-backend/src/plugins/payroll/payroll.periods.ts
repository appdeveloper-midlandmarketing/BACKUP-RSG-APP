import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { payrollService, getTodayInTimeZone } from './payroll.service';
import { addDaysPlainDate, getDayOfWeekPlainDate } from './payroll.timezone';
import type { PayFrequency, PayrollPeriod, PayrollSettings, WeekdayName } from './types';

const WEEKDAY_TO_INDEX: Record<WeekdayName, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const toIso = (val: unknown): string => {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
};

const toIsoOrNull = (val: unknown): string | null => {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
};

const parseJsonArrayOrNull = (val: unknown): string[] | null => {
  if (val === null || val === undefined) return null;
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String) : null;
    } catch {
      return null;
    }
  }
  return null;
};

export function formatPeriodRow(row: any): PayrollPeriod {
  return {
    id: row.id,
    start_date: String(row.start_date).slice(0, 10),
    end_date: String(row.end_date).slice(0, 10),
    pay_frequency: (row.pay_frequency as PayFrequency) || 'weekly',
    status: row.status,
    current_run_id: row.current_run_id ?? null,
    approved_by: row.approved_by ?? null,
    approved_at: toIsoOrNull(row.approved_at),
    locked_by: row.locked_by ?? null,
    locked_at: toIsoOrNull(row.locked_at),
    unlocked_by: row.unlocked_by ?? null,
    unlocked_at: toIsoOrNull(row.unlocked_at),
    unlock_reason: row.unlock_reason ?? null,
    data_changed_after_approval: Boolean(row.data_changed_after_approval),
    data_changed_details: parseJsonArrayOrNull(row.data_changed_details),
    data_changed_detected_at: toIsoOrNull(row.data_changed_detected_at),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

function daysBetweenPlainDates(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const msA = Date.UTC(ay, am - 1, ad);
  const msB = Date.UTC(by, bm - 1, bd);
  return Math.round((msB - msA) / 86400000);
}

function computeMonthlyPeriodSpan(
  dateStr: string,
  monthStartDay: number
): { start_date: string; end_date: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const clampedStartDay = Math.min(28, Math.max(1, monthStartDay));

  let startYear = y;
  let startMonth = m;
  if (d < clampedStartDay) {
    startMonth -= 1;
    if (startMonth < 1) {
      startMonth = 12;
      startYear -= 1;
    }
  }

  let nextYear = startYear;
  let nextMonth = startMonth + 1;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  }

  const start_date = `${String(startYear).padStart(4, '0')}-${String(startMonth).padStart(2, '0')}-${String(clampedStartDay).padStart(2, '0')}`;
  const next_start_date = `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-${String(clampedStartDay).padStart(2, '0')}`;
  const end_date = addDaysPlainDate(next_start_date, -1);

  return { start_date, end_date };
}

/**
 * Pure calculation of the period boundaries [start_date, end_date] containing `dateStr`
 * according to the active pay frequency & week/month start day in PayrollSettings.
 */
export function computePeriodSpanForDate(
  dateStr: string,
  settings: Pick<PayrollSettings, 'pay_frequency' | 'week_start_day' | 'month_start_day'>,
  fortnightAnchorDate?: string
): { start_date: string; end_date: string; pay_frequency: PayFrequency } {
  const freq = settings.pay_frequency || 'weekly';

  if (freq === 'monthly') {
    const span = computeMonthlyPeriodSpan(dateStr, settings.month_start_day || 1);
    return { ...span, pay_frequency: 'monthly' };
  }

  const targetDow = WEEKDAY_TO_INDEX[settings.week_start_day || 'monday'] ?? 1;
  const dow = getDayOfWeekPlainDate(dateStr);
  const diffFromWeekStart = (dow - targetDow + 7) % 7;
  const weekStart = addDaysPlainDate(dateStr, -diffFromWeekStart);

  if (freq === 'weekly') {
    return {
      start_date: weekStart,
      end_date: addDaysPlainDate(weekStart, 6),
      pay_frequency: 'weekly',
    };
  }

  // fortnightly (14 days aligned to week_start_day)
  // Anchor on existing fortnightly period or canonical Monday 2026-01-05 shifted to week_start_day
  const baseMonday = '2026-01-05';
  const baseDow = getDayOfWeekPlainDate(baseMonday);
  const defaultAnchor = addDaysPlainDate(baseMonday, (targetDow - baseDow + 7) % 7);
  const anchor = fortnightAnchorDate || defaultAnchor;

  const deltaDays = daysBetweenPlainDates(anchor, weekStart);
  const weekPairs = Math.floor(deltaDays / 14);
  const start_date = addDaysPlainDate(anchor, weekPairs * 14);
  return {
    start_date,
    end_date: addDaysPlainDate(start_date, 13),
    pay_frequency: 'fortnightly',
  };
}

/**
 * Finds or creates the payroll period covering `dateStr`.
 */
export async function ensurePeriodForDate(
  dateStr: string,
  settingsInput?: PayrollSettings
): Promise<PayrollPeriod> {
  const settings = settingsInput || (await payrollService.getSettings());

  // 1. Check if any existing period already covers dateStr
  const existingCovering: any[] = await prisma.$queryRawUnsafe(
    `SELECT * FROM payroll_periods
     WHERE start_date <= ? AND end_date >= ?
     ORDER BY start_date DESC
     LIMIT 1`,
    dateStr,
    dateStr
  );
  if (existingCovering.length > 0) {
    return formatPeriodRow(existingCovering[0]);
  }

  // 2. For fortnightly alignment, check if there is a previous fortnightly period
  let anchor: string | undefined;
  if (settings.pay_frequency === 'fortnightly') {
    const fnRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT start_date FROM payroll_periods
       WHERE pay_frequency = 'fortnightly'
       ORDER BY start_date DESC
       LIMIT 1`
    );
    if (fnRows.length > 0) {
      anchor = String(fnRows[0].start_date).slice(0, 10);
    }
  }

  const span = computePeriodSpanForDate(dateStr, settings, anchor);

  // Check again by exact span (or overlapping existing period)
  const exactOrOverlap: any[] = await prisma.$queryRawUnsafe(
    `SELECT * FROM payroll_periods
     WHERE (start_date = ? AND end_date = ?)
        OR (start_date <= ? AND end_date >= ?)
     ORDER BY start_date ASC
     LIMIT 1`,
    span.start_date,
    span.end_date,
    span.end_date,
    span.start_date
  );
  if (exactOrOverlap.length > 0) {
    return formatPeriodRow(exactOrOverlap[0]);
  }

  const newId = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT IGNORE INTO payroll_periods (id, start_date, end_date, pay_frequency, status)
     VALUES (?, ?, ?, ?, 'OPEN')`,
    newId,
    span.start_date,
    span.end_date,
    span.pay_frequency
  );

  const createdRows: any[] = await prisma.$queryRawUnsafe(
    `SELECT * FROM payroll_periods WHERE start_date = ? AND end_date = ? LIMIT 1`,
    span.start_date,
    span.end_date
  );
  if (createdRows.length === 0) {
    throw new AppError('PERIOD_CREATION_FAILED', 'Failed to create payroll period', 500);
  }
  return formatPeriodRow(createdRows[0]);
}

/**
 * Ensures the current period (containing today in company timezone) AND the next 4 upcoming periods exist.
 * Returns the ensured periods [current, +1, +2, +3, +4].
 */
export async function ensureUpcomingPeriods(
  referenceDateOverride?: string,
  settingsInput?: PayrollSettings
): Promise<PayrollPeriod[]> {
  const settings = settingsInput || (await payrollService.getSettings());
  const today = referenceDateOverride || getTodayInTimeZone(settings.timezone);

  const ensured: PayrollPeriod[] = [];
  let cursorDate = today;

  // Ensure current period (0) + next 4 upcoming periods (1..4)
  for (let i = 0; i < 5; i++) {
    const period = await ensurePeriodForDate(cursorDate, settings);
    ensured.push(period);
    cursorDate = addDaysPlainDate(period.end_date, 1);
  }

  return ensured;
}

/**
 * Returns the next OPEN period strictly after `afterEndDate`, creating upcoming periods if necessary.
 */
export async function getNextOpenPeriodAfter(
  afterEndDate: string,
  settingsInput?: PayrollSettings
): Promise<PayrollPeriod> {
  const settings = settingsInput || (await payrollService.getSettings());

  const existingOpen: any[] = await prisma.$queryRawUnsafe(
    `SELECT * FROM payroll_periods
     WHERE start_date > ? AND status = 'OPEN'
     ORDER BY start_date ASC
     LIMIT 1`,
    afterEndDate
  );
  if (existingOpen.length > 0) {
    return formatPeriodRow(existingOpen[0]);
  }

  // Walk forward up to 12 periods from afterEndDate + 1 until an OPEN period exists
  let cursor = addDaysPlainDate(afterEndDate, 1);
  for (let i = 0; i < 12; i++) {
    const period = await ensurePeriodForDate(cursor, settings);
    if (period.status === 'OPEN') {
      return period;
    }
    cursor = addDaysPlainDate(period.end_date, 1);
  }

  throw new AppError(
    'NO_OPEN_PERIOD_AVAILABLE',
    'Could not find or create a future OPEN payroll period',
    409
  );
}
