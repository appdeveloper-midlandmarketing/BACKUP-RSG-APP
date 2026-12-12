import { Request } from 'express';
import { Prisma, Role } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { notifyAttendanceChanged, notifyAttendanceCompleted } from '../../plugins';
import { verifyGeofence } from './attendance.geofence';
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
 * Resolve UTC YYYY-MM-DD date key for an attendance record.
 */
export const getAttendanceDateKey = (record: {
  check_in_at?: Date | null;
  device_time?: Date | null;
  created_at?: Date | null;
}): string => {
  const ref = record.check_in_at ?? record.device_time ?? record.created_at ?? new Date();
  return ref.toISOString().slice(0, 10);
};

/**
 * Recompute and persist the employee's total break seconds/minutes for a given UTC date (YYYY-MM-DD)
 * across all check-in / attendance records on that day.
 */
export const syncDailyBreakForUserDate = async (
  db: Prisma.TransactionClient | typeof prisma,
  userId: string,
  breakDate: string
): Promise<{ break_seconds: number; break_minutes: number }> => {
  const dayStart = new Date(`${breakDate}T00:00:00.000Z`);
  const dayEnd = new Date(`${breakDate}T23:59:59.999Z`);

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
 * Get the employee's stored daily break totals for a given UTC date (YYYY-MM-DD),
 * backfilling from attendance records if no DailyBreak row exists yet.
 */
export const getDailyBreakTotals = async (
  userId: string,
  breakDate: string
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

  return syncDailyBreakForUserDate(prisma, userId, breakDate);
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
 * using either the client's UTC offset (minutes) or the branch's IANA timezone.
 */
export const getWallClockInfo = (
  date: Date,
  tzOffsetMinutes?: number,
  timeZone?: string
): { dateStr: string; minutesFromMidnight: number; dayOfWeek: number } => {
  if (typeof tzOffsetMinutes === 'number' && !Number.isNaN(tzOffsetMinutes)) {
    const shifted = new Date(date.getTime() + tzOffsetMinutes * 60 * 1000);
    return {
      dateStr: shifted.toISOString().split('T')[0],
      minutesFromMidnight: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
      dayOfWeek: shifted.getUTCDay(),
    };
  }

  const tz = timeZone || 'Europe/London';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    }).formatToParts(date);

    const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const year = get('year');
    const month = get('month');
    const day = get('day');
    const hour = Number(get('hour')) % 24;
    const minute = Number(get('minute'));
    const weekdayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const dayOfWeek = weekdayMap[get('weekday')] ?? date.getUTCDay();

    return {
      dateStr: `${year}-${month}-${day}`,
      minutesFromMidnight: hour * 60 + minute,
      dayOfWeek,
    };
  } catch {
    return {
      dateStr: date.toISOString().split('T')[0],
      minutesFromMidnight: date.getUTCHours() * 60 + date.getUTCMinutes(),
      dayOfWeek: date.getUTCDay(),
    };
  }
};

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
      return existing;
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
        'Employee already has an active checked-in shift. You must check out before checking into another shift.',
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

    // 5. Rule 2: Verify shift is assigned to employee for today (supporting overnight shifts)
    const deviceDate = new Date(input.device_time);
    const wallClock = getWallClockInfo(
      deviceDate,
      input.tz_offset_minutes,
      shift.branch.timezone
    );
    const todayStr = wallClock.dateStr;

    const todayMidnight = new Date(`${todayStr}T00:00:00.000Z`);
    const yesterdayMidnight = new Date(todayMidnight);
    yesterdayMidnight.setUTCDate(yesterdayMidnight.getUTCDate() - 1);
    const yesterdayStr = yesterdayMidnight.toISOString().split('T')[0];

    const isOvernight = shift.end_time < shift.start_time;

    // Check assignment for today (or yesterday if overnight check-in in the early morning)
    const assignments = await prisma.shiftAssignment.findMany({
      where: {
        shift_id: shift.id,
        user_id: userId,
      },
    });

    const isDateAssigned = (targetDateStr: string) => {
      const targetDate = new Date(`${targetDateStr}T00:00:00.000Z`);
      const targetDow = targetDate.getUTCDay();
      return assignments.some((a) => {
        const start = new Date(a.start_date.toISOString().split('T')[0] + 'T00:00:00.000Z');
        const end = a.end_date
          ? new Date(a.end_date.toISOString().split('T')[0] + 'T23:59:59.999Z')
          : null;

        const dateInRange = targetDate >= start && (!end || targetDate <= end);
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

    if (!hasAssignmentToday && !hasAssignmentYesterday) {
      throw new AppError(
        'SHIFT_NOT_ASSIGNED',
        `You are not assigned to shift '${shift.name}' for today`,
        403
      );
    }

    // 6. Rule 3: Geofence and GPS Accuracy Check
    if (shift.check_type === 'gps' || input.method === 'gps') {
      if (input.accuracy_m > env.MAX_GPS_ACCURACY_METERS) {
        throw new AppError(
          'POOR_GPS_ACCURACY',
          `GPS signal accuracy is too weak (±${Math.round(input.accuracy_m)}m). Maximum allowed is ±${env.MAX_GPS_ACCURACY_METERS}m.`,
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
          `Location is outside branch geofence radius. You are ${distanceMeters}m away (maximum allowed: ${shift.branch.radius_m}m).`,
          403
        );
      }
    }

    // 7. Rule 4: Restrict Early Start
    if (user.restrict_early_start) {
      const startMinutes = timeToMinutes(shift.start_time);
      const endMinutes = timeToMinutes(shift.end_time);
      const isContinuingYesterdayOvernight =
        isOvernight &&
        hasAssignmentYesterday &&
        wallClock.minutesFromMidnight < endMinutes;

      const minutesFromStart = isContinuingYesterdayOvernight
        ? 1440 - startMinutes + wallClock.minutesFromMidnight
        : wallClock.minutesFromMidnight - startMinutes;

      if (minutesFromStart < -env.EARLY_START_ALLOWED_MINUTES) {
        const earlyMsg =
          env.EARLY_START_ALLOWED_MINUTES > 0
            ? `Early start restricted: You cannot check in before ${shift.start_time} (early check-in permitted only within ${env.EARLY_START_ALLOWED_MINUTES} minutes prior).`
            : `Early start restricted: You cannot check in before your shift starts at ${shift.start_time}.`;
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
      getAttendanceDateKey(attendance)
    );

    return {
      ...attendance,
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
      return existing;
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

    const breakDate = getAttendanceDateKey(activeRecord);

    // 5. Finalize any active break and calculate payroll metrics
    const { updated, dailyTotals } = await prisma.$transaction(async (tx) => {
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
        const scheduledMinutes = getShiftScheduledMinutes(
          shift.start_time,
          shift.end_time
        );

        if (netMinutes > scheduledMinutes) {
          const extraMinutes = netMinutes - scheduledMinutes;
          const maxOvertimeMinutes = shift.overtime_limit_hours * 60;
          const creditedOvertimeMinutes = Math.min(extraMinutes, maxOvertimeMinutes);
          overtimeHours = Number((creditedOvertimeMinutes / 60).toFixed(2));
        }
      }

      const updatedRecord = await tx.attendance.update({
        where: { id: activeRecord!.id },
        data: {
          checkout_request_id: input.request_id,
          check_out_at: roundedCheckOut,
          out_lat: new Prisma.Decimal(input.lat),
          out_lng: new Prisma.Decimal(input.lng),
          status: 'present',
          hours_worked: new Prisma.Decimal(hoursWorked),
          overtime_hours: new Prisma.Decimal(overtimeHours),
          lunch_deduction: appliedLunchDeduction,
          break_seconds: totalBreakSeconds,
          break_minutes: breakMinutes,
          is_on_break: false,
          break_started_at: null,
        },
        include: {
          shift: { include: { branch: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      });

      const dailyTotals = await syncDailyBreakForUserDate(tx, userId, breakDate);
      return { updated: updatedRecord, dailyTotals };
    });

    await recordAuditLog({
      userId,
      action: 'ATTENDANCE_CHECKOUT',
      entity: 'attendance',
      entityId: updated.id,
      details: {
        shift_id: shift?.id,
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
      ...updated,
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
      const dailyTotals = await getDailyBreakTotals(
        userId,
        getAttendanceDateKey(existingBreak.attendance)
      );
      return {
        ...existingBreak.attendance,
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

    const dailyTotals = await getDailyBreakTotals(
      userId,
      getAttendanceDateKey(updated)
    );

    return {
      ...updated,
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
      const dailyTotals = await getDailyBreakTotals(
        userId,
        getAttendanceDateKey(existingBreak.attendance)
      );
      return {
        ...existingBreak.attendance,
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

    const breakDate = getAttendanceDateKey(activeRecord);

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

      const dailyTotals = await syncDailyBreakForUserDate(tx, userId, breakDate);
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
      ...updated,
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
    });
    if (existing) {
      return existing;
    }

    const user = await prisma.user.findUnique({ where: { id: input.user_id } });
    if (!user) throw new AppError('USER_NOT_FOUND', 'Employee not found', 404);

    const shift = await prisma.shift.findUnique({ where: { id: input.shift_id } });
    if (!shift) throw new AppError('SHIFT_NOT_FOUND', 'Shift not found', 404);

    const checkInDate = new Date(input.check_in_at);
    const checkOutDate = input.check_out_at ? new Date(input.check_out_at) : null;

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
        const scheduled = getShiftScheduledMinutes(shift.start_time, shift.end_time);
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
        shift: { select: { id: true, name: true } },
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

    return entry;
  }

  /**
   * Manager forces check-out of an active employee.
   */
  async forceCheckout(attendanceId: string, managerId: string, req?: Request) {
    const record = await prisma.attendance.findUnique({
      where: { id: attendanceId },
      include: { shift: true, user: true },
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

    const breakDate = getAttendanceDateKey(record);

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
        include: { user: true, shift: true },
      });

      const dailyTotals = await syncDailyBreakForUserDate(tx, record.user_id, breakDate);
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
      ...updated,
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
      include: { user: true, shift: true },
    });

    if (!record) {
      throw new AppError('ATTENDANCE_NOT_FOUND', 'Attendance record not found', 404);
    }

    const breakDate = getAttendanceDateKey(record);

    await prisma.attendance.delete({
      where: { id: attendanceId },
    });

    await syncDailyBreakForUserDate(prisma, record.user_id, breakDate);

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
              select: { id: true, name: true, address: true },
            },
          },
        },
      },
    });

    return activeList;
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

    const dailyTotals = await getDailyBreakTotals(
      userId,
      getAttendanceDateKey(active)
    );

    return {
      id: active.id,
      shift_id: active.shift_id,
      user_id: active.user_id,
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
            branch: active.shift.branch
              ? {
                  id: active.shift.branch.id,
                  name: active.shift.branch.name,
                  address: active.shift.branch.address,
                  lat: Number(active.shift.branch.lat),
                  lng: Number(active.shift.branch.lng),
                  radius_m: Number(active.shift.branch.radius_m),
                }
              : undefined,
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

    if (branch_id) {
      where.shift = { branch_id };
    }

    if (start_date || end_date) {
      where.created_at = {};
      if (start_date) {
        where.created_at.gte = new Date(`${start_date}T00:00:00.000Z`);
      }
      if (end_date) {
        where.created_at.lte = new Date(`${end_date}T23:59:59.999Z`);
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
          branch: { select: { id: true, name: true } },
        },
      },
    } as const;

    if (group_by_day) {
      const allItems = await prisma.attendance.findMany({
        where,
        orderBy: { created_at: 'desc' },
        include: includeConfig,
      });

      const groupedMap = new Map<string, typeof allItems>();
      for (const item of allItems) {
        const dateKey = getAttendanceDateKey(item);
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
        } else if (records.some((r) => r.status === 'present')) {
          aggregatedStatus = 'present';
        } else if (records.some((r) => r.status === 'late')) {
          aggregatedStatus = 'late';
        }

        return {
          ...latest,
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
          allowed_break_minutes:
            latest.shift && latest.shift.lunch_deduction_minutes > 0
              ? latest.shift.lunch_deduction_minutes
              : null,
        };
      });

      const total = groupedItems.length;
      const pagedItems = groupedItems.slice(skip, skip + limit);

      return {
        items: pagedItems,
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

    const dateUserPairs = new Map<string, { user_id: string; break_date: string }>();
    for (const item of items) {
      const breakDate = getAttendanceDateKey(item);
      dateUserPairs.set(`${item.user_id}:${breakDate}`, {
        user_id: item.user_id,
        break_date: breakDate,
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
            pair.break_date
          );
          dailyBreakMap.set(key, synced);
        }
      }
    }

    const enrichedItems = items.map((item) => {
      const breakDate = getAttendanceDateKey(item);
      const daily = dailyBreakMap.get(`${item.user_id}:${breakDate}`);
      return {
        ...item,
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
}

export const attendanceService = new AttendanceService();
