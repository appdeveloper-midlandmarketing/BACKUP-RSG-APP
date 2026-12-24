import crypto from 'crypto';
import { Request } from 'express';
import { Prisma, Role } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { notifyAttendanceChanged, notifyAttendanceCompleted } from '../../plugins';
import { verifyGeofence } from './attendance.geofence';
import {
  addDaysPlainDate,
  computeShiftWindowUtc,
  enrichBranchWithTimeZone,
  getDayBoundsUtc,
  getDayOfWeekPlainDate,
  getLocalPartsInTimeZone,
  resolveTimeZone,
} from '../../utils/timezone';
import {
  CheckInInput,
  CheckOutInput,
  StartBreakInput,
  EndBreakInput,
  ManualAttendanceInput,
  ListAttendanceQuery,
} from './attendance.validation';

/**
 * Rounds a date to the nearest N minutes (default 5 minutes).
 */
export const roundTimeToMinutes = (date: Date, minutes = 5): Date => {
  const ms = 1000 * 60 * minutes;
  return new Date(Math.round(date.getTime() / ms) * ms);
};

/**
 * Resolve branch-local YYYY-MM-DD date key for an attendance record (falls back to UTC when no branch timezone exists).
 */
export const getAttendanceDateKey = (
  record: {
    check_in_at?: Date | null;
    device_time?: Date | null;
    created_at?: Date | null;
    shift?: { branch?: { timezone?: string | null } | null } | null;
  },
  timeZone?: string | null
): string => {
  const ref = record.check_in_at ?? record.device_time ?? record.created_at ?? new Date();
  const tz = timeZone ?? record.shift?.branch?.timezone;
  if (tz) {
    return getLocalPartsInTimeZone(ref, tz).date;
  }
  return ref.toISOString().slice(0, 10);
};

/**
 * Recompute and persist the employee's total break seconds/minutes for a given calendar date (YYYY-MM-DD)
 * in the branch timezone (or UTC fallback if no timezone is supplied).
 */
export const syncDailyBreakForUserDate = async (
  db: Prisma.TransactionClient | typeof prisma,
  userId: string,
  breakDate: string,
  timeZone?: string | null
): Promise<{ break_seconds: number; break_minutes: number }> => {
  const { startUtc: dayStart, endUtc: dayEnd } = timeZone
    ? getDayBoundsUtc(breakDate, timeZone)
    : {
        startUtc: new Date(`${breakDate}T00:00:00.000Z`),
        endUtc: new Date(`${breakDate}T23:59:59.999Z`),
      };

  const dayRecords = await db.attendance.findMany({
    where: {
      user_id: userId,
      OR: [
        { check_in_at: { gte: dayStart, lte: dayEnd } },
        { check_in_at: null, device_time: { gte: dayStart, lte: dayEnd } },
      ],
    },
    select: { break_seconds: true },
  });

  const totalSeconds = dayRecords.reduce((sum, r) => sum + (r.break_seconds || 0), 0);
  const totalMinutes = Math.round(totalSeconds / 60);

  await db.dailyBreak.upsert({
    where: {
      user_id_break_date: {
        user_id: userId,
        break_date: breakDate,
      },
    },
    create: {
      user_id: userId,
      break_date: breakDate,
      break_seconds: totalSeconds,
      break_minutes: totalMinutes,
    },
    update: {
      break_seconds: totalSeconds,
      break_minutes: totalMinutes,
    },
  });

  return { break_seconds: totalSeconds, break_minutes: totalMinutes };
};

/**
 * Get the employee's stored daily break totals for a given calendar date (YYYY-MM-DD),
 * backfilling from attendance records if no DailyBreak row exists yet.
 */
export const getDailyBreakTotals = async (
  userId: string,
  breakDate: string,
  timeZone?: string | null
): Promise<{ break_seconds: number; break_minutes: number }> => {
  const existing = await prisma.dailyBreak.findUnique({
    where: {
      user_id_break_date: {
        user_id: userId,
        break_date: breakDate,
      },
    },
    select: { break_seconds: true, break_minutes: true },
  });

  if (existing) {
    return existing;
  }

  return syncDailyBreakForUserDate(prisma, userId, breakDate, timeZone);
};

/**
 * Convert time string "HH:mm" to total minutes from midnight.
 */
