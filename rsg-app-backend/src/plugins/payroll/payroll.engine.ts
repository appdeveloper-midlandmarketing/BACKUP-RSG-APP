import crypto from 'crypto';
import type {
  BranchRateOverride,
  EmployeeRateCard,
  LiveGuardState,
  LiveRateKind,
  PayrollExceptionType,
  PayrollSettings,
  RateType,
  ResolvedRatesForDate,
} from './types';
import {
  addDaysPlainDate,
  computeShiftWindowInTimezone,
  enumeratePlainDates,
  getDayOfWeekPlainDate,
  getLocalPartsInTimezone,
  isMinuteInNightWindow,
  resolveTimezone,
} from './payroll.timezone';

// ──────────────────────────────────────────────────────────────────────────────
// PURE ENGINE TYPES (No DB / No Network)
// ──────────────────────────────────────────────────────────────────────────────

export type PayrollLineType =
  | 'REGULAR'
  | 'OVERTIME'
  | 'PREMIUM'
  | 'PAID_LEAVE'
  | 'UNPAID_LEAVE'
  | 'ABSENT';

export type PayrollDayStatus = 'PROVISIONAL' | 'PENDING_REVIEW' | 'IN_PROGRESS';

export interface EngineBranchInput {
  id: string;
  name: string;
  timezone: string;
}

export interface EngineEmployeeInput {
  id: string;
  name: string;
  email?: string | null;
  branch_id: string | null;
  status?: string;
}

export interface EngineShiftInput {
  id: string;
  branch_id: string;
  name: string;
  start_time: string; // HH:mm
  end_time: string; // HH:mm
  lunch_deduction_minutes: number;
  overtime_enabled: boolean;
  overtime_limit_hours: number;
  check_type?: string;
}

export interface EngineShiftAssignmentInput {
  id: string;
  shift_id: string;
  user_id: string;
  start_date: string; // YYYY-MM-DD
  end_date: string | null;
  excluded_dates: string[];
  days_of_week: number[] | null;
}

export interface EngineAttendanceInput {
  id: string;
  user_id: string;
  shift_id: string | null;
  branch_id?: string | null;
  check_in_at: string | null; // ISO UTC
  check_out_at: string | null; // ISO UTC
  method: string; // gps | qr | face | manual
  status: string;
  sync_status: string;
  system_generated: boolean;
  inside_geofence?: boolean | null;
  geofence_authorized?: boolean;
  fraud_flag?: boolean;
  fraud_reason?: string | null;
  notes?: string | null;
  device_time?: string | null;
  server_time?: string | null;
}

export interface EngineApprovedLeaveDayInput {
  leave_request_id: string;
  user_id: string;
  leave_type_id: string;
  leave_type_key: string;
  leave_type_name: string;
  date: string; // YYYY-MM-DD
  is_half_day: boolean;
  half_day_period?: string | null;
  planned_minutes: number; // Full-day planned paid minutes of shift(s) the guard had that day
  branch_id?: string | null;
}

export interface PayrollEngineInput {
  from_date: string; // YYYY-MM-DD
  to_date: string; // YYYY-MM-DD
  settings: PayrollSettings;
  branches: EngineBranchInput[];
  employees: EngineEmployeeInput[];
  shifts: EngineShiftInput[];
  shift_assignments: EngineShiftAssignmentInput[];
  attendances: EngineAttendanceInput[];
  approved_leaves: EngineApprovedLeaveDayInput[];
  employee_rates: EmployeeRateCard[];
  branch_rates: BranchRateOverride[];
  warnings?: string[];
}

export interface PayrollCalculatedLine {
  user_id: string;
  work_date: string;
  attendance_id: string | null;
  shift_id: string | null;
  branch_id: string | null;
  line_type: PayrollLineType;
  premium_kind?: 'night' | 'weekend' | 'bank_holiday' | null;
  minutes: number;
  rate_pence: number;
  amount_pence: number;
  is_manual: boolean;
  note: string;
}

export interface PayrollCalculatedException {
  user_id: string;
  work_date: string;
  attendance_id: string | null;
  shift_id: string | null;
  type: PayrollExceptionType;
  blocking: boolean;
  message: string;
}

export interface PayrollDayResult {
  user_id: string;
  work_date: string;
  status: PayrollDayStatus;
  lines: PayrollCalculatedLine[];
  exceptions: PayrollCalculatedException[];
  notes: string[];
  explanation: string[];
  totals: {
    regular_minutes: number;
    overtime_minutes: number;
    premium_minutes: number;
    paid_leave_minutes: number;
    unpaid_leave_minutes: number;
    absent_minutes: number;
    total_paid_minutes: number;
    regular_pence: number;
    overtime_pence: number;
    premium_pence: number;
    paid_leave_pence: number;
    total_gross_pence: number;
  };
}

export interface PayrollGuardResult {
  user_id: string;
  name: string;
  email: string | null;
  branch_id: string | null;
  days: PayrollDayResult[];
  totals: {
    regular_minutes: number;
    overtime_minutes: number;
    premium_minutes: number;
    paid_leave_minutes: number;
    unpaid_leave_minutes: number;
    absent_minutes: number;
    total_paid_minutes: number;
    regular_pence: number;
    overtime_pence: number;
    premium_pence: number;
    paid_leave_pence: number;
    total_gross_pence: number;
    exception_count: number;
  };
}

export interface PayrollEngineOutput {
  dry_run: true;
  from_date: string;
  to_date: string;
  currency: string;
  input_hash: string;
  warnings: string[];
  guards: PayrollGuardResult[];
  totals: {
    guard_count: number;
    day_count: number;
    total_paid_minutes: number;
    total_gross_pence: number;
    exception_count: number;
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// PURE ARITHMETIC & CANONICAL HASHING
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Exact half-up rounding of `(minutes * rate_pence) / 60` using pure integer arithmetic.
 */
export function roundLineAmountHalfUp(minutes: number, ratePence: number): number {
  if (minutes <= 0 || ratePence <= 0) return 0;
  return Math.floor((minutes * ratePence + 30) / 60);
}

/**
 * Exact integer multiplication for rate multiplier (up to 3 decimal places).
 */
export function applyRateMultiplier(hourlyRatePence: number, multiplier: number): number {
  const milli = Math.round(multiplier * 1000);
  return Math.floor((hourlyRatePence * milli + 500) / 1000);
}

export function formatPenceToGbp(pence: number): string {
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(pence);
  return `${sign}£${(abs / 100).toFixed(2)}`;
}

function stableSortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableSortValue);
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = stableSortValue(obj[key]);
    }
    return sorted;
  }
  return value;
}

