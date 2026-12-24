import cron, { ScheduledTask } from 'node-cron';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { recordAuditLog } from '../../utils/audit';
import { notifyAttendanceCompleted } from '../../plugins';
import {
  addDaysPlainDate,
  computeShiftWindowUtc,
  getDayOfWeekPlainDate,
  getLocalPartsInTimeZone,
  getTimeZoneShortLabel,
  resolveTimeZone,
} from '../../utils/timezone';
import {
  roundTimeToMinutes,
  getAttendanceDateKey,
  getShiftOccurrenceDateStr,
  syncDailyBreakForUserDate,
} from './attendance.service';

/**
 * Scan for missed check-ins after the grace period, evaluated per BRANCH in each branch's IANA time zone.
 * Marks absent and generates an alert without relying on server or UTC time.
 */
export const runAutoAbsentJob = async (): Promise<{ markedAbsent: number; alertsCreated: number }> => {
  const now = new Date();
  // Broad UTC window (+/- 1 day) so branches anywhere from UTC-12 to UTC+14 are included
  const utcTodayStr = now.toISOString().slice(0, 10);
  const queryStartMax = new Date(`${addDaysPlainDate(utcTodayStr, 1)}T23:59:59.999Z`);
  const queryEndMin = new Date(`${addDaysPlainDate(utcTodayStr, -1)}T00:00:00.000Z`);

  const activeAssignments = await prisma.shiftAssignment.findMany({
    where: {
      start_date: { lte: queryStartMax },
      OR: [{ end_date: null }, { end_date: { gte: queryEndMin } }],
      user: { status: 'active' },
      shift: { is_active: true, deleted_at: null },
    },
    include: {
      user: true,
      shift: { include: { branch: true } },
    },
  });

  let markedAbsent = 0;
  let alertsCreated = 0;

  for (const assignment of activeAssignments) {
    const shift = assignment.shift;
    const branch = shift.branch;
    const branchTz = resolveTimeZone(branch?.timezone, 'Europe/London');

    const localNow = getLocalPartsInTimeZone(now, branchTz);
    const branchToday = localNow.date;
    const branchYesterday = addDaysPlainDate(branchToday, -1);
    const isOvernight = shift.end_time <= shift.start_time;

    // Evaluate branch today, plus branch yesterday for overnight shifts whose grace window crossed local midnight
    const candidateDates = isOvernight ? [branchYesterday, branchToday] : [branchToday];

    const assignStartStr = assignment.start_date.toISOString().slice(0, 10);
    const assignEndStr = assignment.end_date ? assignment.end_date.toISOString().slice(0, 10) : null;
    const excluded = Array.isArray(assignment.excluded_dates)
      ? (assignment.excluded_dates as string[])
      : [];
    const daysOfWeek =
      Array.isArray(assignment.days_of_week) && assignment.days_of_week.length > 0
        ? (assignment.days_of_week as number[])
        : null;

    for (const occDate of candidateDates) {
      if (occDate < assignStartStr) continue;
      if (assignEndStr && occDate > assignEndStr) continue;
      if (excluded.includes(occDate)) continue;
      if (daysOfWeek && !daysOfWeek.includes(getDayOfWeekPlainDate(occDate))) continue;

      const shiftWindow = computeShiftWindowUtc(occDate, shift.start_time, shift.end_time, branchTz);
      const graceThresholdUtc = new Date(
        shiftWindow.startUtc.getTime() + env.AUTO_ABSENT_GRACE_MINUTES * 60 * 1000
      );

      // Must have passed the grace threshold in UTC
      if (now.getTime() < graceThresholdUtc.getTime()) {
        continue;
      }

      // For yesterday's overnight shift, only evaluate while we're still within its active window + 2h
      if (occDate === branchYesterday && now.getTime() > shiftWindow.endUtc.getTime() + 2 * 60 * 60 * 1000) {
        continue;
      }

      // Check if an attendance record already exists for this shift occurrence (using branch-anchored UTC window)
      const searchStartUtc = new Date(shiftWindow.startUtc.getTime() - 4 * 60 * 60 * 1000);
      const searchEndUtc = new Date(shiftWindow.endUtc.getTime() + 2 * 60 * 60 * 1000);
      const requestId = `auto-absent-${assignment.user_id}-${assignment.shift_id}-${occDate}`;

      const existingRecord = await prisma.attendance.findFirst({
        where: {
          user_id: assignment.user_id,
          shift_id: assignment.shift_id,
          OR: [
            { request_id: requestId },
            { check_in_at: { gte: searchStartUtc, lte: searchEndUtc } },
            { check_in_at: null, server_time: { gte: searchStartUtc, lte: searchEndUtc } },
          ],
        },
      });

      if (!existingRecord) {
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

        const tzLabel = getTimeZoneShortLabel(branchTz, shiftWindow.startUtc);
        await prisma.alert.create({
          data: {
            branch_id: shift.branch_id,
            owner_id: assignment.user_id,
            type: 'missed_patrol',
            severity: 'medium',
            status: 'open',
            message: `Missed check-in: ${assignment.user.name} for '${shift.name}' (${shift.start_time}–${shift.end_time} ${tzLabel}) at ${branch.name}. Marked absent.`,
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
 * (scheduled end_time in the BRANCH IANA timezone, extended ONLY when the guard has an
 * active assigned overtime duty in permission_requests) has passed.
 * DST-safe via exact UTC shift window calculation.
 */
export const runAutoCheckoutJob = async (): Promise<{ autoCheckedOut: number }> => {
  const now = new Date();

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

      const branchTz = resolveTimeZone(record.shift.branch?.timezone, 'Europe/London');
      const shiftDateStr = getShiftOccurrenceDateStr(record.check_in_at, record.shift);
      const shiftWindow = computeShiftWindowUtc(
        shiftDateStr,
        record.shift.start_time,
        record.shift.end_time,
        branchTz
      );

      let effectiveEndUtcMs = shiftWindow.endUtc.getTime();
      let hasAssignedOvertime = false;

      // Only extend beyond scheduled shift end if the guard has an active assigned overtime duty
      try {
        const nextDate = new Date(`${shiftDateStr}T00:00:00.000Z`);
        nextDate.setUTCDate(nextDate.getUTCDate() + 1);
        const nextDateStr = nextDate.toISOString().split('T')[0];

        const assignedOvertimes = await prisma.$queryRawUnsafe<
          Array<{ permission_date: string; start_time: string; end_time: string }>
        >(
          `SELECT permission_date, start_time, end_time
           FROM permission_requests
           WHERE assigned_guard_id = ?
             AND status = 'assigned'
             AND permission_date IN (?, ?)`,
          record.user_id,
          shiftDateStr,
          nextDateStr
        );

        for (const ot of assignedOvertimes) {
          if (!ot.permission_date || !ot.start_time || !ot.end_time) continue;
          const otWindow = computeShiftWindowUtc(
            ot.permission_date,
            ot.start_time,
            ot.end_time,
            branchTz
          );
          const startsNearOrAfterShift =
            otWindow.startUtc.getTime() >= shiftWindow.startUtc.getTime() - 60 * 60 * 1000 &&
            otWindow.startUtc.getTime() <= shiftWindow.endUtc.getTime() + 2 * 60 * 60 * 1000;
          if (startsNearOrAfterShift && otWindow.endUtc.getTime() > effectiveEndUtcMs) {
            effectiveEndUtcMs = otWindow.endUtc.getTime();
            hasAssignedOvertime = true;
          }
        }
      } catch {
        // permission_requests table may not exist in isolated test runs
      }

      const shouldCheckout = now.getTime() >= effectiveEndUtcMs;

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
          const scheduledMinutes = shiftWindow.grossMinutes;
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
            notes: hasAssignedOvertime
              ? 'Auto check-out: Scheduled shift and assigned overtime completed'
              : 'Auto check-out: Scheduled shift duration completed',
          },
        });

        await syncDailyBreakForUserDate(
          prisma,
          record.user_id,
          getAttendanceDateKey(record, branchTz),
          branchTz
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
            branch_timezone: branchTz,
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