const timeToMinutes = (timeStr: string): number => {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Resolve local wall-clock date string (YYYY-MM-DD) and minutes from midnight
 * using the branch's IANA timezone (DST-safe). Only falls back to tzOffsetMinutes when no IANA timezone is available.
 */
export const getWallClockInfo = (
  date: Date,
  tzOffsetMinutes?: number,
  timeZone?: string | null
): { dateStr: string; minutesFromMidnight: number; dayOfWeek: number } => {
  if (timeZone) {
    const parts = getLocalPartsInTimeZone(date, timeZone);
    return {
      dateStr: parts.date,
      minutesFromMidnight: parts.minutesFromMidnight,
      dayOfWeek: parts.dayOfWeek,
    };
  }

  if (typeof tzOffsetMinutes === 'number' && !Number.isNaN(tzOffsetMinutes)) {
    const shifted = new Date(date.getTime() + tzOffsetMinutes * 60 * 1000);
    return {
      dateStr: shifted.toISOString().split('T')[0],
      minutesFromMidnight: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
      dayOfWeek: shifted.getUTCDay(),
    };
  }

  const effectiveTz = resolveTimeZone(timeZone, 'Europe/London');
  const parts = getLocalPartsInTimeZone(date, effectiveTz);
  return {
    dateStr: parts.date,
    minutesFromMidnight: parts.minutesFromMidnight,
    dayOfWeek: parts.dayOfWeek,
  };
};

export const MAX_SHIFT_CHECKOUTS_BEFORE_ABSENT = 3;

let checkinUnlockTableReady = false;
async function ensureCheckinUnlockTable(): Promise<void> {
  if (checkinUnlockTableReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS attendance_checkin_unlocks (
      id VARCHAR(36) PRIMARY KEY,
      user_id VARCHAR(36) NOT NULL,
      shift_id VARCHAR(36) NOT NULL,
      shift_date VARCHAR(10) NOT NULL,
      unlocked_by VARCHAR(36) NULL,
      unlocked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX idx_acu_user_shift_date (user_id, shift_id, shift_date, unlocked_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  checkinUnlockTableReady = true;
}

/**
 * Resolve the local shift occurrence date string (YYYY-MM-DD) for a timestamp.
 * For overnight shifts (end_time < start_time), timestamps in the early morning
 * before end_time belong to the previous day's shift occurrence.
 */
export const getShiftOccurrenceDateStr = (
  date: Date,
  shift:
    | {
        start_time: string;
        end_time: string;
        branch?: { timezone?: string | null } | null;
      }
    | null
    | undefined,
  tzOffsetMinutes?: number
): string => {
  const tz = shift?.branch?.timezone || undefined;
  const wallClock = getWallClockInfo(date, tz ? undefined : tzOffsetMinutes, tz);
  if (!shift) {
    return wallClock.dateStr;
  }

  const isOvernight = shift.end_time <= shift.start_time;
  if (isOvernight) {
    const endMinutes = timeToMinutes(shift.end_time);
    if (wallClock.minutesFromMidnight < endMinutes) {
      return addDaysPlainDate(wallClock.dateStr, -1);
    }
  }

  return wallClock.dateStr;
};

/**
 * Additively attaches `branchTimeZone` (and `timeZone`/`timeZoneLabel` on nested `shift.branch`)
 * to an attendance record without altering any existing fields.
 */
function enrichAttendanceWithBranchTimeZone<T extends { shift?: any }>(record: T): T & {
  branchTimeZone: string | null;
} {
  const rawTz = record.shift?.branch?.timezone;
  const branchTimeZone = rawTz ? resolveTimeZone(rawTz, 'Europe/London') : null;
  if (record.shift?.branch) {
    return {
      ...record,
      branchTimeZone,
      shift: {
        ...record.shift,
        branchTimeZone,
        branch: enrichBranchWithTimeZone(record.shift.branch),
      },
    };
  }
  return {
    ...record,
    branchTimeZone,
  };
}

/**
 * Calculate scheduled duration of a shift in minutes, supporting overnight shifts.
 */
export const getShiftScheduledMinutes = (startTime: string, endTime: string): number => {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (end >= start) {
    return end - start;
  }
  // Overnight shift (crosses midnight)
  return 1440 - start + end;
};

export class AttendanceService {
  /**
   * Count completed check-outs (and check if already marked absent via checkout)
   * for a given user, shift, and shift occurrence date.
   */
  private async getShiftOccurrenceCheckoutStats(
    db: Prisma.TransactionClient | typeof prisma,
    params: {
      userId: string;
      shiftId: string | null;
      shift:
        | {
            start_time: string;
            end_time: string;
            branch?: { timezone?: string | null } | null;
          }
        | null
        | undefined;
      shiftDateStr: string;
      tzOffsetMinutes?: number;
      excludeAttendanceId?: string;
    }
  ): Promise<{ completedCheckouts: number; hasAbsentCheckout: boolean }> {
    const { userId, shiftId, shift, shiftDateStr, tzOffsetMinutes, excludeAttendanceId } = params;
    if (!shiftId) {
      return { completedCheckouts: 0, hasAbsentCheckout: false };
    }

    const baseMidnight = new Date(`${shiftDateStr}T00:00:00.000Z`);
    const windowStart = new Date(baseMidnight);
    windowStart.setUTCDate(windowStart.getUTCDate() - 1);
    const windowEnd = new Date(baseMidnight);
    windowEnd.setUTCDate(windowEnd.getUTCDate() + 2);
    windowEnd.setUTCHours(23, 59, 59, 999);

    const candidates = await db.attendance.findMany({
      where: {
        user_id: userId,
        shift_id: shiftId,
        check_out_at: { not: null },
        ...(excludeAttendanceId ? { id: { not: excludeAttendanceId } } : {}),
        OR: [
          { check_in_at: { gte: windowStart, lte: windowEnd } },
          { device_time: { gte: windowStart, lte: windowEnd } },
        ],
      },
      select: {
        id: true,
        status: true,
        check_in_at: true,
        check_out_at: true,
        device_time: true,
        created_at: true,
      },
    });

    await ensureCheckinUnlockTable();
    const unlockRows = await db.$queryRawUnsafe<Array<{ unlocked_at: Date }>>(
      `SELECT unlocked_at FROM attendance_checkin_unlocks
       WHERE user_id = ? AND shift_id = ? AND shift_date = ?
       ORDER BY unlocked_at DESC LIMIT 1`,
      userId,
      shiftId,
      shiftDateStr
    );
    const latestUnlockedAt = unlockRows[0]?.unlocked_at
      ? new Date(unlockRows[0].unlocked_at)
      : null;

    const matching = candidates.filter((rec) => {
      const ref = rec.check_in_at ?? rec.device_time ?? rec.created_at;
      if (getShiftOccurrenceDateStr(ref, shift, tzOffsetMinutes) !== shiftDateStr) {
        return false;
      }
      if (latestUnlockedAt && rec.check_out_at && new Date(rec.check_out_at) <= latestUnlockedAt) {
        return false;
      }
      return true;
    });

    return {
      completedCheckouts: matching.length,
      hasAbsentCheckout: matching.some((rec) => rec.status === 'absent'),
    };
  }

  /**
   * Process employee check-in.
   * Enforces idempotency, geofence, early start restriction, single active shift,
   * UTC timestamps, and 5-minute clock rounding.
   */
  async checkIn(input: CheckInInput, userId: string, req?: Request) {
    // 1. Idempotency Check: return original result if request_id already exists
    const existing = await prisma.attendance.findUnique({
      where: { request_id: input.request_id },
      include: { shift: { include: { branch: true } } },
    });
    if (existing) {
      return enrichAttendanceWithBranchTimeZone(existing);
    }

    // 2. Load user and verify active status
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'User not found', 404);
    }
    if (user.status === 'suspended') {
      throw new AppError(
        'ACCOUNT_SUSPENDED',
        'Account is suspended. Please contact your administrator.',
        403
      );
    }

    // 3. Rule 5: Only one active shift per employee
    const activeShift = await prisma.attendance.findFirst({
      where: {
        user_id: userId,
        status: 'checked_in',
        check_out_at: null,
      },
    });
    if (activeShift) {
      throw new AppError(
        'ACTIVE_SHIFT_EXISTS',
        'You already have an active shift. Please check out before starting another.',
        409
      );
    }

    // 4. Load shift and verify branch
    const shift = await prisma.shift.findUnique({
      where: { id: input.shift_id },
      include: { branch: true },
    });
    if (!shift) {
      throw new AppError('SHIFT_NOT_FOUND', `Shift '${input.shift_id}' not found`, 404);
    }
    if (!shift.is_active) {
      throw new AppError('SHIFT_INACTIVE', 'This shift has been deactivated', 400);
    }

    // 5. Rule 2: Verify shift is assigned to employee for today in the BRANCH time zone (supporting overnight shifts & DST)
    const deviceDate = new Date(input.device_time);
    const branchTz = resolveTimeZone(shift.branch.timezone, 'Europe/London');
    const wallClock = getWallClockInfo(deviceDate, undefined, branchTz);
    const todayStr = wallClock.dateStr;
    const yesterdayStr = addDaysPlainDate(todayStr, -1);

    const isOvernight = shift.end_time <= shift.start_time;

    // Check assignment for today (or yesterday if overnight check-in in the early morning)
    const assignments = await prisma.shiftAssignment.findMany({
      where: {
        shift_id: shift.id,
        user_id: userId,
      },
    });

    const isDateAssigned = (targetDateStr: string) => {
      const targetDow = getDayOfWeekPlainDate(targetDateStr);
      return assignments.some((a) => {
        const startStr = a.start_date.toISOString().slice(0, 10);
        const endStr = a.end_date ? a.end_date.toISOString().slice(0, 10) : null;

        const dateInRange = targetDateStr >= startStr && (!endStr || targetDateStr <= endStr);
        if (!dateInRange) return false;

        // Check days_of_week if configured
        if (Array.isArray(a.days_of_week) && a.days_of_week.length > 0) {
          if (!(a.days_of_week as number[]).includes(targetDow)) {
            return false;
          }
        }

        // Check excluded dates
        const excluded = Array.isArray(a.excluded_dates) ? (a.excluded_dates as string[]) : [];
        return !excluded.includes(targetDateStr);
      });
    };

    const hasAssignmentToday = isDateAssigned(todayStr);
    const hasAssignmentYesterday = isOvernight && isDateAssigned(yesterdayStr);

    let assignedOvertimePerm: {
      id: string;
      permission_date: string;
      start_time: string;
      end_time: string;
    } | null = null;

    if (!hasAssignmentToday && !hasAssignmentYesterday) {
      try {
        const permRows = await prisma.$queryRawUnsafe<any[]>(
          `
          SELECT id, permission_date, start_time, end_time
          FROM permission_requests
          WHERE assigned_guard_id = ?
            AND status = 'assigned'
            AND branch_id = ?
            AND (shift_id = ? OR shift_id IS NULL)
            AND permission_date IN (?, ?)
          ORDER BY permission_date DESC
          LIMIT 5
          `,
          userId,
          shift.branch_id,
          shift.id,
          todayStr,
          yesterdayStr
        );
        assignedOvertimePerm =
          permRows.find((p) => {
            const pOvernight = String(p.end_time) < String(p.start_time);
            return p.permission_date === todayStr || (pOvernight && p.permission_date === yesterdayStr);
          }) ?? null;
      } catch (_err) {
        // Permissions table may not exist yet
      }
    }

    if (!hasAssignmentToday && !hasAssignmentYesterday && !assignedOvertimePerm) {
      throw new AppError(
        'SHIFT_NOT_ASSIGNED',
        `You are not assigned to shift '${shift.name}' for today`,
        403
      );
    }

    // 5b. Block check-in if employee has already reached 3 check-outs (marked absent) in this shift occurrence
    const shiftDateStr = getShiftOccurrenceDateStr(
      deviceDate,
      shift,
      input.tz_offset_minutes
    );
    const checkoutStats = await this.getShiftOccurrenceCheckoutStats(prisma, {
      userId,
      shiftId: shift.id,
      shift,
      shiftDateStr,
      tzOffsetMinutes: input.tz_offset_minutes,
    });
    if (
      checkoutStats.completedCheckouts >= MAX_SHIFT_CHECKOUTS_BEFORE_ABSENT ||
      checkoutStats.hasAbsentCheckout
    ) {
      throw new AppError(
        'MAX_CHECKOUTS_REACHED',
        `Checked out ${MAX_SHIFT_CHECKOUTS_BEFORE_ABSENT} times on this shift; marked absent and cannot check in again.`,
        403
      );
    }

    // 6. Rule 3: Geofence and GPS Accuracy Check
    if (shift.check_type === 'gps' || input.method === 'gps') {
      if (input.accuracy_m > env.MAX_GPS_ACCURACY_METERS) {
        throw new AppError(
          'POOR_GPS_ACCURACY',
          `Weak GPS signal (±${Math.round(input.accuracy_m)} m). Must be within ±${env.MAX_GPS_ACCURACY_METERS} m.`,
          400
        );
      }

      const { isWithin, distanceMeters } = verifyGeofence(
        input.lat,
        input.lng,
        Number(shift.branch.lat),
        Number(shift.branch.lng),
        shift.branch.radius_m
      );

      if (!isWithin) {
        throw new AppError(
          'OUTSIDE_GEOFENCE',
          `Outside site geofence (${distanceMeters} m away; limit ${shift.branch.radius_m} m).`,
          403
        );
      }
    }

    // 7. Rule 4: Restrict Early Start (evaluated in branch IANA timezone, DST-safe)
    if (user.restrict_early_start) {
      const effectiveStartTime = assignedOvertimePerm?.start_time ?? shift.start_time;
      const effectiveEndTime = assignedOvertimePerm?.end_time ?? shift.end_time;
      const effectiveOvernight = effectiveEndTime <= effectiveStartTime;
      const endMinutes = timeToMinutes(effectiveEndTime);
      const isContinuingYesterdayOvernight =
        effectiveOvernight &&
        (hasAssignmentYesterday || assignedOvertimePerm?.permission_date === yesterdayStr) &&
        wallClock.minutesFromMidnight < endMinutes;

      const occurrenceDate = isContinuingYesterdayOvernight ? yesterdayStr : todayStr;
      const shiftWindow = computeShiftWindowUtc(
        occurrenceDate,
        effectiveStartTime,
        effectiveEndTime,
        branchTz
      );
      const earliestAllowedUtcMs =
        shiftWindow.startUtc.getTime() - env.EARLY_START_ALLOWED_MINUTES * 60 * 1000;

      if (deviceDate.getTime() < earliestAllowedUtcMs) {
        const earlyMsg =
          env.EARLY_START_ALLOWED_MINUTES > 0
            ? `Early check-in restricted. You may check in up to ${env.EARLY_START_ALLOWED_MINUTES} minutes before ${effectiveStartTime}.`
            : `Early check-in restricted. You cannot check in before ${effectiveStartTime}.`;
        throw new AppError('EARLY_START_RESTRICTED', earlyMsg, 403);
      }
    }

    // 8. Rules 6 & 7: 5-minute Clock Rounding & UTC Storage
    const roundedCheckIn = roundTimeToMinutes(
      deviceDate,
      env.ATTENDANCE_ROUNDING_MINUTES
    );
    const serverTime = new Date();

    const attendance = await prisma.attendance.create({
      data: {
        user_id: userId,
        shift_id: shift.id,
        check_in_at: roundedCheckIn,
        in_lat: new Prisma.Decimal(input.lat),
        in_lng: new Prisma.Decimal(input.lng),
        accuracy_m: input.accuracy_m,
        method: input.method,
        status: 'checked_in',
        request_id: input.request_id,
        device_time: deviceDate,
        server_time: serverTime,
        system_generated: false,
        sync_status: 'synced',
        check_in_photo_url: input.check_in_photo_url ?? null,
        liveness_verified: Boolean(input.liveness_verified),
      },
      include: {
        shift: { include: { branch: true } },
        user: { select: { id: true, name: true, email: true } },
      },
    });

    await recordAuditLog({
      userId,
      action: 'ATTENDANCE_CHECKIN',
      entity: 'attendance',
      entityId: attendance.id,
      details: {
        shift_id: shift.id,
        shift_name: shift.name,
        method: input.method,
        liveness_verified: Boolean(input.liveness_verified),
        check_in_photo_url: input.check_in_photo_url ?? null,
        check_in_at: roundedCheckIn.toISOString(),
      },
      req,
    });

    await notifyAttendanceChanged({
      attendanceId: attendance.id,
      userId,
      branchId: shift.branch_id,
      shiftId: shift.id,
      checkInAt: attendance.check_in_at,
      action: 'check_in',
    });

    const dailyTotals = await getDailyBreakTotals(
      userId,
      getAttendanceDateKey(attendance, branchTz),
      branchTz
    );

    return {
      ...enrichAttendanceWithBranchTimeZone(attendance),
      daily_break_seconds: dailyTotals.break_seconds,
      daily_break_minutes: dailyTotals.break_minutes,
    };
  }

  /**
   * Process employee check-out.
   * Applies 5-minute clock rounding, lunch deduction, and overtime rules.
   */
  async checkOut(input: CheckOutInput, userId: string, req?: Request) {
    // 1. Idempotency Check
    const existing = await prisma.attendance.findFirst({
      where: {
        OR: [
          { checkout_request_id: input.request_id },
          { request_id: input.request_id },
        ],
      },
      include: {
        shift: { include: { branch: true } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (existing && existing.check_out_at) {
      return enrichAttendanceWithBranchTimeZone(existing);
    }

    // 2. Find active attendance record
    let activeRecord = await prisma.attendance.findFirst({
      where: {
        user_id: userId,
        shift_id: input.shift_id,
        check_out_at: null,
        status: 'checked_in',
      },
      include: {
        shift: { include: { branch: true } },
        user: true,
      },
    });

    if (!activeRecord) {
      // Fallback: check any active record for this user
      activeRecord = await prisma.attendance.findFirst({
        where: {
          user_id: userId,
          check_out_at: null,
          status: 'checked_in',
        },
        include: {
          shift: { include: { branch: true } },
          user: true,
        },
      });
    }

    if (!activeRecord || !activeRecord.check_in_at) {
      throw new AppError(
        'NO_ACTIVE_SHIFT',
        'No active checked-in shift found for this employee to check out of',
        404
      );
    }

    const shift = activeRecord.shift;
    const deviceDate = new Date(input.device_time);

    // 3. Rule 7: Round clock time to 5 minutes (check-out allowed regardless of geofence/GPS accuracy)
    const roundedCheckOut = roundTimeToMinutes(
      deviceDate,
      env.ATTENDANCE_ROUNDING_MINUTES
    );

    const branchTz = shift?.branch?.timezone
      ? resolveTimeZone(shift.branch.timezone, 'Europe/London')
      : undefined;
    const breakDate = getAttendanceDateKey(activeRecord, branchTz);
    const shiftDateStr = getShiftOccurrenceDateStr(
      activeRecord.check_in_at,
      shift,
      input.tz_offset_minutes
    );

    // 5. Finalize any active break and calculate payroll metrics
    const { updated, dailyTotals, checkoutCount } = await prisma.$transaction(async (tx) => {
      let totalBreakSeconds = activeRecord!.break_seconds || 0;
      if (activeRecord!.is_on_break) {
        const openBreak = await tx.attendanceBreak.findFirst({
          where: { attendance_id: activeRecord!.id, ended_at: null },
          orderBy: { started_at: 'desc' },
        });
        const breakStart =
          openBreak?.started_at ?? activeRecord!.break_started_at ?? deviceDate;
        const elapsedSeconds = Math.max(
          0,
          Math.floor((deviceDate.getTime() - breakStart.getTime()) / 1000)
        );
        totalBreakSeconds += elapsedSeconds;
        if (openBreak) {
          await tx.attendanceBreak.update({
            where: { id: openBreak.id },
            data: {
              ended_at: deviceDate,
              duration_seconds: elapsedSeconds,
            },
          });
        }
      }

      const breakMinutes = Math.round(totalBreakSeconds / 60);
      const grossMinutes = Math.max(
        0,
        Math.round(
          (roundedCheckOut.getTime() - activeRecord!.check_in_at!.getTime()) / (1000 * 60)
        )
      );

      let appliedLunchDeduction = 0;
      if (shift && shift.lunch_deduction_minutes > 0) {
        // Only deduct lunch if the guard worked longer than the deduction duration
        if (grossMinutes > shift.lunch_deduction_minutes) {
          appliedLunchDeduction = shift.lunch_deduction_minutes;
        }
      }

      const netMinutes = Math.max(0, grossMinutes - appliedLunchDeduction - breakMinutes);
      const hoursWorked = Number((netMinutes / 60).toFixed(2));

      let overtimeHours = 0;
      if (shift && shift.overtime_enabled) {
        const scheduledMinutes = branchTz
          ? computeShiftWindowUtc(shiftDateStr, shift.start_time, shift.end_time, branchTz).grossMinutes
          : getShiftScheduledMinutes(shift.start_time, shift.end_time);

        if (netMinutes > scheduledMinutes) {
          const extraMinutes = netMinutes - scheduledMinutes;
          const maxOvertimeMinutes = shift.overtime_limit_hours * 60;
          const creditedOvertimeMinutes = Math.min(extraMinutes, maxOvertimeMinutes);
          overtimeHours = Number((creditedOvertimeMinutes / 60).toFixed(2));
        }
      }

      const statsBeforeCheckout = await this.getShiftOccurrenceCheckoutStats(tx, {
        userId,
        shiftId: activeRecord!.shift_id,
        shift,
        shiftDateStr,
        tzOffsetMinutes: input.tz_offset_minutes,
        excludeAttendanceId: activeRecord!.id,
      });
      const checkoutCount = statsBeforeCheckout.completedCheckouts + 1;
      const isMarkedAbsent = checkoutCount >= MAX_SHIFT_CHECKOUTS_BEFORE_ABSENT;
      const nextStatus = isMarkedAbsent ? 'absent' : 'present';

      const updatedRecord = await tx.attendance.update({
        where: { id: activeRecord!.id },
        data: {
          checkout_request_id: input.request_id,
          check_out_at: roundedCheckOut,
          out_lat: new Prisma.Decimal(input.lat),
          out_lng: new Prisma.Decimal(input.lng),
          status: nextStatus,
          hours_worked: new Prisma.Decimal(hoursWorked),
          overtime_hours: new Prisma.Decimal(overtimeHours),
          lunch_deduction: appliedLunchDeduction,
          break_seconds: totalBreakSeconds,
          break_minutes: breakMinutes,
          is_on_break: false,
          break_started_at: null,
          ...(isMarkedAbsent && !activeRecord!.notes
            ? { notes: `Marked absent after ${checkoutCount} check-outs in shift` }
            : {}),
        },
        include: {
          shift: { include: { branch: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      });

      const dailyTotals = await syncDailyBreakForUserDate(tx, userId, breakDate, branchTz);
      return { updated: updatedRecord, dailyTotals, checkoutCount };
    });

    await recordAuditLog({
      userId,
      action: 'ATTENDANCE_CHECKOUT',
      entity: 'attendance',
      entityId: updated.id,
      details: {
        shift_id: shift?.id,
        status: updated.status,
        checkout_count: checkoutCount,
        hours_worked: Number(updated.hours_worked ?? 0),
        overtime_hours: Number(updated.overtime_hours ?? 0),
        lunch_deduction: updated.lunch_deduction,
        break_seconds: updated.break_seconds,
        break_minutes: updated.break_minutes,
        check_out_at: roundedCheckOut.toISOString(),
      },
      req,
    });

    await notifyAttendanceCompleted({
      attendanceId: updated.id,
      userId,
      branchId: shift?.branch_id ?? null,
      shiftId: shift?.id ?? null,
      checkInAt: updated.check_in_at,
      checkOutAt: updated.check_out_at,
      action: 'check_out',
      systemGenerated: false,
    });

    return {
      ...enrichAttendanceWithBranchTimeZone(updated),
      daily_break_seconds: dailyTotals.break_seconds,
      daily_break_minutes: dailyTotals.break_minutes,
    };
  }

  /**
   * Start a break for the employee's currently active shift.
   * Idempotent via request_id.
   */
  async startBreak(input: StartBreakInput, userId: string, req?: Request) {
    const existingBreak = await prisma.attendanceBreak.findUnique({
      where: { start_request_id: input.request_id },
      include: {
        attendance: {
          include: {
            shift: { include: { branch: true } },
            user: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });
    if (existingBreak) {
      const existingTz = existingBreak.attendance.shift?.branch?.timezone;
      const dailyTotals = await getDailyBreakTotals(
        userId,
        getAttendanceDateKey(existingBreak.attendance, existingTz),
        existingTz
      );
      return {
        ...enrichAttendanceWithBranchTimeZone(existingBreak.attendance),
        daily_break_seconds: dailyTotals.break_seconds,
        daily_break_minutes: dailyTotals.break_minutes,
      };
    }

    let activeRecord = input.shift_id
      ? await prisma.attendance.findFirst({
          where: {
            user_id: userId,
            shift_id: input.shift_id,
            check_out_at: null,
            status: 'checked_in',
          },
        })
      : null;

    if (!activeRecord) {
      activeRecord = await prisma.attendance.findFirst({
        where: {
          user_id: userId,
          check_out_at: null,
          status: 'checked_in',
        },
      });
    }

    if (!activeRecord) {
      throw new AppError(
        'NO_ACTIVE_SHIFT',
        'No active checked-in shift found to start a break',
        404
      );
    }

    if (activeRecord.is_on_break) {
      throw new AppError(
        'BREAK_ALREADY_ACTIVE',
        'Break is already in progress for this shift',
        409
      );
    }

    const deviceDate = new Date(input.device_time);
    const serverTime = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      await tx.attendanceBreak.create({
        data: {
          attendance_id: activeRecord!.id,
          user_id: userId,
          started_at: deviceDate,
          start_request_id: input.request_id,
          device_time: deviceDate,
          server_time: serverTime,
        },
      });

      return tx.attendance.update({
        where: { id: activeRecord!.id },
        data: {
          is_on_break: true,
          break_started_at: deviceDate,
        },
        include: {
          shift: { include: { branch: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      });
    });

    await recordAuditLog({
      userId,
      action: 'ATTENDANCE_BREAK_START',
      entity: 'attendance',
      entityId: updated.id,
      details: {
        shift_id: updated.shift_id,
        break_started_at: deviceDate.toISOString(),
      },
      req,
    });

    await notifyAttendanceChanged({
      attendanceId: updated.id,
      userId,
      branchId: updated.shift?.branch_id ?? null,
      shiftId: updated.shift_id,
      checkInAt: updated.check_in_at,
      action: 'break_start',
    });

    const updatedTz = updated.shift?.branch?.timezone;
    const dailyTotals = await getDailyBreakTotals(
      userId,
      getAttendanceDateKey(updated, updatedTz),
      updatedTz
    );

    return {
      ...enrichAttendanceWithBranchTimeZone(updated),
      daily_break_seconds: dailyTotals.break_seconds,
      daily_break_minutes: dailyTotals.break_minutes,
    };
  }

  /**
   * End an active break and accumulate break duration in seconds and minutes.
   * Idempotent via request_id.
   */
  async endBreak(input: EndBreakInput, userId: string, req?: Request) {
    const existingBreak = await prisma.attendanceBreak.findUnique({
      where: { end_request_id: input.request_id },
      include: {
        attendance: {
          include: {
            shift: { include: { branch: true } },
            user: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });
    if (existingBreak) {
      const existingTz = existingBreak.attendance.shift?.branch?.timezone;
      const dailyTotals = await getDailyBreakTotals(
        userId,
        getAttendanceDateKey(existingBreak.attendance, existingTz),
        existingTz
      );
      return {
        ...enrichAttendanceWithBranchTimeZone(existingBreak.attendance),
        daily_break_seconds: dailyTotals.break_seconds,
        daily_break_minutes: dailyTotals.break_minutes,
      };
    }

    let activeRecord = input.shift_id
      ? await prisma.attendance.findFirst({
          where: {
            user_id: userId,
            shift_id: input.shift_id,
            check_out_at: null,
            status: 'checked_in',
          },
        })
      : null;

    if (!activeRecord) {
      activeRecord = await prisma.attendance.findFirst({
        where: {
          user_id: userId,
          check_out_at: null,
          status: 'checked_in',
        },
      });
    }

    if (!activeRecord) {
      throw new AppError(
        'NO_ACTIVE_SHIFT',
        'No active checked-in shift found to end a break',
        404
      );
    }

    if (!activeRecord.is_on_break) {
      throw new AppError(
        'NO_ACTIVE_BREAK',
        'No active break in progress to stop',
        400
      );
    }

    const deviceDate = new Date(input.device_time);

    const activeRecordWithBranch = await prisma.attendance.findUnique({
      where: { id: activeRecord.id },
      include: { shift: { include: { branch: true } } },
    });
    const breakTz = activeRecordWithBranch?.shift?.branch?.timezone;
    const breakDate = getAttendanceDateKey(activeRecordWithBranch ?? activeRecord, breakTz);

    const { updated, dailyTotals } = await prisma.$transaction(async (tx) => {
      const openBreak = await tx.attendanceBreak.findFirst({
        where: { attendance_id: activeRecord!.id, ended_at: null },
        orderBy: { started_at: 'desc' },
      });

      const breakStart =
        openBreak?.started_at ?? activeRecord!.break_started_at ?? deviceDate;
      const elapsedSeconds = Math.max(
        0,
        Math.floor((deviceDate.getTime() - breakStart.getTime()) / 1000)
      );
      const totalBreakSeconds = (activeRecord!.break_seconds || 0) + elapsedSeconds;
      const totalBreakMinutes = Math.round(totalBreakSeconds / 60);

      if (openBreak) {
        await tx.attendanceBreak.update({
          where: { id: openBreak.id },
          data: {
            ended_at: deviceDate,
            duration_seconds: elapsedSeconds,
            end_request_id: input.request_id,
          },
        });
      }

      const updatedRecord = await tx.attendance.update({
        where: { id: activeRecord!.id },
        data: {
          is_on_break: false,
          break_started_at: null,
          break_seconds: totalBreakSeconds,
          break_minutes: totalBreakMinutes,
        },
        include: {
          shift: { include: { branch: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      });

      const dailyTotals = await syncDailyBreakForUserDate(tx, userId, breakDate, breakTz);
      return { updated: updatedRecord, dailyTotals };
    });

    await recordAuditLog({
      userId,
      action: 'ATTENDANCE_BREAK_END',
      entity: 'attendance',
      entityId: updated.id,
      details: {
        shift_id: updated.shift_id,
        break_seconds: updated.break_seconds,
        break_minutes: updated.break_minutes,
        break_ended_at: deviceDate.toISOString(),
      },
      req,
    });

    await notifyAttendanceChanged({
      attendanceId: updated.id,
      userId,
      branchId: updated.shift?.branch_id ?? null,
      shiftId: updated.shift_id,
      checkInAt: updated.check_in_at,
      action: 'break_end',
    });

    return {
      ...enrichAttendanceWithBranchTimeZone(updated),
      daily_break_seconds: dailyTotals.break_seconds,
      daily_break_minutes: dailyTotals.break_minutes,
    };
  }

  /**
   * Manager manual attendance creation.
   */
  async createManualEntry(input: ManualAttendanceInput, managerId: string, req?: Request) {
    const existing = await prisma.attendance.findUnique({
      where: { request_id: input.request_id },
      include: {
        user: { select: { id: true, name: true, email: true } },
        shift: { include: { branch: true } },
      },
    });
    if (existing) {
      return enrichAttendanceWithBranchTimeZone(existing);
    }

    const user = await prisma.user.findUnique({ where: { id: input.user_id } });
    if (!user) throw new AppError('USER_NOT_FOUND', 'Employee not found', 404);

    const shift = await prisma.shift.findUnique({
      where: { id: input.shift_id },
      include: { branch: true },
    });
    if (!shift) throw new AppError('SHIFT_NOT_FOUND', 'Shift not found', 404);

    const checkInDate = new Date(input.check_in_at);
    const checkOutDate = input.check_out_at ? new Date(input.check_out_at) : null;
    const branchTz = resolveTimeZone(shift.branch?.timezone, 'Europe/London');

    let hoursWorked = 0;
    let overtimeHours = 0;
    let appliedLunchDeduction = 0;

    if (checkOutDate) {
      const grossMinutes = Math.max(
        0,
        Math.round((checkOutDate.getTime() - checkInDate.getTime()) / (1000 * 60))
      );

      if (shift.lunch_deduction_minutes > 0 && grossMinutes > shift.lunch_deduction_minutes) {
        appliedLunchDeduction = shift.lunch_deduction_minutes;
      }

      const netMinutes = Math.max(0, grossMinutes - appliedLunchDeduction);
      hoursWorked = Number((netMinutes / 60).toFixed(2));

      if (shift.overtime_enabled) {
        const shiftDateStr = getShiftOccurrenceDateStr(checkInDate, shift);
        const scheduled = computeShiftWindowUtc(
          shiftDateStr,
          shift.start_time,
          shift.end_time,
          branchTz
        ).grossMinutes;
        if (netMinutes > scheduled) {
          const extra = netMinutes - scheduled;
          const capped = Math.min(extra, shift.overtime_limit_hours * 60);
          overtimeHours = Number((capped / 60).toFixed(2));
        }
      }
    }

    const entry = await prisma.attendance.create({
      data: {
        user_id: input.user_id,
        shift_id: input.shift_id,
        check_in_at: checkInDate,
        check_out_at: checkOutDate,
        method: 'manual',
        status: input.status,
        request_id: input.request_id,
        device_time: checkInDate,
        server_time: new Date(),
        hours_worked: checkOutDate ? new Prisma.Decimal(hoursWorked) : null,
        overtime_hours: checkOutDate ? new Prisma.Decimal(overtimeHours) : null,
        lunch_deduction: appliedLunchDeduction,
        notes: input.notes || 'Manual entry by manager',
        system_generated: false,
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        shift: {
          include: {
            branch: { select: { id: true, name: true, timezone: true } },
          },
        },
      },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'ATTENDANCE_MANUAL_ENTRY',
      entity: 'attendance',
      entityId: entry.id,
      details: {
        employee_id: input.user_id,
        shift_id: input.shift_id,
        check_in_at: input.check_in_at,
        check_out_at: input.check_out_at,
        status: input.status,
      },
      req,
    });

    if (entry.check_out_at) {
      await notifyAttendanceCompleted({
        attendanceId: entry.id,
        userId: entry.user_id,
        branchId: null,
        shiftId: entry.shift_id,
        checkInAt: entry.check_in_at,
        checkOutAt: entry.check_out_at,
        action: 'manual',
        systemGenerated: false,
      });
    } else {
      await notifyAttendanceChanged({
        attendanceId: entry.id,
        userId: entry.user_id,
        branchId: null,
        shiftId: entry.shift_id,
        checkInAt: entry.check_in_at,
        action: 'manual',
      });
    }

    return enrichAttendanceWithBranchTimeZone(entry);
  }

  /**
   * Manager forces check-out of an active employee.
   */
  async forceCheckout(attendanceId: string, managerId: string, req?: Request) {
    const record = await prisma.attendance.findUnique({
      where: { id: attendanceId },
      include: { shift: { include: { branch: true } }, user: true },
    });

    if (!record) {
      throw new AppError('ATTENDANCE_NOT_FOUND', 'Attendance record not found', 404);
    }
    if (record.check_out_at || record.status !== 'checked_in') {
      throw new AppError('NOT_ACTIVE', 'This attendance record is already checked out', 400);
    }

    const now = new Date();
    const checkOutTime = roundTimeToMinutes(now, env.ATTENDANCE_ROUNDING_MINUTES);
    const grossMinutes = Math.max(
      0,
      Math.round((checkOutTime.getTime() - record.check_in_at!.getTime()) / (1000 * 60))
    );

    let appliedLunch = 0;
    if (record.shift && record.shift.lunch_deduction_minutes > 0 && grossMinutes > record.shift.lunch_deduction_minutes) {
      appliedLunch = record.shift.lunch_deduction_minutes;
    }

    const forceTz = record.shift?.branch?.timezone;
    const breakDate = getAttendanceDateKey(record, forceTz);

    const { updated, dailyTotals } = await prisma.$transaction(async (tx) => {
      let totalBreakSeconds = record.break_seconds || 0;
      if (record.is_on_break) {
        const openBreak = await tx.attendanceBreak.findFirst({
          where: { attendance_id: record.id, ended_at: null },
          orderBy: { started_at: 'desc' },
        });
        const breakStart = openBreak?.started_at ?? record.break_started_at ?? now;
        const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - breakStart.getTime()) / 1000));
        totalBreakSeconds += elapsedSeconds;
        if (openBreak) {
          await tx.attendanceBreak.update({
            where: { id: openBreak.id },
            data: { ended_at: now, duration_seconds: elapsedSeconds },
          });
        }
      }
      const breakMinutes = Math.round(totalBreakSeconds / 60);
      const netMinutes = Math.max(0, grossMinutes - appliedLunch - breakMinutes);
      const hoursWorked = Number((netMinutes / 60).toFixed(2));

      const updatedRecord = await tx.attendance.update({
        where: { id: attendanceId },
        data: {
          check_out_at: checkOutTime,
          status: 'present',
          hours_worked: new Prisma.Decimal(hoursWorked),
          lunch_deduction: appliedLunch,
          break_seconds: totalBreakSeconds,
          break_minutes: breakMinutes,
          is_on_break: false,
          break_started_at: null,
          notes: 'Force checked-out by operations manager',
        },
        include: { user: true, shift: { include: { branch: true } } },
      });

      const dailyTotals = await syncDailyBreakForUserDate(tx, record.user_id, breakDate, forceTz);
      return { updated: updatedRecord, dailyTotals };
    });

    await recordAuditLog({
      userId: managerId,
      action: 'ATTENDANCE_FORCE_CHECKOUT',
      entity: 'attendance',
      entityId: attendanceId,
      details: {
        employee_id: record.user_id,
        forced_check_out_at: checkOutTime.toISOString(),
      },
      req,
    });

    await notifyAttendanceCompleted({
      attendanceId: updated.id,
      userId: record.user_id,
      branchId: record.shift?.branch_id ?? null,
      shiftId: record.shift_id,
      checkInAt: updated.check_in_at,
      checkOutAt: updated.check_out_at,
      action: 'force_checkout',
      systemGenerated: false,
    });

    return {
      ...enrichAttendanceWithBranchTimeZone(updated),
      daily_break_seconds: dailyTotals.break_seconds,
      daily_break_minutes: dailyTotals.break_minutes,
    };
  }

  /**
   * Manager deletes an attendance record (audit logged).
   */
  async deleteRecord(attendanceId: string, managerId: string, req?: Request) {
    const record = await prisma.attendance.findUnique({
      where: { id: attendanceId },
      include: { user: true, shift: { include: { branch: true } } },
    });

    if (!record) {
      throw new AppError('ATTENDANCE_NOT_FOUND', 'Attendance record not found', 404);
    }

    const delTz = record.shift?.branch?.timezone;
    const breakDate = getAttendanceDateKey(record, delTz);

    await prisma.attendance.delete({
      where: { id: attendanceId },
    });

    await syncDailyBreakForUserDate(prisma, record.user_id, breakDate, delTz);

    await recordAuditLog({
      userId: managerId,
      action: 'ATTENDANCE_RECORD_DELETED',
      entity: 'attendance',
      entityId: attendanceId,
      details: {
        deleted_record_id: attendanceId,
        user_id: record.user_id,
        employee_name: record.user.name,
        shift_name: record.shift?.name,
        check_in_at: record.check_in_at?.toISOString(),
        check_out_at: record.check_out_at?.toISOString(),
        status: record.status,
      },
      req,
    });

    return { success: true, message: 'Attendance record deleted successfully' };
  }

  /**
   * Get active checked-in employees.
   */
  async getActiveCheckedInEmployees(branchId?: string) {
    const where: Prisma.AttendanceWhereInput = {
      status: 'checked_in',
      check_out_at: null,
      user: { role: { not: Role.admin } },
    };

    if (branchId) {
      where.shift = { branch_id: branchId };
    }

    const activeList = await prisma.attendance.findMany({
      where,
      orderBy: { check_in_at: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            photo_url: true,
            id_number: true,
          },
        },
        shift: {
          include: {
            branch: {
              select: { id: true, name: true, address: true, timezone: true },
            },
          },
        },
      },
    });

    if (activeList.length === 0) {
      return activeList;
    }

    const userIds = Array.from(new Set(activeList.map((a) => a.user_id)));
    const dateKeys = Array.from(
      new Set(activeList.map((a) => getAttendanceDateKey(a, a.shift?.branch?.timezone)))
    );
    const minDate = dateKeys.reduce((min, d) => (d < min ? d : min), dateKeys[0]);
    const maxDate = dateKeys.reduce((max, d) => (d > max ? d : max), dateKeys[0]);
    const paddedMin = addDaysPlainDate(minDate, -1);
    const paddedMax = addDaysPlainDate(maxDate, 1);

    const sameDayRecords = await prisma.attendance.findMany({
      where: {
        user_id: { in: userIds },
        OR: [
          {
            check_in_at: {
              gte: new Date(`${paddedMin}T00:00:00.000Z`),
              lte: new Date(`${paddedMax}T23:59:59.999Z`),
            },
          },
          {
            check_in_at: null,
            device_time: {
              gte: new Date(`${paddedMin}T00:00:00.000Z`),
              lte: new Date(`${paddedMax}T23:59:59.999Z`),
            },
          },
        ],
      },
      select: {
        id: true,
        user_id: true,
        check_in_at: true,
        check_out_at: true,
        device_time: true,
        created_at: true,
        hours_worked: true,
        shift: { select: { branch: { select: { timezone: true } } } },
      },
    });

    const dayRecordsMap = new Map<string, typeof sameDayRecords>();
    for (const rec of sameDayRecords) {
      const key = `${rec.user_id}:${getAttendanceDateKey(rec, rec.shift?.branch?.timezone)}`;
      const list = dayRecordsMap.get(key);
      if (list) {
        list.push(rec);
      } else {
        dayRecordsMap.set(key, [rec]);
      }
    }

    return activeList.map((active) => {
      const key = `${active.user_id}:${getAttendanceDateKey(active, active.shift?.branch?.timezone)}`;
      const dayRecs = dayRecordsMap.get(key) ?? [];
      const priorWorkedSeconds = dayRecs.reduce((sum, r) => {
        if (r.id === active.id) return sum;
        return sum + Math.round(Number(r.hours_worked ?? 0) * 3600);
      }, 0);
      const checkInTimes = dayRecs
        .map((r) => r.check_in_at)
        .filter((d): d is Date => d != null);
      const firstCheckInAt =
        checkInTimes.length > 0
          ? new Date(Math.min(...checkInTimes.map((d) => d.getTime())))
          : active.check_in_at;

      return {
        ...enrichAttendanceWithBranchTimeZone(active),
        prior_worked_seconds: priorWorkedSeconds,
        first_check_in_at: firstCheckInAt,
      };
    });
  }

  /**
   * Get the currently active checked-in attendance record for an employee.
   */
  async getCurrentAttendance(userId: string) {
    const active = await prisma.attendance.findFirst({
      where: {
        user_id: userId,
        status: 'checked_in',
        check_out_at: null,
      },
      include: {
        shift: {
          include: {
            branch: {
              select: {
                id: true,
                name: true,
                address: true,
                lat: true,
                lng: true,
                radius_m: true,
                timezone: true,
              },
            },
          },
        },
      },
      orderBy: { check_in_at: 'desc' },
    });

    if (!active) {
      return null;
    }

    const activeBranchTz = active.shift?.branch?.timezone
      ? resolveTimeZone(active.shift.branch.timezone, 'Europe/London')
      : null;

    const dailyTotals = await getDailyBreakTotals(
      userId,
      getAttendanceDateKey(active, activeBranchTz),
      activeBranchTz
    );

    const enrichedBranch = active.shift?.branch
      ? enrichBranchWithTimeZone({
          id: active.shift.branch.id,
          name: active.shift.branch.name,
          address: active.shift.branch.address,
          lat: Number(active.shift.branch.lat),
          lng: Number(active.shift.branch.lng),
          radius_m: Number(active.shift.branch.radius_m),
          timezone: active.shift.branch.timezone,
        })
      : undefined;

    return {
      id: active.id,
      shift_id: active.shift_id,
      user_id: active.user_id,
      branchTimeZone: activeBranchTz,
      check_in_at: active.check_in_at?.toISOString() || null,
      check_out_at: active.check_out_at?.toISOString() || null,
      status: active.status,
      method: active.method,
      in_lat: active.in_lat ? Number(active.in_lat) : null,
      in_lng: active.in_lng ? Number(active.in_lng) : null,
      accuracy_m: active.accuracy_m,
      device_time: active.device_time?.toISOString() || null,
      server_time: active.server_time?.toISOString() || null,
      created_at: active.created_at?.toISOString() || null,
      check_in_photo_url: active.check_in_photo_url ?? null,
      liveness_verified: active.liveness_verified ?? false,
      break_seconds: active.break_seconds ?? 0,
      break_minutes: active.break_minutes ?? 0,
      daily_break_seconds: dailyTotals.break_seconds,
      daily_break_minutes: dailyTotals.break_minutes,
      allowed_break_minutes:
        active.shift && active.shift.lunch_deduction_minutes > 0
          ? active.shift.lunch_deduction_minutes
          : null,
      is_on_break: Boolean(active.is_on_break),
      break_started_at: active.break_started_at?.toISOString() || null,
      shift: active.shift
        ? {
            id: active.shift.id,
            name: active.shift.name,
            start_time: active.shift.start_time,
            end_time: active.shift.end_time,
            check_type: active.shift.check_type,
            overtime_enabled: active.shift.overtime_enabled,
            overtime_limit_hours: active.shift.overtime_limit_hours,
            lunch_deduction_minutes: active.shift.lunch_deduction_minutes,
            branchTimeZone: activeBranchTz,
            branch: enrichedBranch,
          }
        : null,
    };
  }

  /**
   * List attendance with filters and pagination.
   */
  async listAttendance(query: ListAttendanceQuery) {
    const { page, limit, branch_id, user_id, start_date, end_date, status, group_by_day } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.AttendanceWhereInput = {
      user: { role: { not: Role.admin } },
    };

    if (user_id) where.user_id = user_id;
    if (status) where.status = status;

    let filterBranchTz: string | null = null;
    if (branch_id) {
      where.shift = { branch_id };
      if (start_date || end_date) {
        const branchRow = await prisma.branch.findUnique({
          where: { id: branch_id },
          select: { timezone: true },
        });
        if (branchRow?.timezone) {
          filterBranchTz = resolveTimeZone(branchRow.timezone, 'Europe/London');
        }
      }
    }

    if (start_date || end_date) {
      where.created_at = {};
      if (start_date) {
        where.created_at.gte = filterBranchTz
          ? getDayBoundsUtc(start_date, filterBranchTz).startUtc
          : new Date(`${addDaysPlainDate(start_date, -1)}T00:00:00.000Z`);
      }
      if (end_date) {
        where.created_at.lte = filterBranchTz
          ? getDayBoundsUtc(end_date, filterBranchTz).endUtc
          : new Date(`${addDaysPlainDate(end_date, 1)}T23:59:59.999Z`);
      }
    }

    const includeConfig = {
      user: {
        select: { id: true, name: true, email: true, phone: true },
      },
      shift: {
        select: {
          id: true,
          name: true,
          start_time: true,
          end_time: true,
          lunch_deduction_minutes: true,
          branch: { select: { id: true, name: true, timezone: true } },
        },
      },
    } as const;

    if (group_by_day) {
      const rawAllItems = await prisma.attendance.findMany({
        where,
        orderBy: { created_at: 'desc' },
        include: includeConfig,
      });

      const allItems =
        !filterBranchTz && (start_date || end_date)
          ? rawAllItems.filter((item) => {
              const dk = getAttendanceDateKey(item, item.shift?.branch?.timezone);
              if (start_date && dk < start_date) return false;
              if (end_date && dk > end_date) return false;
              return true;
            })
          : rawAllItems;

      const groupedMap = new Map<string, typeof allItems>();
      for (const item of allItems) {
        const dateKey = getAttendanceDateKey(item, item.shift?.branch?.timezone);
        const key = `${item.user_id}:${dateKey}`;
        const existing = groupedMap.get(key);
        if (existing) {
          existing.push(item);
        } else {
          groupedMap.set(key, [item]);
        }
      }

      const groupedItems = Array.from(groupedMap.entries()).map(([, records]) => {
        const latest = records[0];
        const activeRecord = records.find((r) => r.status === 'checked_in') || null;
        const checkInTimes = records
          .map((r) => r.check_in_at)
          .filter((d): d is Date => d != null);
        const checkOutTimes = records
          .map((r) => r.check_out_at)
          .filter((d): d is Date => d != null);

        const earliestCheckIn =
          checkInTimes.length > 0
            ? new Date(Math.min(...checkInTimes.map((d) => d.getTime())))
            : null;
        const latestCheckOut = activeRecord
          ? null
          : checkOutTimes.length > 0
            ? new Date(Math.max(...checkOutTimes.map((d) => d.getTime())))
            : null;

        const totalHoursWorked = Number(
          records.reduce((sum, r) => sum + Number(r.hours_worked ?? 0), 0).toFixed(2)
        );
        const totalOvertimeHours = Number(
          records.reduce((sum, r) => sum + Number(r.overtime_hours ?? 0), 0).toFixed(2)
        );
        const totalLunchDeduction = records.reduce(
          (sum, r) => sum + Number(r.lunch_deduction ?? 0),
          0
        );
        const totalBreakSeconds = records.reduce(
          (sum, r) => sum + Number(r.break_seconds ?? 0),
          0
        );
        const totalBreakMinutes =
          totalBreakSeconds > 0
            ? Math.round(totalBreakSeconds / 60)
            : records.reduce((sum, r) => sum + Number(r.break_minutes ?? 0), 0);

        const onBreakRecord = records.find((r) => r.is_on_break);
        const photoRecord = records.find((r) => r.check_in_photo_url) || latest;

        let aggregatedStatus = latest.status;
        if (activeRecord) {
          aggregatedStatus = 'checked_in';
        } else if (records.some((r) => r.status === 'absent')) {
          aggregatedStatus = 'absent';
        } else if (records.some((r) => r.status === 'present')) {
          aggregatedStatus = 'present';
        } else if (records.some((r) => r.status === 'late')) {
          aggregatedStatus = 'late';
        }

        return {
          ...enrichAttendanceWithBranchTimeZone(latest),
          id: activeRecord?.id ?? latest.id,
          attendance_ids: records.map((r) => r.id),
          active_attendance_id: activeRecord?.id ?? null,
          active_check_in_at: activeRecord?.check_in_at ?? null,
          active_break_seconds: activeRecord?.break_seconds ?? 0,
          check_in_at: earliestCheckIn,
          check_out_at: latestCheckOut,
          check_in_count: checkInTimes.length,
          check_out_count: checkOutTimes.length,
          hours_worked: totalHoursWorked,
          overtime_hours: totalOvertimeHours,
          lunch_deduction: totalLunchDeduction,
          break_seconds: totalBreakSeconds,
          break_minutes: totalBreakMinutes,
          daily_break_seconds: totalBreakSeconds,
          daily_break_minutes: totalBreakMinutes,
          is_on_break: Boolean(onBreakRecord),
          break_started_at: onBreakRecord?.break_started_at ?? null,
          check_in_photo_url: photoRecord.check_in_photo_url,
          liveness_verified: photoRecord.liveness_verified,
          status: aggregatedStatus,
          is_checkin_locked: false,
          _shift_date_str: latest.shift
            ? getShiftOccurrenceDateStr(
                latest.check_in_at ?? latest.device_time ?? latest.created_at,
                {
                  start_time: latest.shift.start_time,
                  end_time: latest.shift.end_time,
                  branch: latest.shift.branch,
                },
                undefined
              )
            : getAttendanceDateKey(latest),
          _checkout_records: records
            .filter((r) => r.check_out_at != null)
            .map((r) => ({ check_out_at: r.check_out_at!, status: r.status })),
          allowed_break_minutes:
            latest.shift && latest.shift.lunch_deduction_minutes > 0
              ? latest.shift.lunch_deduction_minutes
              : null,
        };
      });

      const total = groupedItems.length;
      const pagedItems = groupedItems.slice(skip, skip + limit);

      await ensureCheckinUnlockTable();
      const pagedUserIds = Array.from(new Set(pagedItems.map((p) => p.user_id)));
      const unlockMap = new Map<string, Date>();
      if (pagedUserIds.length > 0) {
        const placeholders = pagedUserIds.map(() => '?').join(', ');
        const unlockRows = await prisma.$queryRawUnsafe<
          Array<{ user_id: string; shift_id: string; shift_date: string; unlocked_at: Date }>
        >(
          `SELECT user_id, shift_id, shift_date, MAX(unlocked_at) AS unlocked_at
           FROM attendance_checkin_unlocks
           WHERE user_id IN (${placeholders})
           GROUP BY user_id, shift_id, shift_date`,
          ...pagedUserIds
        );
        for (const row of unlockRows) {
          unlockMap.set(
            `${row.user_id}:${row.shift_id}:${row.shift_date}`,
            new Date(row.unlocked_at)
          );
        }
      }

      const finalPagedItems = pagedItems.map(({ _shift_date_str, _checkout_records, ...item }) => {
        const unlockedAt = item.shift_id
          ? unlockMap.get(`${item.user_id}:${item.shift_id}:${_shift_date_str}`)
          : undefined;
        const postUnlockCheckouts = _checkout_records.filter(
          (r) => !unlockedAt || new Date(r.check_out_at) > unlockedAt
        );
        const isLocked =
          !item.active_attendance_id &&
          (postUnlockCheckouts.length >= MAX_SHIFT_CHECKOUTS_BEFORE_ABSENT ||
            postUnlockCheckouts.some((r) => r.status === 'absent'));
        return {
          ...item,
          is_checkin_locked: isLocked,
        };
      });

      return {
        items: finalPagedItems,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit) || 1,
        },
      };
    }

    const [total, items] = await Promise.all([
      prisma.attendance.count({ where }),
      prisma.attendance.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        include: includeConfig,
      }),
    ]);

    const dateUserPairs = new Map<string, { user_id: string; break_date: string; timeZone?: string | null }>();
    for (const item of items) {
      const tz = item.shift?.branch?.timezone;
      const breakDate = getAttendanceDateKey(item, tz);
      dateUserPairs.set(`${item.user_id}:${breakDate}`, {
        user_id: item.user_id,
        break_date: breakDate,
        timeZone: tz,
      });
    }

    const dailyBreakMap = new Map<string, { break_seconds: number; break_minutes: number }>();
    if (dateUserPairs.size > 0) {
      const storedDailyBreaks = await prisma.dailyBreak.findMany({
        where: {
          OR: Array.from(dateUserPairs.values()).map((p) => ({
            user_id: p.user_id,
            break_date: p.break_date,
          })),
        },
        select: { user_id: true, break_date: true, break_seconds: true, break_minutes: true },
      });

      for (const dbRow of storedDailyBreaks) {
        dailyBreakMap.set(`${dbRow.user_id}:${dbRow.break_date}`, {
          break_seconds: dbRow.break_seconds,
          break_minutes: dbRow.break_minutes,
        });
      }

      // Backfill any (user_id, break_date) not yet in daily_breaks
      for (const [key, pair] of dateUserPairs.entries()) {
        if (!dailyBreakMap.has(key)) {
          const synced = await syncDailyBreakForUserDate(
            prisma,
            pair.user_id,
            pair.break_date,
            pair.timeZone
          );
          dailyBreakMap.set(key, synced);
        }
      }
    }

    const enrichedItems = items.map((item) => {
      const breakDate = getAttendanceDateKey(item, item.shift?.branch?.timezone);
      const daily = dailyBreakMap.get(`${item.user_id}:${breakDate}`);
      return {
        ...enrichAttendanceWithBranchTimeZone(item),
        is_checkin_locked: item.status === 'absent' && item.check_out_at != null,
        daily_break_seconds: daily?.break_seconds ?? item.break_seconds ?? 0,
        daily_break_minutes: daily?.break_minutes ?? item.break_minutes ?? 0,
        allowed_break_minutes:
          item.shift && item.shift.lunch_deduction_minutes > 0
            ? item.shift.lunch_deduction_minutes
            : null,
      };
    });

    return {
      items: enrichedItems,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Unlock a guard's check-in after hitting the 3-checkout absent lock for a shift occurrence.
   */
  async unlockCheckin(attendanceId: string, managerId: string, req?: Request) {
    const record = await prisma.attendance.findUnique({
      where: { id: attendanceId },
      include: {
        shift: {
          include: { branch: true },
        },
      },
    });

    if (!record) {
      throw new AppError('ATTENDANCE_NOT_FOUND', 'Attendance record not found', 404);
    }

    if (!record.shift_id || !record.shift) {
      throw new AppError(
        'SHIFT_NOT_FOUND',
        'Attendance record is not associated with a shift',
        400
      );
    }

    const refDate = record.check_in_at ?? record.device_time ?? record.created_at;
    const shiftDateStr = getShiftOccurrenceDateStr(refDate, record.shift, undefined);

    const baseMidnight = new Date(`${shiftDateStr}T00:00:00.000Z`);
    const windowStart = new Date(baseMidnight);
    windowStart.setUTCDate(windowStart.getUTCDate() - 1);
    const windowEnd = new Date(baseMidnight);
    windowEnd.setUTCDate(windowEnd.getUTCDate() + 2);
    windowEnd.setUTCHours(23, 59, 59, 999);

    const occurrenceRecords = await prisma.attendance.findMany({
      where: {
        user_id: record.user_id,
        shift_id: record.shift_id,
        status: 'absent',
        check_out_at: { not: null },
        OR: [
          { check_in_at: { gte: windowStart, lte: windowEnd } },
          { device_time: { gte: windowStart, lte: windowEnd } },
        ],
      },
      select: {
        id: true,
        check_in_at: true,
        device_time: true,
        created_at: true,
      },
    });

    const matchingIds = occurrenceRecords
      .filter((rec) => {
        const ref = rec.check_in_at ?? rec.device_time ?? rec.created_at;
        return getShiftOccurrenceDateStr(ref, record.shift, undefined) === shiftDateStr;
      })
      .map((rec) => rec.id);

    await ensureCheckinUnlockTable();
    const unlockedAt = new Date();

    await prisma.$transaction(async (tx) => {
      if (matchingIds.length > 0) {
        await tx.attendance.updateMany({
          where: { id: { in: matchingIds } },
          data: { status: 'present' },
        });
      }

      await tx.$executeRawUnsafe(
        `INSERT INTO attendance_checkin_unlocks (id, user_id, shift_id, shift_date, unlocked_by, unlocked_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        record.user_id,
        record.shift_id,
        shiftDateStr,
        managerId,
        unlockedAt
      );
    });

    await recordAuditLog({
      userId: managerId,
      action: 'ATTENDANCE_CHECKIN_UNLOCKED',
      entity: 'attendance',
      entityId: attendanceId,
      details: {
        employee_id: record.user_id,
        shift_id: record.shift_id,
        shift_date: shiftDateStr,
        unlocked_record_ids: matchingIds,
      },
      req,
    });

    return {
      success: true,
      message: 'Check-in unlocked successfully for this shift.',
      unlocked_at: unlockedAt.toISOString(),
      shift_date: shiftDateStr,
    };
  }
}

export const attendanceService = new AttendanceService();