export function computePayrollInputHash(input: PayrollEngineInput): string {
  const canonicalInput = {
    from_date: input.from_date,
    to_date: input.to_date,
    settings: input.settings,
    branches: [...input.branches].sort((a, b) => a.id.localeCompare(b.id)),
    employees: [...input.employees].sort((a, b) => a.id.localeCompare(b.id)),
    shifts: [...input.shifts].sort((a, b) => a.id.localeCompare(b.id)),
    shift_assignments: [...input.shift_assignments].sort((a, b) => a.id.localeCompare(b.id)),
    attendances: [...input.attendances].sort((a, b) => a.id.localeCompare(b.id)),
    approved_leaves: [...input.approved_leaves].sort((a, b) =>
      `${a.user_id}:${a.date}:${a.leave_request_id}`.localeCompare(
        `${b.user_id}:${b.date}:${b.leave_request_id}`
      )
    ),
    employee_rates: [...input.employee_rates].sort((a, b) => a.id.localeCompare(b.id)),
    branch_rates: [...input.branch_rates].sort((a, b) => a.id.localeCompare(b.id)),
  };
  const json = JSON.stringify(stableSortValue(canonicalInput));
  return crypto.createHash('sha256').update(json).digest('hex');
}

// ──────────────────────────────────────────────────────────────────────────────
// PURE SECTION 5 RATE RESOLUTION
// ──────────────────────────────────────────────────────────────────────────────

function isRateEffective(
  row: { effective_from: string; effective_from_time?: string | null; effective_to: string | null },
  workDate: string,
  asOfLocalTime?: string | null
): boolean {
  if (row.effective_from > workDate) return false;
  if (row.effective_to && row.effective_to < workDate) return false;
  if (
    row.effective_from === workDate &&
    row.effective_from_time &&
    asOfLocalTime &&
    row.effective_from_time > asOfLocalTime
  ) {
    return false;
  }
  return true;
}

function sortRatesNewestFirst<
  T extends { effective_from: string; effective_from_time?: string | null; created_at: string; id: string }
>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.effective_from !== b.effective_from) {
      return b.effective_from.localeCompare(a.effective_from);
    }
    const aTime = a.effective_from_time || '00:00';
    const bTime = b.effective_from_time || '00:00';
    if (aTime !== bTime) {
      return bTime.localeCompare(aTime);
    }
    if (a.created_at !== b.created_at) {
      return b.created_at.localeCompare(a.created_at);
    }
    return b.id.localeCompare(a.id);
  });
}

