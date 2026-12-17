import cron, { ScheduledTask } from 'node-cron';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { recordAuditLog } from '../../utils/audit';
import { notifyAttendanceCompleted } from '../../plugins';
import {
  roundTimeToMinutes,
  getShiftScheduledMinutes,
  getWallClockInfo,
  getAttendanceDateKey,
  getShiftOccurrenceDateStr,
  syncDailyBreakForUserDate,
} from './attendance.service';

/**
 * Scan for missed check-ins after the grace period, mark absent, and generate an alert.
 */
export const runAutoAbsentJob = async (): Promise<{ markedAbsent: number; alertsCreated: number }> => {
  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];
  const [currentH, currentM] = [now.getUTCHours(), now.getUTCMinutes()];
  const currentTotalMinutes = currentH * 60 + currentM;

  const today = new Date(`${todayStr}T00:00:00.000Z`);

  // Find all active shift assignments today
  const activeAssignments = await prisma.shiftAssignment.findMany({
    where: {
      start_date: { lte: today },
      OR: [{ end_date: null }, { end_date: { gte: today } }],
      user: { status: 'active' },
      shift: { is_active: true },
    },
    include: {
      user: true,
      shift: { include: { branch: true } },
    },
  });

  let markedAbsent = 0;
  let alertsCreated = 0;

  for (const assignment of activeAssignments) {
    // Check if today is excluded
    const excluded = Array.isArray(assignment.excluded_dates)
      ? (assignment.excluded_dates as string[])
      : [];
    if (excluded.includes(todayStr)) {
      continue;
    }

    const [startH, startM] = assignment.shift.start_time.split(':').map(Number);
    const shiftStartMinutes = startH * 60 + startM;

    // Check if grace period has passed (and not overnight wrapped)
    const thresholdMinutes = shiftStartMinutes + env.AUTO_ABSENT_GRACE_MINUTES;

    // If shift started today and current time passed the grace threshold
    if (currentTotalMinutes >= thresholdMinutes) {
      // Check if an attendance record already exists for this shift & user today
      const startOfDay = new Date(`${todayStr}T00:00:00.000Z`);
      const endOfDay = new Date(`${todayStr}T23:59:59.999Z`);

      const existingRecord = await prisma.attendance.findFirst({
        where: {
          user_id: assignment.user_id,
          shift_id: assignment.shift_id,
          OR: [
            { check_in_at: { gte: startOfDay, lte: endOfDay } },
            { server_time: { gte: startOfDay, lte: endOfDay } },
          ],
        },
      });

      if (!existingRecord) {
        const requestId = `auto-absent-${assignment.user_id}-${assignment.shift_id}-${todayStr}`;

        // Create absent record
        await prisma.attendance.upsert({
          where: { request_id: requestId },
          update: {},
          create: {
            user_id: assignment.user_id,
            shift_id: assignment.shift_id,
            check_in_at: null,
            check_out_at: null,
            method: 'system',
            status: 'absent',
            request_id: requestId,
            device_time: now,
            server_time: now,
            system_generated: true,
            notes: `Auto-absent: No check-in after ${env.AUTO_ABSENT_GRACE_MINUTES} min grace period`,
          },
        });
        markedAbsent++;

        // Create alert record
        await prisma.alert.create({
          data: {
            branch_id: assignment.shift.branch_id,
            owner_id: assignment.user_id,
            type: 'missed_patrol',
            severity: 'medium',
            status: 'open',
            message: `Missed check-in: ${assignment.user.name} for '${assignment.shift.name}' (${assignment.shift.start_time}–${assignment.shift.end_time}) at ${assignment.shift.branch.name}. Marked absent.`,
          },
        });
        alertsCreated++;
      }
    }
  }

  return { markedAbsent, alertsCreated };
};

/**
 * Scan for active shifts where user has auto_checkout enabled and the effective shift end
 * (scheduled end_time, extended by overtime_limit_hours when overtime_enabled is true) has passed.
 */