export function resolveRatesPure(params: {
  userId: string;
  branchId: string | null;
  workDate: string;
  asOfLocalTime?: string | null;
  settings: PayrollSettings;
  employeeRates: EmployeeRateCard[];
  branchRates: BranchRateOverride[];
}): ResolvedRatesForDate {
  const { userId, branchId, workDate, asOfLocalTime, settings, employeeRates, branchRates } = params;

  const empRate =
    sortRatesNewestFirst(
      employeeRates.filter((r) => r.user_id === userId && isRateEffective(r, workDate, asOfLocalTime))
    )[0] || null;

  const empBranchRates = branchId
    ? sortRatesNewestFirst(
        branchRates.filter(
          (r) =>
            r.branch_id === branchId &&
            r.user_id === userId &&
            isRateEffective(r, workDate, asOfLocalTime)
        )
      )
    : [];

  const branchDefaultRates = branchId
    ? sortRatesNewestFirst(
        branchRates.filter(
          (r) =>
            r.branch_id === branchId &&
            r.user_id === null &&
            isRateEffective(r, workDate, asOfLocalTime)
        )
      )
    : [];

  // 1. Hourly rate: employee+branch override, else employee rate
  const empBranchHourly = empBranchRates.find((r) => r.hourly_rate_pence !== null);
  let hourlyRatePence: number | null = null;
  let hourlySource: ResolvedRatesForDate['hourly_rate_source'] = 'none';

  if (empBranchHourly && empBranchHourly.hourly_rate_pence !== null) {
    hourlyRatePence = empBranchHourly.hourly_rate_pence;
    hourlySource = 'employee_branch_override';
  } else if (empRate) {
    hourlyRatePence = empRate.hourly_rate_pence;
    hourlySource = 'employee_rate';
  }

  // 2. Overtime rate: employee+branch override -> employee override -> branch override -> global default
  const empBranchOt = empBranchRates.find((r) => r.overtime_type !== null);
  const branchDefOt = branchDefaultRates.find((r) => r.overtime_type !== null);

  let otType: RateType | null = null;
  let otFixedPence: number | null = null;
  let otMultiplier: number | null = null;
  let otSource: ResolvedRatesForDate['overtime_source'] = 'none';

  if (empBranchOt && empBranchOt.overtime_type) {
    otType = empBranchOt.overtime_type;
    otFixedPence = empBranchOt.overtime_rate_pence;
    otMultiplier = empBranchOt.overtime_multiplier;
    otSource = 'employee_branch_override';
  } else if (empRate && empRate.overtime_type) {
    otType = empRate.overtime_type;
    otFixedPence = empRate.overtime_rate_pence;
    otMultiplier = empRate.overtime_multiplier;
    otSource = 'employee_override';
  } else if (branchDefOt && branchDefOt.overtime_type) {
    otType = branchDefOt.overtime_type;
    otFixedPence = branchDefOt.overtime_rate_pence;
    otMultiplier = branchDefOt.overtime_multiplier;
    otSource = 'branch_override';
  } else {
    otType = settings.default_overtime.type;
    otFixedPence = settings.default_overtime.rate_pence;
    otMultiplier = settings.default_overtime.multiplier;
    otSource = 'global_default';
  }

  let resolvedOvertimePence: number | null = null;
  if (otType === 'fixed' && otFixedPence !== null) {
    resolvedOvertimePence = otFixedPence;
  } else if (otType === 'multiplier' && otMultiplier !== null && hourlyRatePence !== null) {
    resolvedOvertimePence = applyRateMultiplier(hourlyRatePence, otMultiplier);
  }

  return {
    work_date: workDate,
    user_id: userId,
    branch_id: branchId,
    hourly_rate_pence: hourlyRatePence,
    hourly_rate_source: hourlySource,
    overtime_rate_pence: resolvedOvertimePence,
    overtime_type: otType,
    overtime_multiplier: otMultiplier,
    overtime_source: otSource,
    missing_rate: hourlyRatePence === null,
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// MINUTE-BY-MINUTE PREMIUM RESOLUTION (NO STACKING, HIGHEST RATE WINS)
// ──────────────────────────────────────────────────────────────────────────────

interface MinuteBucket {
  line_type: 'REGULAR' | 'OVERTIME' | 'PREMIUM';
  premium_kind: 'night' | 'weekend' | 'bank_holiday' | null;
  rate_pence: number;
  minutes: number;
}

function resolvePremiumRatePence(
  config: { enabled: boolean; type: RateType; rate_pence: number | null; multiplier: number | null },
  hourlyRatePence: number
): number | null {
  if (!config.enabled) return null;
  if (config.type === 'fixed' && config.rate_pence !== null) {
    return config.rate_pence;
  }
  if (config.type === 'multiplier' && config.multiplier !== null) {
    return applyRateMultiplier(hourlyRatePence, config.multiplier);
  }
  return null;
}

function evaluateIntervalMinutes(params: {
  startMs: number;
  endMs: number;
  skipStartMs?: number;
  skipEndMs?: number;
  baseCategory: 'REGULAR' | 'OVERTIME';
  baseRatePence: number;
  hourlyRatePence: number;
  branchTimezone: string;
  settings: PayrollSettings;
  timedRateResolver?: (localTime: string) => { hourlyRatePence: number; baseRatePence: number } | null;
}): MinuteBucket[] {
  const {
    startMs,
    endMs,
    skipStartMs,
    skipEndMs,
    baseCategory,
    baseRatePence,
    hourlyRatePence,
    branchTimezone,
    settings,
    timedRateResolver,
  } = params;

  if (endMs <= startMs) return [];

  const hasAnyPremium =
    settings.night_premium.enabled ||
    settings.weekend_premium.enabled ||
    settings.bank_holiday_premium.enabled;
  const staticNightRatePence = timedRateResolver
    ? null
    : resolvePremiumRatePence(settings.night_premium, hourlyRatePence);
  const staticWeekendRatePence = timedRateResolver
    ? null
    : resolvePremiumRatePence(settings.weekend_premium, hourlyRatePence);
  const staticBhRatePence = timedRateResolver
    ? null
    : resolvePremiumRatePence(settings.bank_holiday_premium, hourlyRatePence);
  const weekendDaySet = new Set(settings.weekend_premium.days);
  const bhDateSet = new Set(settings.bank_holiday_premium.dates);

  const buckets = new Map<string, MinuteBucket>();

  for (let t = startMs; t < endMs; t += 60000) {
    if (
      skipStartMs !== undefined &&
      skipEndMs !== undefined &&
      t >= skipStartMs &&
      t < skipEndMs
    ) {
      continue;
    }

    const needLocal = hasAnyPremium || Boolean(timedRateResolver);
    const local = needLocal ? getLocalPartsInTimezone(new Date(t), branchTimezone) : null;

    let minuteHourly = hourlyRatePence;
    let winningRate = baseRatePence;
    if (timedRateResolver && local) {
      const resolved = timedRateResolver(local.time);
      if (resolved) {
        minuteHourly = resolved.hourlyRatePence;
        winningRate = resolved.baseRatePence;
      }
    }

    let winningType: 'REGULAR' | 'OVERTIME' | 'PREMIUM' = baseCategory;
    let winningPremium: 'night' | 'weekend' | 'bank_holiday' | null = null;

    const nightRatePence = timedRateResolver
      ? resolvePremiumRatePence(settings.night_premium, minuteHourly)
      : staticNightRatePence;
    const weekendRatePence = timedRateResolver
      ? resolvePremiumRatePence(settings.weekend_premium, minuteHourly)
      : staticWeekendRatePence;
    const bhRatePence = timedRateResolver
      ? resolvePremiumRatePence(settings.bank_holiday_premium, minuteHourly)
      : staticBhRatePence;

    // Only check local timezone properties if at least one premium is enabled
    if (
      local &&
      (nightRatePence !== null || weekendRatePence !== null || bhRatePence !== null)
    ) {
      if (
        nightRatePence !== null &&
        isMinuteInNightWindow(
          local.minutesFromMidnight,
          settings.night_premium.window_start,
          settings.night_premium.window_end
        ) &&
        nightRatePence > winningRate
      ) {
        winningRate = nightRatePence;
        winningType = 'PREMIUM';
        winningPremium = 'night';
      }

      if (
        weekendRatePence !== null &&
        weekendDaySet.has(local.weekdayName) &&
        weekendRatePence > winningRate
      ) {
        winningRate = weekendRatePence;
        winningType = 'PREMIUM';
        winningPremium = 'weekend';
      }

      if (
        bhRatePence !== null &&
        bhDateSet.has(local.date) &&
        bhRatePence > winningRate
      ) {
        winningRate = bhRatePence;
        winningType = 'PREMIUM';
        winningPremium = 'bank_holiday';
      }
    }

    const bucketKey = `${winningType}::${winningPremium || 'base'}::${winningRate}`;
    const existing = buckets.get(bucketKey);
    if (existing) {
      existing.minutes += 1;
    } else {
      buckets.set(bucketKey, {
        line_type: winningType,
        premium_kind: winningPremium,
        rate_pence: winningRate,
        minutes: 1,
      });
    }
  }

  return Array.from(buckets.values()).sort((a, b) =>
    `${a.line_type}:${a.premium_kind || ''}:${a.rate_pence}`.localeCompare(
      `${b.line_type}:${b.premium_kind || ''}:${b.rate_pence}`
    )
  );
}

/**
 * Pure single-instant rate & live state evaluator that reuses the exact same
 * shift window, overtime limit, and non-stacking premium rules as `calculatePayroll`.
 */
export function evaluateRateAtInstant(params: {
  instantMs: number;
  checkInMs: number;
  workDate: string;
  shift: EngineShiftInput | null;
  branchTimezone: string;
  userId: string;
  branchId: string | null;
  settings: PayrollSettings;
  employeeRates: EmployeeRateCard[];
  branchRates: BranchRateOverride[];
}): {
  rate_pence: number | null;
  rate_kind: LiveRateKind;
  hourly_rate_pence: number | null;
  hourly_rate_source: ResolvedRatesForDate['hourly_rate_source'];
  overtime_rate_pence: number | null;
  overtime_type: RateType | null;
  overtime_multiplier: number | null;
  missing_rate: boolean;
  state: LiveGuardState;
  scheduled_start_ms: number | null;
  scheduled_end_ms: number | null;
  max_payable_end_ms: number | null;
} {
  const {
    instantMs,
    checkInMs,
    workDate,
    shift,
    branchTimezone,
    userId,
    branchId,
    settings,
    employeeRates,
    branchRates,
  } = params;

  const tz = resolveTimezone(branchTimezone || settings.timezone);
  const localNow = getLocalPartsInTimezone(new Date(instantMs), tz);
  const rates = resolveRatesPure({
    userId,
    branchId,
    workDate,
    asOfLocalTime: localNow.date === workDate ? localNow.time : null,
    settings,
    employeeRates,
    branchRates,
  });

  let scheduledStartMs: number | null = null;
  let scheduledEndMs: number | null = null;
  let maxPayableEndMs: number | null = null;

  if (shift) {
    const sched = computeShiftWindowInTimezone(workDate, shift.start_time, shift.end_time, tz);
    scheduledStartMs = sched.startUtc.getTime();
    scheduledEndMs = sched.endUtc.getTime();
    maxPayableEndMs = shift.overtime_enabled
      ? scheduledEndMs + Math.max(0, shift.overtime_limit_hours) * 3600 * 1000
      : scheduledEndMs;
  } else {
    // Unscheduled shift safety cap: 24h without clock-out transitions to WAITING_FOR_CLOCK_OUT
    maxPayableEndMs = checkInMs + 24 * 3600 * 1000;
  }

  const isWaitingForClockOut = maxPayableEndMs !== null && instantMs >= maxPayableEndMs;
  const state: LiveGuardState = isWaitingForClockOut ? 'WAITING_FOR_CLOCK_OUT' : 'EARNING';

  if (rates.missing_rate || rates.hourly_rate_pence === null) {
    return {
      rate_pence: null,
      rate_kind: 'none',
      hourly_rate_pence: null,
      hourly_rate_source: rates.hourly_rate_source,
      overtime_rate_pence: rates.overtime_rate_pence,
      overtime_type: rates.overtime_type,
      overtime_multiplier: rates.overtime_multiplier,
      missing_rate: true,
      state,
      scheduled_start_ms: scheduledStartMs,
      scheduled_end_ms: scheduledEndMs,
      max_payable_end_ms: maxPayableEndMs,
    };
  }

  // Evaluate the minute containing `instantMs` (or the last payable minute if waiting for clock-out)
  const evalInstantMs =
    isWaitingForClockOut && maxPayableEndMs !== null
      ? Math.max(checkInMs, maxPayableEndMs - 60000)
      : instantMs;
  const minuteStartMs = Math.floor(evalInstantMs / 60000) * 60000;

  const isInOvertimeWindow =
    Boolean(shift) &&
    Boolean(shift?.overtime_enabled) &&
    (shift?.overtime_limit_hours ?? 0) > 0 &&
    scheduledEndMs !== null &&
    evalInstantMs >= scheduledEndMs;

  const baseCategory: 'REGULAR' | 'OVERTIME' = isInOvertimeWindow ? 'OVERTIME' : 'REGULAR';
  const baseRatePence =
    isInOvertimeWindow && rates.overtime_rate_pence !== null
      ? rates.overtime_rate_pence
      : rates.hourly_rate_pence;

  const buckets = evaluateIntervalMinutes({
    startMs: minuteStartMs,
    endMs: minuteStartMs + 60000,
    baseCategory,
    baseRatePence,
    hourlyRatePence: rates.hourly_rate_pence,
    branchTimezone: tz,
    settings,
  });

  const bucket = buckets[0];
  let rateKind: LiveRateKind = isInOvertimeWindow ? 'overtime' : 'normal';
  let ratePence = baseRatePence;
  if (bucket) {
    ratePence = bucket.rate_pence;
    if (bucket.line_type === 'PREMIUM' && bucket.premium_kind) {
      rateKind = bucket.premium_kind;
    } else if (bucket.line_type === 'OVERTIME') {
      rateKind = 'overtime';
    } else {
      rateKind = 'normal';
    }
  }

  return {
    rate_pence: ratePence,
    rate_kind: rateKind,
    hourly_rate_pence: rates.hourly_rate_pence,
    hourly_rate_source: rates.hourly_rate_source,
    overtime_rate_pence: rates.overtime_rate_pence,
    overtime_type: rates.overtime_type,
    overtime_multiplier: rates.overtime_multiplier,
    missing_rate: false,
    state,
    scheduled_start_ms: scheduledStartMs,
    scheduled_end_ms: scheduledEndMs,
    max_payable_end_ms: maxPayableEndMs,
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// ATTENDANCE WORK-DATE ASSIGNMENT & OVERLAP DETECTION
// ──────────────────────────────────────────────────────────────────────────────

export function resolveAttendanceWorkDate(
  att: EngineAttendanceInput,
  shift: EngineShiftInput | null,
  branchTimezone: string,
  assignments: EngineShiftAssignmentInput[]
): string {
  const refIso = att.check_in_at || att.device_time || att.server_time;
  if (!refIso) return '';
  const refDate = new Date(refIso);
  const local = getLocalPartsInTimezone(refDate, branchTimezone);

  if (shift && shift.end_time <= shift.start_time) {
    // Overnight shift: if clocked in early morning before shift end and scheduled yesterday,
    // attribute to yesterday's start date.
    const [endH, endM] = shift.end_time.split(':').map(Number);
    const endMinutes = endH * 60 + endM;
    if (local.minutesFromMidnight <= endMinutes) {
      const yesterday = addDaysPlainDate(local.date, -1);
      const hasYesterday = assignments.some(
        (a) =>
          a.user_id === att.user_id &&
          a.shift_id === shift.id &&
          isDateInAssignment(a, yesterday)
      );
      if (hasYesterday) {
        return yesterday;
      }
    }
  }

  return local.date;
}

export function isDateInAssignment(a: EngineShiftAssignmentInput, dateStr: string): boolean {
  if (dateStr < a.start_date) return false;
  if (a.end_date && dateStr > a.end_date) return false;
  if (a.excluded_dates.includes(dateStr)) return false;
  if (a.days_of_week && a.days_of_week.length > 0) {
    const dow = getDayOfWeekPlainDate(dateStr);
    if (!a.days_of_week.includes(dow)) return false;
  }
  return true;
}

function findOverlappingAttendanceIds(attendances: EngineAttendanceInput[]): Set<string> {
  const overlappingIds = new Set<string>();
  const byUser = new Map<string, EngineAttendanceInput[]>();

  for (const a of attendances) {
    if (!a.check_in_at || !a.check_out_at) continue;
    const list = byUser.get(a.user_id) || [];
    list.push(a);
    byUser.set(a.user_id, list);
  }

  for (const list of byUser.values()) {
    const sorted = [...list].sort(
      (a, b) => new Date(a.check_in_at!).getTime() - new Date(b.check_in_at!).getTime()
    );
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      const aStart = new Date(a.check_in_at!).getTime();
      const aEnd = new Date(a.check_out_at!).getTime();
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        const bStart = new Date(b.check_in_at!).getTime();
        const bEnd = new Date(b.check_out_at!).getTime();
        if (bStart >= aEnd) break;
        if (aStart < bEnd && bStart < aEnd) {
          overlappingIds.add(a.id);
          overlappingIds.add(b.id);
        }
      }
    }
  }

  return overlappingIds;
}

// ──────────────────────────────────────────────────────────────────────────────
// MAIN PURE CALCULATION ENGINE
// ──────────────────────────────────────────────────────────────────────────────

export function calculatePayroll(input: PayrollEngineInput): PayrollEngineOutput {
  const inputHash = computePayrollInputHash(input);
  const dates = enumeratePlainDates(input.from_date, input.to_date);
  const blockingSet = new Set<string>(input.settings.blocking_exception_types || []);

  const branchMap = new Map<string, EngineBranchInput>();
  for (const b of input.branches) branchMap.set(b.id, b);

  const shiftMap = new Map<string, EngineShiftInput>();
  for (const s of input.shifts) shiftMap.set(s.id, s);

  const leavePayRuleById = new Map<string, boolean>();
  const leavePayRuleByKey = new Map<string, boolean>();
  for (const r of input.settings.leave_pay_rules || []) {
    leavePayRuleById.set(r.leave_type_id, r.is_paid);
    leavePayRuleByKey.set(r.leave_type_key.toLowerCase(), r.is_paid);
  }

  const overlappingIds = findOverlappingAttendanceIds(input.attendances);

  // Pre-index attendances by (user_id, work_date)
  const attByUserDate = new Map<string, EngineAttendanceInput[]>();
  const sortedAttendances = [...input.attendances].sort((a, b) =>
    (a.check_in_at || a.device_time || a.id).localeCompare(
      b.check_in_at || b.device_time || b.id
    )
  );

  for (const att of sortedAttendances) {
    const shift = att.shift_id ? shiftMap.get(att.shift_id) || null : null;
    const emp = input.employees.find((e) => e.id === att.user_id);
    const branchId = att.branch_id || shift?.branch_id || emp?.branch_id || null;
    const branchTz = resolveTimezone(
      (branchId ? branchMap.get(branchId)?.timezone : null) || input.settings.timezone
    );
    const workDate = resolveAttendanceWorkDate(
      att,
      shift,
      branchTz,
      input.shift_assignments
    );
    if (!workDate || workDate < input.from_date || workDate > input.to_date) continue;
    const key = `${att.user_id}::${workDate}`;
    const list = attByUserDate.get(key) || [];
    list.push(att);
    attByUserDate.set(key, list);
  }

  // Pre-index approved leaves by (user_id, date)
  const leaveByUserDate = new Map<string, EngineApprovedLeaveDayInput[]>();
  for (const lv of input.approved_leaves) {
    if (lv.date < input.from_date || lv.date > input.to_date) continue;
    const key = `${lv.user_id}::${lv.date}`;
    const list = leaveByUserDate.get(key) || [];
    list.push(lv);
    leaveByUserDate.set(key, list);
  }

  const sortedEmployees = [...input.employees].sort((a, b) => a.id.localeCompare(b.id));

  let grandTotalPaidMinutes = 0;
  let grandTotalGrossPence = 0;
  let grandExceptionCount = 0;
  let totalDayCount = 0;

  const guards: PayrollGuardResult[] = sortedEmployees.map((emp) => {
    const days: PayrollDayResult[] = [];

    for (const workDate of dates) {
      totalDayCount++;
      const lines: PayrollCalculatedLine[] = [];
      const exceptions: PayrollCalculatedException[] = [];
      const notes: string[] = [];
      const explanation: string[] = [];

      const dayAttendances = attByUserDate.get(`${emp.id}::${workDate}`) || [];
      const dayLeaves = leaveByUserDate.get(`${emp.id}::${workDate}`) || [];
      const scheduledShifts = input.shift_assignments
        .filter((a) => a.user_id === emp.id && isDateInAssignment(a, workDate))
        .map((a) => shiftMap.get(a.shift_id))
        .filter((s): s is EngineShiftInput => Boolean(s))
        .sort((a, b) => a.id.localeCompare(b.id));

      const matchedShiftIds = new Set<string>();
      let hasInProgress = false;

      // 1. Process attendance records on this day
      for (const att of dayAttendances) {
        const shift = att.shift_id ? shiftMap.get(att.shift_id) || null : null;
        if (shift) matchedShiftIds.add(shift.id);

        const branchId = att.branch_id || shift?.branch_id || emp.branch_id || null;
        const branch = branchId ? branchMap.get(branchId) || null : null;
        const branchTz = resolveTimezone(branch?.timezone || input.settings.timezone);

        const attExceptions: PayrollCalculatedException[] = [];
        const addEx = (type: PayrollExceptionType, message: string) => {
          attExceptions.push({
            user_id: emp.id,
            work_date: workDate,
            attendance_id: att.id,
            shift_id: shift?.id ?? null,
            type,
            blocking: blockingSet.has(type),
            message,
          });
        };

        // Eligibility checks (Section 6 Step 1)
        if (!att.check_in_at || !att.check_out_at || att.status === 'checked_in') {
          hasInProgress = true;
          addEx(
            'missing_clock_out',
            'Attendance is missing a clock-out (shift in progress or guard did not clock out).'
          );
        }
        if (att.system_generated) {
          addEx(
            'system_generated_clock_out',
            'Clock-out was system-generated and requires admin confirmation.'
          );
        }
        if (att.sync_status !== 'synced') {
          addEx(
            'pending_sync_or_unverified',
            `Attendance sync status is '${att.sync_status}' (not synced/verified by server).`
          );
        }
        const isGpsShift = shift?.check_type === 'gps' || att.method === 'gps';
        if (isGpsShift && att.inside_geofence === false && !att.geofence_authorized) {
          addEx(
            'outside_geofence',
            'Attendance was recorded outside the branch geofence without an authorised exception.'
          );
        }
        if (att.fraud_flag) {
          addEx(
            'fraud_flag',
            att.fraud_reason || 'Attendance has an unresolved fraud flag.'
          );
        }
        if (overlappingIds.has(att.id)) {
          addEx(
            'overlapping_attendance',
            'Attendance overlaps with another attendance record for this guard.'
          );
        }

        if (attExceptions.length > 0) {
          exceptions.push(...attExceptions);
          explanation.push(
            `Attendance ${att.id} held back (${attExceptions.map((e) => e.type).join(', ')}); 0p paid automatically.`
          );
          continue;
        }

        const isManual = att.method === 'manual';
        if (isManual) {
          notes.push('Manual attendance entry (payable, labelled manual for review).');
        }

        // Resolve rates for workDate (Section 5)
        const checkInLocal = getLocalPartsInTimezone(new Date(att.check_in_at!), branchTz);
        const hasTimedRatesOnDate =
          input.employee_rates.some(
            (r) => r.user_id === emp.id && r.effective_from === workDate && Boolean(r.effective_from_time)
          ) ||
          (branchId !== null &&
            input.branch_rates.some(
              (r) =>
                r.branch_id === branchId &&
                (r.user_id === emp.id || r.user_id === null) &&
                r.effective_from === workDate &&
                Boolean(r.effective_from_time)
            ));

        const rates = resolveRatesPure({
          userId: emp.id,
          branchId,
          workDate,
          asOfLocalTime:
            hasTimedRatesOnDate && checkInLocal.date === workDate ? checkInLocal.time : null,
          settings: input.settings,
          employeeRates: input.employee_rates,
          branchRates: input.branch_rates,
        });

        if (rates.missing_rate || rates.hourly_rate_pence === null) {
          exceptions.push({
            user_id: emp.id,
            work_date: workDate,
            attendance_id: att.id,
            shift_id: shift?.id ?? null,
            type: 'no_pay_rate',
            blocking: blockingSet.has('no_pay_rate'),
            message: `No pay rate configured for ${emp.name} on ${workDate}.`,
          });
          explanation.push(
            `No active hourly pay rate found for ${workDate}; nothing paid until rate card is added.`
          );
          continue;
        }

        const hourlyRatePence = rates.hourly_rate_pence;
        const checkInMs = Math.round(new Date(att.check_in_at!).getTime() / 60000) * 60000;
        const checkOutMs = Math.round(new Date(att.check_out_at!).getTime() / 60000) * 60000;

        if (checkOutMs <= checkInMs) {
          notes.push(`Attendance ${att.id} has 0 elapsed minutes.`);
          continue;
        }

        // Step 3: Split into windows W and E (Section 6)
        let wStartMs = checkInMs;
        let wEndMs = checkOutMs;
        let eStartMs = checkOutMs;
        let eEndMs = checkOutMs;

        if (shift) {
          const sched = computeShiftWindowInTimezone(
            workDate,
            shift.start_time,
            shift.end_time,
            branchTz
          );
          const schedStartMs = sched.startUtc.getTime();
          const schedEndMs = sched.endUtc.getTime();

          // Early arrival before scheduled start is not paid (note only)
          if (checkInMs < schedStartMs) {
            const earlyMins = Math.round((Math.min(checkOutMs, schedStartMs) - checkInMs) / 60000);
            if (earlyMins > 0) {
              const msg = `Clocked in ${earlyMins} min before scheduled start (${shift.start_time}); early time is not paid.`;
              notes.push(msg);
              explanation.push(msg);
            }
          }

          wStartMs = Math.max(checkInMs, schedStartMs);
          wEndMs = Math.min(checkOutMs, schedEndMs);
          eStartMs = Math.max(checkInMs, schedEndMs);
          eEndMs = checkOutMs;

          explanation.push(
            `Shift ${shift.name} (${shift.start_time}–${shift.end_time}, ${branchTz}): hourly rate ${formatPenceToGbp(hourlyRatePence)}/hr (${rates.hourly_rate_source}).`
          );
        } else {
          notes.push('Unscheduled attendance (no shift linked); treated as regular time.');
          explanation.push(
            `Unscheduled attendance: hourly rate ${formatPenceToGbp(hourlyRatePence)}/hr (${rates.hourly_rate_source}).`
          );
        }

        // Regular window W minus lunch deduction
        const wRawMinutes = wEndMs > wStartMs ? Math.round((wEndMs - wStartMs) / 60000) : 0;
        let lunchSkipStartMs: number | undefined;
        let lunchSkipEndMs: number | undefined;
        let appliedLunch = 0;

        if (shift && shift.lunch_deduction_minutes > 0 && wRawMinutes > shift.lunch_deduction_minutes) {
          appliedLunch = shift.lunch_deduction_minutes;
          const midOffsetMinutes = Math.floor((wRawMinutes - appliedLunch) / 2);
          lunchSkipStartMs = wStartMs + midOffsetMinutes * 60000;
          lunchSkipEndMs = lunchSkipStartMs + appliedLunch * 60000;
        }

        if (wRawMinutes > 0) {
          const regBuckets = evaluateIntervalMinutes({
            startMs: wStartMs,
            endMs: wEndMs,
            skipStartMs: lunchSkipStartMs,
            skipEndMs: lunchSkipEndMs,
            baseCategory: 'REGULAR',
            baseRatePence: hourlyRatePence,
            hourlyRatePence,
            branchTimezone: branchTz,
            settings: input.settings,
            timedRateResolver: hasTimedRatesOnDate
              ? (localTime) => {
                  const r = resolveRatesPure({
                    userId: emp.id,
                    branchId,
                    workDate,
                    asOfLocalTime: localTime,
                    settings: input.settings,
                    employeeRates: input.employee_rates,
                    branchRates: input.branch_rates,
                  });
                  if (r.hourly_rate_pence === null) return null;
                  return {
                    hourlyRatePence: r.hourly_rate_pence,
                    baseRatePence: r.hourly_rate_pence,
                  };
                }
              : undefined,
          });

          for (const b of regBuckets) {
            const amount = roundLineAmountHalfUp(b.minutes, b.rate_pence);
            const label =
              b.line_type === 'PREMIUM'
                ? `${b.premium_kind?.replace('_', ' ')} premium`
                : 'Regular hours';
            const manualTag = isManual ? ' [manual]' : '';
            lines.push({
              user_id: emp.id,
              work_date: workDate,
              attendance_id: att.id,
              shift_id: shift?.id ?? null,
              branch_id: branchId,
              line_type: b.line_type,
              premium_kind: b.premium_kind,
              minutes: b.minutes,
              rate_pence: b.rate_pence,
              amount_pence: amount,
              is_manual: isManual,
              note: `${label}${manualTag}${appliedLunch > 0 && b.line_type === 'REGULAR' ? ` (after ${appliedLunch} min lunch deduction)` : ''}`,
            });
            explanation.push(
              `${label}: ${b.minutes} min / 60 × ${formatPenceToGbp(b.rate_pence)} = ${formatPenceToGbp(amount)}.`
            );
          }
        }

        // Step 4: Overtime (only after scheduled end)
        const extraMinutes = eEndMs > eStartMs ? Math.round((eEndMs - eStartMs) / 60000) : 0;
        if (extraMinutes > 0 && shift) {
          if (!shift.overtime_enabled) {
            exceptions.push({
              user_id: emp.id,
              work_date: workDate,
              attendance_id: att.id,
              shift_id: shift.id,
              type: 'extra_time_not_allowed',
              blocking: blockingSet.has('extra_time_not_allowed'),
              message: `${extraMinutes} extra min worked after ${shift.end_time}, but overtime is disabled on shift '${shift.name}'.`,
            });
            explanation.push(
              `Extra time ${extraMinutes} min after shift end not paid (overtime disabled -> exception).`
            );
          } else {
            const limitMinutes = Math.max(0, shift.overtime_limit_hours) * 60;
            const payableOtMinutes = Math.min(extraMinutes, limitMinutes);
            const aboveLimitMinutes = extraMinutes - payableOtMinutes;

            if (payableOtMinutes > 0) {
              const otRatePence = rates.overtime_rate_pence ?? hourlyRatePence;
              const payableOtEndMs = eStartMs + payableOtMinutes * 60000;
              const otBuckets = evaluateIntervalMinutes({
                startMs: eStartMs,
                endMs: payableOtEndMs,
                baseCategory: 'OVERTIME',
                baseRatePence: otRatePence,
                hourlyRatePence,
                branchTimezone: branchTz,
                settings: input.settings,
                timedRateResolver: hasTimedRatesOnDate
                  ? (localTime) => {
                      const r = resolveRatesPure({
                        userId: emp.id,
                        branchId,
                        workDate,
                        asOfLocalTime: localTime,
                        settings: input.settings,
                        employeeRates: input.employee_rates,
                        branchRates: input.branch_rates,
                      });
                      if (r.hourly_rate_pence === null) return null;
                      return {
                        hourlyRatePence: r.hourly_rate_pence,
                        baseRatePence: r.overtime_rate_pence ?? r.hourly_rate_pence,
                      };
                    }
                  : undefined,
              });

              for (const b of otBuckets) {
                const amount = roundLineAmountHalfUp(b.minutes, b.rate_pence);
                const label =
                  b.line_type === 'PREMIUM'
                    ? `${b.premium_kind?.replace('_', ' ')} premium (overtime window)`
                    : `Overtime (${rates.overtime_source.replace(/_/g, ' ')})`;
                lines.push({
                  user_id: emp.id,
                  work_date: workDate,
                  attendance_id: att.id,
                  shift_id: shift.id,
                  branch_id: branchId,
                  line_type: b.line_type,
                  premium_kind: b.premium_kind,
                  minutes: b.minutes,
                  rate_pence: b.rate_pence,
                  amount_pence: amount,
                  is_manual: isManual,
                  note: `${label}${isManual ? ' [manual]' : ''}`,
                });
                explanation.push(
                  `${label}: ${b.minutes} min / 60 × ${formatPenceToGbp(b.rate_pence)} = ${formatPenceToGbp(amount)}.`
                );
              }
            }

            if (aboveLimitMinutes > 0) {
              exceptions.push({
                user_id: emp.id,
                work_date: workDate,
                attendance_id: att.id,
                shift_id: shift.id,
                type: 'extra_time_above_limit',
                blocking: blockingSet.has('extra_time_above_limit'),
                message: `${aboveLimitMinutes} min worked beyond the ${shift.overtime_limit_hours}h overtime limit on shift '${shift.name}'.`,
              });
              explanation.push(
                `${aboveLimitMinutes} extra min above ${shift.overtime_limit_hours}h limit held as exception.`
              );
            }
          }
        }
      }

      // 2. Process approved leave days (Section 7)
      for (const lv of dayLeaves) {
        const leaveMinutes = lv.is_half_day
          ? Math.floor((lv.planned_minutes + 1) / 2)
          : lv.planned_minutes;

        if (leaveMinutes <= 0) {
          const msg = `Approved ${lv.leave_type_name} on non-working day (0 planned shift minutes); no leave pay.`;
          notes.push(msg);
          explanation.push(msg);
          continue;
        }

        const isPaid =
          leavePayRuleById.get(lv.leave_type_id) ??
          leavePayRuleByKey.get(lv.leave_type_key.toLowerCase()) ??
          (lv.leave_type_key.toLowerCase() !== 'unpaid');

        if (!isPaid) {
          lines.push({
            user_id: emp.id,
            work_date: workDate,
            attendance_id: null,
            shift_id: null,
            branch_id: lv.branch_id ?? emp.branch_id,
            line_type: 'UNPAID_LEAVE',
            premium_kind: null,
            minutes: leaveMinutes,
            rate_pence: 0,
            amount_pence: 0,
            is_manual: false,
            note: `Unpaid leave (${lv.leave_type_name}${lv.is_half_day ? ', half day' : ''})`,
          });
          explanation.push(
            `Unpaid leave (${lv.leave_type_name}): ${leaveMinutes} min at £0.00.`
          );
          continue;
        }

        const rates = resolveRatesPure({
          userId: emp.id,
          branchId: lv.branch_id ?? emp.branch_id,
          workDate,
          settings: input.settings,
          employeeRates: input.employee_rates,
          branchRates: input.branch_rates,
        });

        if (rates.missing_rate || rates.hourly_rate_pence === null) {
          exceptions.push({
            user_id: emp.id,
            work_date: workDate,
            attendance_id: null,
            shift_id: null,
            type: 'no_pay_rate',
            blocking: blockingSet.has('no_pay_rate'),
            message: `No pay rate configured for paid leave (${lv.leave_type_name}) on ${workDate}.`,
          });
          explanation.push(
            `Paid leave (${lv.leave_type_name}, ${leaveMinutes} min) held: no pay rate on ${workDate}.`
          );
          continue;
        }

        const amount = roundLineAmountHalfUp(leaveMinutes, rates.hourly_rate_pence);
        lines.push({
          user_id: emp.id,
          work_date: workDate,
          attendance_id: null,
          shift_id: null,
          branch_id: lv.branch_id ?? emp.branch_id,
          line_type: 'PAID_LEAVE',
          premium_kind: null,
          minutes: leaveMinutes,
          rate_pence: rates.hourly_rate_pence,
          amount_pence: amount,
          is_manual: false,
          note: `Paid leave (${lv.leave_type_name}${lv.is_half_day ? ', half day 50%' : ''})`,
        });
        explanation.push(
          `Paid leave (${lv.leave_type_name}): ${leaveMinutes} min / 60 × ${formatPenceToGbp(rates.hourly_rate_pence)} = ${formatPenceToGbp(amount)}.`
        );
      }

      // 3. Process planned shifts with no attendance and no approved leave (Absent without leave)
      if (dayLeaves.length === 0) {
        for (const shift of scheduledShifts) {
          if (matchedShiftIds.has(shift.id)) continue;
          const branch = branchMap.get(shift.branch_id);
          const branchTz = resolveTimezone(branch?.timezone || input.settings.timezone);
          const sched = computeShiftWindowInTimezone(
            workDate,
            shift.start_time,
            shift.end_time,
            branchTz
          );
          const lunch =
            shift.lunch_deduction_minutes > 0 && sched.grossMinutes > shift.lunch_deduction_minutes
              ? shift.lunch_deduction_minutes
              : 0;
          const plannedMinutes = Math.max(0, sched.grossMinutes - lunch);

          lines.push({
            user_id: emp.id,
            work_date: workDate,
            attendance_id: null,
            shift_id: shift.id,
            branch_id: shift.branch_id,
            line_type: 'ABSENT',
            premium_kind: null,
            minutes: plannedMinutes,
            rate_pence: 0,
            amount_pence: 0,
            is_manual: false,
            note: `Absent without leave for shift '${shift.name}'`,
          });
          exceptions.push({
            user_id: emp.id,
            work_date: workDate,
            attendance_id: null,
            shift_id: shift.id,
            type: 'absent_without_leave',
            blocking: blockingSet.has('absent_without_leave'),
            message: `Planned shift '${shift.name}' (${shift.start_time}–${shift.end_time}) had no attendance and no approved leave.`,
          });
          explanation.push(
            `Absent without leave for ${shift.name} (${plannedMinutes} planned min): £0.00 + exception.`
          );
        }
      }

      // Compute day totals
      let regularMinutes = 0;
      let overtimeMinutes = 0;
      let premiumMinutes = 0;
      let paidLeaveMinutes = 0;
      let unpaidLeaveMinutes = 0;
      let absentMinutes = 0;
      let regularPence = 0;
      let overtimePence = 0;
      let premiumPence = 0;
      let paidLeavePence = 0;

      for (const l of lines) {
        if (l.line_type === 'REGULAR') {
          regularMinutes += l.minutes;
          regularPence += l.amount_pence;
        } else if (l.line_type === 'OVERTIME') {
          overtimeMinutes += l.minutes;
          overtimePence += l.amount_pence;
        } else if (l.line_type === 'PREMIUM') {
          premiumMinutes += l.minutes;
          premiumPence += l.amount_pence;
        } else if (l.line_type === 'PAID_LEAVE') {
          paidLeaveMinutes += l.minutes;
          paidLeavePence += l.amount_pence;
        } else if (l.line_type === 'UNPAID_LEAVE') {
          unpaidLeaveMinutes += l.minutes;
        } else if (l.line_type === 'ABSENT') {
          absentMinutes += l.minutes;
        }
      }

      const totalPaidMinutes =
        regularMinutes + overtimeMinutes + premiumMinutes + paidLeaveMinutes;
      const totalGrossPence =
        regularPence + overtimePence + premiumPence + paidLeavePence;

      const dayStatus: PayrollDayStatus =
        exceptions.length > 0
          ? 'PENDING_REVIEW'
          : hasInProgress
          ? 'IN_PROGRESS'
          : 'PROVISIONAL';

      days.push({
        user_id: emp.id,
        work_date: workDate,
        status: dayStatus,
        lines,
        exceptions,
        notes,
        explanation,
        totals: {
          regular_minutes: regularMinutes,
          overtime_minutes: overtimeMinutes,
          premium_minutes: premiumMinutes,
          paid_leave_minutes: paidLeaveMinutes,
          unpaid_leave_minutes: unpaidLeaveMinutes,
          absent_minutes: absentMinutes,
          total_paid_minutes: totalPaidMinutes,
          regular_pence: regularPence,
          overtime_pence: overtimePence,
          premium_pence: premiumPence,
          paid_leave_pence: paidLeavePence,
          total_gross_pence: totalGrossPence,
        },
      });
    }

    const guardTotals = days.reduce(
      (acc, d) => {
        acc.regular_minutes += d.totals.regular_minutes;
        acc.overtime_minutes += d.totals.overtime_minutes;
        acc.premium_minutes += d.totals.premium_minutes;
        acc.paid_leave_minutes += d.totals.paid_leave_minutes;
        acc.unpaid_leave_minutes += d.totals.unpaid_leave_minutes;
        acc.absent_minutes += d.totals.absent_minutes;
        acc.total_paid_minutes += d.totals.total_paid_minutes;
        acc.regular_pence += d.totals.regular_pence;
        acc.overtime_pence += d.totals.overtime_pence;
        acc.premium_pence += d.totals.premium_pence;
        acc.paid_leave_pence += d.totals.paid_leave_pence;
        acc.total_gross_pence += d.totals.total_gross_pence;
        acc.exception_count += d.exceptions.length;
        return acc;
      },
      {
        regular_minutes: 0,
        overtime_minutes: 0,
        premium_minutes: 0,
        paid_leave_minutes: 0,
        unpaid_leave_minutes: 0,
        absent_minutes: 0,
        total_paid_minutes: 0,
        regular_pence: 0,
        overtime_pence: 0,
        premium_pence: 0,
        paid_leave_pence: 0,
        total_gross_pence: 0,
        exception_count: 0,
      }
    );

    grandTotalPaidMinutes += guardTotals.total_paid_minutes;
    grandTotalGrossPence += guardTotals.total_gross_pence;
    grandExceptionCount += guardTotals.exception_count;

    return {
      user_id: emp.id,
      name: emp.name,
      email: emp.email ?? null,
      branch_id: emp.branch_id ?? null,
      days,
      totals: guardTotals,
    };
  });

  return {
    dry_run: true,
    from_date: input.from_date,
    to_date: input.to_date,
    currency: input.settings.currency,
    input_hash: inputHash,
    warnings: [...(input.warnings || [])],
    guards,
    totals: {
      guard_count: guards.length,
      day_count: totalDayCount,
      total_paid_minutes: grandTotalPaidMinutes,
      total_gross_pence: grandTotalGrossPence,
      exception_count: grandExceptionCount,
    },
  };
}