export const runAutoCheckoutJob = async (): Promise<{ autoCheckedOut: number }> => {
  const now = new Date();

  // Find all active check-ins where user has auto_checkout flag
  const activeRecords = await prisma.attendance.findMany({
    where: {
      status: 'checked_in',
      check_out_at: null,
      user: { auto_checkout: true },
      shift: { isNot: null },
    },
    include: {
      user: true,
      shift: { include: { branch: true } },
    },
  });

  let autoCheckedOut = 0;

  for (const record of activeRecords) {
    if (!record.shift || !record.check_in_at) continue;

    try {
      const [endH, endM] = record.shift.end_time.split(':').map(Number);
      if (Number.isNaN(endH) || Number.isNaN(endM)) continue;

      const shiftEndMinutes = endH * 60 + endM;
      const isOvernight = record.shift.end_time < record.shift.start_time;

      const tz = record.shift.branch?.timezone;
      const nowWall = getWallClockInfo(now, undefined, tz);
      const shiftDateStr = getShiftOccurrenceDateStr(record.check_in_at, record.shift);

      const scheduledEndFromShiftDay = isOvernight ? 1440 + shiftEndMinutes : shiftEndMinutes;
      const overtimeExtensionMinutes = record.shift.overtime_enabled
        ? Math.max(0, record.shift.overtime_limit_hours || 0) * 60
        : 0;
      const effectiveEndFromShiftDay = scheduledEndFromShiftDay + overtimeExtensionMinutes;

      const shiftDayMs = Date.parse(`${shiftDateStr}T00:00:00Z`);
      const nowDayMs = Date.parse(`${nowWall.dateStr}T00:00:00Z`);
      const daysDiff = Math.round((nowDayMs - shiftDayMs) / (24 * 60 * 60 * 1000));
      const nowFromShiftDay = daysDiff * 1440 + nowWall.minutesFromMidnight;

      const shouldCheckout = nowFromShiftDay >= effectiveEndFromShiftDay;

      if (shouldCheckout) {
        const checkOutTime = roundTimeToMinutes(now, env.ATTENDANCE_ROUNDING_MINUTES);
        const grossMinutes = Math.max(
          0,
          Math.round((checkOutTime.getTime() - record.check_in_at.getTime()) / (1000 * 60))
        );

        let appliedLunch = 0;
        if (
          record.shift.lunch_deduction_minutes > 0 &&
          grossMinutes > record.shift.lunch_deduction_minutes
        ) {
          appliedLunch = record.shift.lunch_deduction_minutes;
        }

        let totalBreakSeconds = record.break_seconds || 0;
        if (record.is_on_break) {
          const openBreak = await prisma.attendanceBreak.findFirst({
            where: { attendance_id: record.id, ended_at: null },
            orderBy: { started_at: 'desc' },
          });
          const breakStart = openBreak?.started_at ?? record.break_started_at ?? now;
          const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - breakStart.getTime()) / 1000));
          totalBreakSeconds += elapsedSeconds;
          if (openBreak) {
            await prisma.attendanceBreak.update({
              where: { id: openBreak.id },
              data: { ended_at: now, duration_seconds: elapsedSeconds },
            });
          }
        }
        const breakMinutes = Math.round(totalBreakSeconds / 60);
        const netMinutes = Math.max(0, grossMinutes - appliedLunch - breakMinutes);
        const hoursWorked = Number((netMinutes / 60).toFixed(2));

        let overtimeHours = 0;
        if (record.shift.overtime_enabled) {
          const scheduledMinutes = getShiftScheduledMinutes(
            record.shift.start_time,
            record.shift.end_time
          );
          if (netMinutes > scheduledMinutes) {
            const extra = netMinutes - scheduledMinutes;
            const capped = Math.min(extra, record.shift.overtime_limit_hours * 60);
            overtimeHours = Number((capped / 60).toFixed(2));
          }
        }

        await prisma.attendance.update({
          where: { id: record.id },
          data: {
            check_out_at: checkOutTime,
            status: 'present',
            hours_worked: new Prisma.Decimal(hoursWorked),
            overtime_hours: new Prisma.Decimal(overtimeHours),
            lunch_deduction: appliedLunch,
            break_seconds: totalBreakSeconds,
            break_minutes: breakMinutes,
            is_on_break: false,
            break_started_at: null,
            system_generated: true,
            notes: record.shift.overtime_enabled
              ? 'Auto check-out: Scheduled shift and overtime limit completed'
              : 'Auto check-out: Scheduled shift duration completed',
          },
        });

        await syncDailyBreakForUserDate(
          prisma,
          record.user_id,
          getAttendanceDateKey(record)
        );

        await recordAuditLog({
          userId: record.user_id,
          action: 'ATTENDANCE_AUTO_CHECKOUT',
          entity: 'attendance',
          entityId: record.id,
          details: {
            system_generated: true,
            hours_worked: hoursWorked,
            overtime_hours: overtimeHours,
            lunch_deduction: appliedLunch,
          },
        });

        await notifyAttendanceCompleted({
          attendanceId: record.id,
          userId: record.user_id,
          branchId: record.shift?.branch_id ?? null,
          shiftId: record.shift_id,
          checkInAt: record.check_in_at,
          checkOutAt: checkOutTime,
          action: 'auto_checkout',
          systemGenerated: true,
        });

        autoCheckedOut++;
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[AttendanceCron] Auto check-out failed for attendance ${record.id}:`, err);
    }
  }

  return { autoCheckedOut };
};

/**
 * Initialize cron jobs (runs every minute so auto check-out triggers promptly after shift/overtime end).
 */
export const initAttendanceCronJobs = (): ScheduledTask => {
  return cron.schedule('* * * * *', async () => {
    try {
      await runAutoAbsentJob();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[AttendanceCron] Error running auto-absent job:', err);
    }

    try {
      await runAutoCheckoutJob();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[AttendanceCron] Error running auto-checkout job:', err);
    }
  });
};
