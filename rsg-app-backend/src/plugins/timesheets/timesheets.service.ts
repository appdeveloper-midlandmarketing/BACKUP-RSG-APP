import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import {
  addDaysPlainDate,
  computeShiftWindowInTimezone,
  computeWorkedHoursForDay,
  getDayOfWeekPlainDate,
  getLocalPartsInTimezone,
  getWeekRange,
  normalizeToBranchTime,
  resolveTimezone,
} from './timesheets.timezone';
import {
  generateTimesheetsCsv,
  generateTimesheetsExcel,
} from './timesheets.export';
import type {
  CorrectionStatus,
  Timesheet,
  TimesheetCorrection,
  TimesheetDay,
  TimesheetHistoryEntry,
  TimesheetStatus,
} from './types';
import type {
  ApproveCorrectionInput,
  ApproveTimesheetInput,
  BulkApproveTimesheetsInput,
  CreateCorrectionInput,
  ExportTimesheetsQuery,
  ListCorrectionsQuery,
  ListTimesheetsQuery,
  LockTimesheetInput,
  RejectCorrectionInput,
  SubmitTimesheetInput,
  UnlockTimesheetInput,
} from './timesheets.validation';

export interface ActorContext {
  id: string;
  name: string;
  role: string;
  branch_id?: string | null;
  managerial_access?: boolean;
}

const isManagerActor = (actor: ActorContext): boolean =>
  actor.role === 'admin' || actor.role === 'manager' || actor.managerial_access === true;

const toIso = (val: unknown): string | null => {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const s = String(val);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
};

const toPlainDate = (val: unknown): string => {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
};

const parseJsonSafe = <T = unknown>(val: unknown): T | null => {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return null;
    }
  }
  return val as T;
};

export class TimesheetsService {
  // ──────────────────────────────────────────────────────────────────────────
  // IDEMPOTENCY & HISTORY HELPERS
  // ──────────────────────────────────────────────────────────────────────────

  private async checkIdempotency<T>(requestId?: string | null): Promise<T | null> {
    if (!requestId) return null;
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT response_data FROM timesheet_idempotency_keys WHERE request_id = ?`,
      requestId
    );
    if (rows.length === 0) return null;
    return parseJsonSafe<T>(rows[0].response_data);
  }

  private async saveIdempotency(
    requestId: string | null | undefined,
    action: string,
    entityId: string,
    responseData: unknown
  ): Promise<void> {
    if (!requestId) return;
    await prisma.$executeRawUnsafe(
      `INSERT IGNORE INTO timesheet_idempotency_keys (request_id, action, entity_id, response_data, created_at)
       VALUES (?, ?, ?, ?, UTC_TIMESTAMP())`,
      requestId,
      action,
      entityId,
      JSON.stringify(responseData)
    );
  }

  private async appendHistory(params: {
    timesheetId: string;
    actor: ActorContext | { id: string | null; name: string; role: string };
    action: string;
    previousStatus: string | null;
    newStatus: string;
    summary: string;
    reason?: string | null;
    metadata?: Record<string, unknown> | null;
    requestId?: string | null;
  }): Promise<void> {
    await prisma.$executeRawUnsafe(
      `INSERT INTO timesheet_history (
        id, timesheet_id, actor_id, actor_name, actor_role, action,
        previous_status, new_status, summary, reason, metadata, request_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      crypto.randomUUID(),
      params.timesheetId,
      params.actor.id,
      params.actor.name,
      params.actor.role,
      params.action,
      params.previousStatus,
      params.newStatus,
      params.summary,
      params.reason ?? null,
      params.metadata ? JSON.stringify(params.metadata) : null,
      params.requestId ?? null
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // ROW MAPPERS
  // ──────────────────────────────────────────────────────────────────────────

  private mapDayRow(r: any): TimesheetDay {
    return {
      id: r.id,
      timesheet_id: r.timesheet_id,
      work_date: toPlainDate(r.work_date),
      shift_id: r.shift_id ?? null,
      shift_name: r.shift_name ?? null,
      shift_start_time: r.shift_start_time ?? null,
      shift_end_time: r.shift_end_time ?? null,
      planned_hours: Number(r.planned_hours || 0),
      attendance_id: r.attendance_id ?? null,
      attendance_status: r.attendance_status ?? null,
      actual_check_in: r.actual_check_in ?? null,
      actual_check_out: r.actual_check_out ?? null,
      actual_check_in_utc: toIso(r.actual_check_in_utc),
      actual_check_out_utc: toIso(r.actual_check_out_utc),
      actual_hours: Number(r.actual_hours || 0),
      regular_hours: Number(r.regular_hours || 0),
      overtime_hours: Number(r.overtime_hours || 0),
      break_minutes: Number(r.break_minutes || 0),
      lunch_deduction_minutes: Number(r.lunch_deduction_minutes || 0),
      is_system_generated_checkout: Boolean(r.is_system_generated_checkout),
      is_missing_checkout: Boolean(r.is_missing_checkout),
      is_leave_day: Boolean(r.is_leave_day),
      leave_request_id: r.leave_request_id ?? null,
      leave_type: r.leave_type ?? null,
      leave_type_name: r.leave_type_name ?? null,
      leave_is_half_day: Boolean(r.leave_is_half_day),
      leave_half_day_period: r.leave_half_day_period ?? null,
      is_corrected: Boolean(r.is_corrected),
      correction_id: r.correction_id ?? null,
      corrected_check_in: r.corrected_check_in ?? null,
      corrected_check_out: r.corrected_check_out ?? null,
      notes: r.notes ?? null,
    };
  }

  private mapCorrectionRow(r: any): TimesheetCorrection {
    return {
      id: r.id,
      timesheet_id: r.timesheet_id,
      timesheet_day_id: r.timesheet_day_id ?? null,
      user_id: r.user_id,
      user_name: r.user_name ?? undefined,
      user_email: r.user_email ?? undefined,
      branch_id: r.branch_id ?? null,
      branch_name: r.branch_name ?? null,
      week_start: r.week_start ? toPlainDate(r.week_start) : undefined,
      week_end: r.week_end ? toPlainDate(r.week_end) : undefined,
      timesheet_status: r.timesheet_status ?? undefined,
      work_date: toPlainDate(r.work_date),
      original_check_in: r.original_check_in ?? null,
      original_check_out: r.original_check_out ?? null,
      original_actual_hours: Number(r.original_actual_hours || 0),
      original_overtime_hours: Number(r.original_overtime_hours || 0),
      requested_check_in: r.requested_check_in,
      requested_check_out: r.requested_check_out,
      requested_break_minutes: Number(r.requested_break_minutes || 0),
      requested_lunch_deduction_minutes:
        r.requested_lunch_deduction_minutes !== null && r.requested_lunch_deduction_minutes !== undefined
          ? Number(r.requested_lunch_deduction_minutes)
          : null,
      reason: r.reason,
      status: r.status as CorrectionStatus,
      manager_note: r.manager_note ?? null,
      reviewed_by: r.reviewed_by ?? null,
      reviewer_name: r.reviewer_name ?? null,
      reviewed_at: toIso(r.reviewed_at),
      request_id: r.request_id ?? null,
      created_at: toIso(r.created_at) || '',
      updated_at: toIso(r.updated_at) || '',
    };
  }

  private mapHistoryRow(r: any): TimesheetHistoryEntry {
    return {
      id: r.id,
      timesheet_id: r.timesheet_id,
      actor_id: r.actor_id ?? null,
      actor_name: r.actor_name,
      actor_role: r.actor_role,
      action: r.action,
      previous_status: r.previous_status ?? null,
      new_status: r.new_status,
      summary: r.summary,
      reason: r.reason ?? null,
      metadata: parseJsonSafe<Record<string, unknown>>(r.metadata),
      created_at: toIso(r.created_at) || '',
    };
  }

  private mapTimesheetRow(r: any): Timesheet {
    return {
      id: r.id,
      user_id: r.user_id,
      user_name: r.user_name ?? undefined,
      user_email: r.user_email ?? undefined,
      branch_id: r.branch_id ?? null,
      branch_name: r.branch_name ?? null,
      branch_timezone: r.branch_timezone || 'Europe/London',
      week_start: toPlainDate(r.week_start),
      week_end: toPlainDate(r.week_end),
      status: r.status as TimesheetStatus,
      total_planned_hours: Number(r.total_planned_hours || 0),
      total_actual_hours: Number(r.total_actual_hours || 0),
      total_regular_hours: Number(r.total_regular_hours || 0),
      total_overtime_hours: Number(r.total_overtime_hours || 0),
      total_break_minutes: Number(r.total_break_minutes || 0),
      total_lunch_deduction_minutes: Number(r.total_lunch_deduction_minutes || 0),
      total_leave_days: Number(r.total_leave_days || 0),
      system_checkout_count: Number(r.system_checkout_count || 0),
      missing_checkout_count: Number(r.missing_checkout_count || 0),
      pending_corrections_count:
        r.pending_corrections_count !== undefined ? Number(r.pending_corrections_count) : undefined,
      submitted_by: r.submitted_by ?? null,
      submitted_at: toIso(r.submitted_at),
      approved_by: r.approved_by ?? null,
      approved_by_name: r.approved_by_name ?? null,
      approved_at: toIso(r.approved_at),
      locked_by: r.locked_by ?? null,
      locked_by_name: r.locked_by_name ?? null,
      locked_at: toIso(r.locked_at),
      unlocked_by: r.unlocked_by ?? null,
      unlocked_at: toIso(r.unlocked_at),
      last_synced_at: toIso(r.last_synced_at),
      created_at: toIso(r.created_at) || '',
      updated_at: toIso(r.updated_at) || '',
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // EXTERNAL READ-ONLY QUERIES (LEAVE)
  // ──────────────────────────────────────────────────────────────────────────

  private async fetchApprovedLeaveForWeek(
    userId: string,
    weekStart: string,
    weekEnd: string
  ): Promise<
    Array<{
      id: string;
      start_date: string;
      end_date: string;
      is_half_day: boolean;
      half_day_period: string | null;
      leave_type: string;
      leave_type_name: string;
    }>
  > {
    try {
      const rows: any[] = await prisma.$queryRawUnsafe(
        `SELECT r.id, r.start_date, r.end_date, r.is_half_day, r.half_day_period,
                lt.\`key\` AS leave_type, lt.name AS leave_type_name
         FROM leave_requests r
         JOIN leave_types lt ON lt.id = r.leave_type_id
         WHERE r.user_id = ?
           AND r.status = 'approved'
           AND r.start_date <= ?
           AND r.end_date >= ?`,
        userId,
        weekEnd,
        weekStart
      );
      return rows.map((r) => ({
        id: r.id,
        start_date: toPlainDate(r.start_date),
        end_date: toPlainDate(r.end_date),
        is_half_day: Boolean(r.is_half_day),
        half_day_period: r.half_day_period ?? null,
        leave_type: r.leave_type || 'leave',
        leave_type_name: r.leave_type_name || 'Leave',
      }));
    } catch {
      // Leave plugin may be disabled or tables not created yet
      return [];
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // TOTALS RECALCULATION
  // ──────────────────────────────────────────────────────────────────────────

  private async recalculateTimesheetTotals(timesheetId: string): Promise<void> {
    const dayRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM timesheet_days WHERE timesheet_id = ?`,
      timesheetId
    );

    let totalPlanned = 0;
    let totalActual = 0;
    let totalRegular = 0;
    let totalOvertime = 0;
    let totalBreak = 0;
    let totalLunch = 0;
    let systemCheckoutCount = 0;
    let missingCheckoutCount = 0;
    const leaveDateCredits = new Map<string, number>();

    for (const d of dayRows) {
      totalPlanned += Number(d.planned_hours || 0);
      totalActual += Number(d.actual_hours || 0);
      totalRegular += Number(d.regular_hours || 0);
      totalOvertime += Number(d.overtime_hours || 0);
      totalBreak += Number(d.break_minutes || 0);
      totalLunch += Number(d.lunch_deduction_minutes || 0);
      if (d.is_system_generated_checkout) systemCheckoutCount++;
      if (d.is_missing_checkout) missingCheckoutCount++;
      if (d.is_leave_day) {
        const credit = d.leave_is_half_day ? 0.5 : 1.0;
        const wd = toPlainDate(d.work_date);
        leaveDateCredits.set(wd, Math.max(leaveDateCredits.get(wd) || 0, credit));
      }
    }

    let totalLeaveDays = 0;
    for (const credit of leaveDateCredits.values()) {
      totalLeaveDays += credit;
    }

    await prisma.$executeRawUnsafe(
      `UPDATE timesheets SET
        total_planned_hours = ?,
        total_actual_hours = ?,
        total_regular_hours = ?,
        total_overtime_hours = ?,
        total_break_minutes = ?,
        total_lunch_deduction_minutes = ?,
        total_leave_days = ?,
        system_checkout_count = ?,
        missing_checkout_count = ?,
        updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      Number(totalPlanned.toFixed(2)),
      Number(totalActual.toFixed(2)),
      Number(totalRegular.toFixed(2)),
      Number(totalOvertime.toFixed(2)),
      totalBreak,
      totalLunch,
      Number(totalLeaveDays.toFixed(1)),
      systemCheckoutCount,
      missingCheckoutCount,
      timesheetId
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // BUILD / SYNC WEEKLY TIMESHEET FROM REAL ATTENDANCE
  // ──────────────────────────────────────────────────────────────────────────

  async buildOrSyncTimesheetForUser(
    userId: string,
    weekStartInput?: string,
    actor?: ActorContext
  ): Promise<Timesheet> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        branch_id: true,
        branch: { select: { id: true, name: true, timezone: true } },
      },
    });
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'Employee not found', 404);
    }

    const branchTimezone = resolveTimezone(user.branch?.timezone);
    const { weekStart, weekEnd, dates } = getWeekRange(weekStartInput, branchTimezone);

    // Check existing timesheet
    const existingRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM timesheets WHERE user_id = ? AND week_start = ?`,
      userId,
      weekStart
    );

    let timesheetId: string;
    let isNew = false;

    if (existingRows.length > 0) {
      const existing = existingRows[0];
      timesheetId = existing.id;
      if (existing.status !== 'open') {
        // Frozen statuses (submitted, approved, locked) are never overwritten by auto-sync
        return this.hydrateTimesheet(timesheetId);
      }
    } else {
      isNew = true;
      timesheetId = crypto.randomUUID();
      await prisma.$executeRawUnsafe(
        `INSERT INTO timesheets (
          id, user_id, branch_id, branch_timezone, week_start, week_end, status, last_synced_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'open', UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        timesheetId,
        user.id,
        user.branch_id || null,
        branchTimezone,
        weekStart,
        weekEnd
      );
    }

    // Preserve any existing approved-corrected day rows
    const existingDayRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM timesheet_days WHERE timesheet_id = ?`,
      timesheetId
    );
    const correctedByKey = new Map<string, any>();
    for (const d of existingDayRows) {
      if (d.is_corrected) {
        const key = `${toPlainDate(d.work_date)}::${d.shift_id || 'NONE'}`;
        correctedByKey.set(key, d);
      }
    }

    // Fetch real shift assignments, attendance records, and approved leave for the week
    const windowStartUtc = new Date(Date.parse(`${addDaysPlainDate(weekStart, -1)}T00:00:00.000Z`));
    const windowEndUtc = new Date(Date.parse(`${addDaysPlainDate(weekEnd, 2)}T23:59:59.999Z`));

    const [assignments, attendances, leaves] = await Promise.all([
      prisma.shiftAssignment.findMany({
        where: {
          user_id: userId,
          shift: { deleted_at: null },
          start_date: { lte: new Date(`${weekEnd}T23:59:59.999Z`) },
          OR: [{ end_date: null }, { end_date: { gte: new Date(`${weekStart}T00:00:00.000Z`) } }],
        },
        include: {
          shift: {
            include: {
              branch: { select: { id: true, name: true, timezone: true } },
            },
          },
        },
      }),
      prisma.attendance.findMany({
        where: {
          user_id: userId,
          OR: [
            { check_in_at: { gte: windowStartUtc, lte: windowEndUtc } },
            { device_time: { gte: windowStartUtc, lte: windowEndUtc } },
            { server_time: { gte: windowStartUtc, lte: windowEndUtc } },
          ],
        },
        include: {
          shift: {
            include: {
              branch: { select: { id: true, name: true, timezone: true } },
            },
          },
        },
        orderBy: { created_at: 'asc' },
      }),
      this.fetchApprovedLeaveForWeek(userId, weekStart, weekEnd),
    ]);

    // Group attendance records by branch-local plain YYYY-MM-DD
    const attendanceByDate = new Map<string, any[]>();
    for (const att of attendances) {
      const tz = resolveTimezone(att.shift?.branch?.timezone || branchTimezone);
      const refInstant = att.check_in_at || att.device_time || att.server_time;
      const localDate = getLocalPartsInTimezone(refInstant, tz).date;
      if (localDate < weekStart || localDate > weekEnd) continue;
      if (!attendanceByDate.has(localDate)) attendanceByDate.set(localDate, []);
      attendanceByDate.get(localDate)!.push(att);
    }

    // Map approved leave per plain YYYY-MM-DD
    const leaveByDate = new Map<string, (typeof leaves)[number]>();
    for (const lv of leaves) {
      for (const dStr of dates) {
        if (dStr >= lv.start_date && dStr <= lv.end_date) {
          leaveByDate.set(dStr, lv);
        }
      }
    }

    // Build day entries
    const newDayEntries: Array<Omit<TimesheetDay, 'id' | 'timesheet_id'> & { preserveId?: string }> = [];

    for (const workDate of dates) {
      const dow = getDayOfWeekPlainDate(workDate);
      const dayLeave = leaveByDate.get(workDate) || null;
      const dayAttendances = [...(attendanceByDate.get(workDate) || [])];

      // Find scheduled shift assignments for this date
      const scheduledShifts: any[] = [];
      for (const a of assignments) {
        const aStart = toPlainDate(a.start_date);
        const aEnd = a.end_date ? toPlainDate(a.end_date) : null;
        if (workDate < aStart) continue;
        if (aEnd && workDate > aEnd) continue;

        const excluded = Array.isArray(a.excluded_dates) ? (a.excluded_dates as string[]) : [];
        if (excluded.includes(workDate)) continue;

        const daysOfWeek =
          Array.isArray(a.days_of_week) && a.days_of_week.length > 0
            ? (a.days_of_week as number[])
            : null;
        if (daysOfWeek && !daysOfWeek.includes(dow)) continue;

        scheduledShifts.push(a.shift);
      }

      const matchedPairs: Array<{ shift: any | null; attendance: any | null }> = [];
      const usedAttIds = new Set<string>();

      for (const sh of scheduledShifts) {
        const attIdx = dayAttendances.findIndex(
          (att) => att.shift_id === sh.id && !usedAttIds.has(att.id)
        );
        if (attIdx >= 0) {
          usedAttIds.add(dayAttendances[attIdx].id);
          matchedPairs.push({ shift: sh, attendance: dayAttendances[attIdx] });
        } else {
          matchedPairs.push({ shift: sh, attendance: null });
        }
      }

      // Unscheduled / extra attendance records
      for (const att of dayAttendances) {
        if (!usedAttIds.has(att.id)) {
          matchedPairs.push({ shift: att.shift || null, attendance: att });
        }
      }

      // If neither shift nor attendance, create one placeholder day row (may carry leave info)
      if (matchedPairs.length === 0) {
        matchedPairs.push({ shift: null, attendance: null });
      }

      for (const pair of matchedPairs) {
        const sh = pair.shift;
        const att = pair.attendance;
        const rowTz = resolveTimezone(sh?.branch?.timezone || att?.shift?.branch?.timezone || branchTimezone);

        // Planned hours from shift in branch timezone (DST aware)
        let plannedHours = 0;
        if (sh) {
          const { grossMinutes } = computeShiftWindowInTimezone(
            workDate,
            sh.start_time,
            sh.end_time,
            rowTz
          );
          const plannedLunch =
            sh.lunch_deduction_minutes > 0 && grossMinutes > sh.lunch_deduction_minutes
              ? sh.lunch_deduction_minutes
              : 0;
          plannedHours = Number((Math.max(0, grossMinutes - plannedLunch) / 60).toFixed(2));
        }

        // Check if this specific day/shift was already corrected by an approved correction
        const correctedKey = `${workDate}::${sh?.id || 'NONE'}`;
        const fallbackKey = `${workDate}::NONE`;
        const preserved = correctedByKey.get(correctedKey) || (!sh ? correctedByKey.get(fallbackKey) : undefined);

        if (preserved) {
          newDayEntries.push({
            preserveId: preserved.id,
            work_date: workDate,
            shift_id: sh?.id || preserved.shift_id || null,
            shift_name: sh?.name || preserved.shift_name || null,
            shift_start_time: sh?.start_time || preserved.shift_start_time || null,
            shift_end_time: sh?.end_time || preserved.shift_end_time || null,
            planned_hours: plannedHours > 0 ? plannedHours : Number(preserved.planned_hours || 0),
            attendance_id: att?.id || preserved.attendance_id || null,
            attendance_status: att?.status || preserved.attendance_status || null,
            actual_check_in: preserved.actual_check_in ?? null,
            actual_check_out: preserved.actual_check_out ?? null,
            actual_check_in_utc: toIso(preserved.actual_check_in_utc),
            actual_check_out_utc: toIso(preserved.actual_check_out_utc),
            actual_hours: Number(preserved.actual_hours || 0),
            regular_hours: Number(preserved.regular_hours || 0),
            overtime_hours: Number(preserved.overtime_hours || 0),
            break_minutes: Number(preserved.break_minutes || 0),
            lunch_deduction_minutes: Number(preserved.lunch_deduction_minutes || 0),
            is_system_generated_checkout: Boolean(preserved.is_system_generated_checkout),
            is_missing_checkout: Boolean(preserved.is_missing_checkout),
            is_leave_day: Boolean(dayLeave),
            leave_request_id: dayLeave?.id ?? null,
            leave_type: dayLeave?.leave_type ?? null,
            leave_type_name: dayLeave?.leave_type_name ?? null,
            leave_is_half_day: dayLeave ? dayLeave.is_half_day : false,
            leave_half_day_period: dayLeave?.half_day_period ?? null,
            is_corrected: true,
            correction_id: preserved.correction_id ?? null,
            corrected_check_in: preserved.corrected_check_in ?? null,
            corrected_check_out: preserved.corrected_check_out ?? null,
            notes: preserved.notes ?? null,
          });
          continue;
        }

        // Derive actuals from real attendance record
        let actualCheckIn: string | null = null;
        let actualCheckOut: string | null = null;
        let actualCheckInUtc: string | null = null;
        let actualCheckOutUtc: string | null = null;
        let actualHours = 0;
        let regularHours = 0;
        let overtimeHours = 0;
        let lunchDeductionMinutes = 0;
        let breakMinutes = 0;
        let isSystemGeneratedCheckout = false;
        let isMissingCheckout = false;
        let attendanceStatus: string | null = att?.status ?? null;
        let notes: string | null = att?.notes ?? null;

        if (att) {
          breakMinutes = Number(att.break_minutes || 0);
          lunchDeductionMinutes = Number(att.lunch_deduction || 0);
          if (att.check_in_at) {
            actualCheckInUtc = toIso(att.check_in_at);
            actualCheckIn = getLocalPartsInTimezone(new Date(att.check_in_at), rowTz).time;
          }
          if (att.check_out_at) {
            actualCheckOutUtc = toIso(att.check_out_at);
            actualCheckOut = getLocalPartsInTimezone(new Date(att.check_out_at), rowTz).time;
            isSystemGeneratedCheckout = Boolean(att.system_generated);

            if (att.hours_worked !== null && att.hours_worked !== undefined) {
              actualHours = Number(att.hours_worked);
              overtimeHours = Number(att.overtime_hours || 0);
              lunchDeductionMinutes = Number(att.lunch_deduction || 0);
              breakMinutes = Number(att.break_minutes || 0);
              regularHours = Number(Math.max(0, actualHours - overtimeHours).toFixed(2));
            } else if (actualCheckIn && actualCheckOut) {
              const calc = computeWorkedHoursForDay({
                workDate,
                checkInTime: actualCheckIn,
                checkOutTime: actualCheckOut,
                timeZone: rowTz,
                shift: sh
                  ? {
                      start_time: sh.start_time,
                      end_time: sh.end_time,
                      lunch_deduction_minutes: sh.lunch_deduction_minutes,
                      overtime_enabled: sh.overtime_enabled,
                      overtime_limit_hours: sh.overtime_limit_hours,
                    }
                  : null,
                breakMinutes: Number(att.break_minutes || 0),
                lunchDeductionOverride: att.lunch_deduction ?? null,
              });
              actualHours = calc.actualHours;
              regularHours = calc.regularHours;
              overtimeHours = calc.overtimeHours;
              breakMinutes = calc.breakMinutes;
              lunchDeductionMinutes = calc.lunchDeductionMinutes;
            }
          } else if (att.check_in_at && !att.check_out_at && att.status !== 'absent') {
            isMissingCheckout = true;
          }
        }

        newDayEntries.push({
          work_date: workDate,
          shift_id: sh?.id ?? att?.shift_id ?? null,
          shift_name: sh?.name ?? att?.shift?.name ?? null,
          shift_start_time: sh?.start_time ?? att?.shift?.start_time ?? null,
          shift_end_time: sh?.end_time ?? att?.shift?.end_time ?? null,
          planned_hours: plannedHours,
          attendance_id: att?.id ?? null,
          attendance_status: attendanceStatus,
          actual_check_in: actualCheckIn,
          actual_check_out: actualCheckOut,
          actual_check_in_utc: actualCheckInUtc,
          actual_check_out_utc: actualCheckOutUtc,
          actual_hours: actualHours,
          regular_hours: regularHours,
          overtime_hours: overtimeHours,
          break_minutes: breakMinutes,
          lunch_deduction_minutes: lunchDeductionMinutes,
          is_system_generated_checkout: isSystemGeneratedCheckout,
          is_missing_checkout: isMissingCheckout,
          is_leave_day: Boolean(dayLeave),
          leave_request_id: dayLeave?.id ?? null,
          leave_type: dayLeave?.leave_type ?? null,
          leave_type_name: dayLeave?.leave_type_name ?? null,
          leave_is_half_day: dayLeave ? dayLeave.is_half_day : false,
          leave_half_day_period: dayLeave?.half_day_period ?? null,
          is_corrected: false,
          correction_id: null,
          corrected_check_in: null,
          corrected_check_out: null,
          notes,
        });
      }
    }

    // Rewrite day rows atomically (preserving IDs of corrected rows so correction references stay valid)
    const preservedIds = newDayEntries.map((d) => d.preserveId).filter((id): id is string => Boolean(id));
    if (preservedIds.length > 0) {
      const placeholders = preservedIds.map(() => '?').join(',');
      await prisma.$executeRawUnsafe(
        `DELETE FROM timesheet_days WHERE timesheet_id = ? AND id NOT IN (${placeholders})`,
        timesheetId,
        ...preservedIds
      );
    } else {
      await prisma.$executeRawUnsafe(
        `DELETE FROM timesheet_days WHERE timesheet_id = ?`,
        timesheetId
      );
    }

    for (const d of newDayEntries) {
      if (d.preserveId) {
        await prisma.$executeRawUnsafe(
          `UPDATE timesheet_days SET
            planned_hours = ?, is_leave_day = ?, leave_request_id = ?,
            leave_type = ?, leave_type_name = ?, leave_is_half_day = ?, leave_half_day_period = ?,
            updated_at = UTC_TIMESTAMP()
           WHERE id = ?`,
          d.planned_hours,
          d.is_leave_day,
          d.leave_request_id,
          d.leave_type,
          d.leave_type_name,
          d.leave_is_half_day,
          d.leave_half_day_period,
          d.preserveId
        );
      } else {
        await prisma.$executeRawUnsafe(
          `INSERT INTO timesheet_days (
            id, timesheet_id, work_date, shift_id, shift_name, shift_start_time, shift_end_time,
            planned_hours, attendance_id, attendance_status, actual_check_in, actual_check_out,
            actual_check_in_utc, actual_check_out_utc, actual_hours, regular_hours, overtime_hours,
            break_minutes, lunch_deduction_minutes, is_system_generated_checkout, is_missing_checkout,
            is_leave_day, leave_request_id, leave_type, leave_type_name, leave_is_half_day,
            leave_half_day_period, is_corrected, correction_id, corrected_check_in, corrected_check_out,
            notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, NULL, NULL, NULL, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
          crypto.randomUUID(),
          timesheetId,
          d.work_date,
          d.shift_id,
          d.shift_name,
          d.shift_start_time,
          d.shift_end_time,
          d.planned_hours,
          d.attendance_id,
          d.attendance_status,
          d.actual_check_in,
          d.actual_check_out,
          d.actual_check_in_utc ? new Date(d.actual_check_in_utc) : null,
          d.actual_check_out_utc ? new Date(d.actual_check_out_utc) : null,
          d.actual_hours,
          d.regular_hours,
          d.overtime_hours,
          d.break_minutes,
          d.lunch_deduction_minutes,
          d.is_system_generated_checkout,
          d.is_missing_checkout,
          d.is_leave_day,
          d.leave_request_id,
          d.leave_type,
          d.leave_type_name,
          d.leave_is_half_day,
          d.leave_half_day_period,
          d.notes
        );
      }
    }

    await prisma.$executeRawUnsafe(
      `UPDATE timesheets SET branch_id = ?, branch_timezone = ?, last_synced_at = UTC_TIMESTAMP() WHERE id = ?`,
      user.branch_id || null,
      branchTimezone,
      timesheetId
    );

    await this.recalculateTimesheetTotals(timesheetId);

    if (isNew) {
      const historyActor = actor || { id: user.id, name: user.name, role: 'system' };
      await this.appendHistory({
        timesheetId,
        actor: historyActor,
        action: 'GENERATED',
        previousStatus: null,
        newStatus: 'open',
        summary: `Weekly timesheet auto-generated for ${user.name} (${weekStart} to ${weekEnd}) from attendance & rota records.`,
        reason: 'Automatic weekly build',
        metadata: { week_start: weekStart, week_end: weekEnd, branch_timezone: branchTimezone },
      });
    }

    return this.hydrateTimesheet(timesheetId);
  }

  private async hydrateTimesheet(timesheetId: string): Promise<Timesheet> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT t.*, u.name AS user_name, u.email AS user_email,
              b.name AS branch_name,
              au.name AS approved_by_name,
              lu.name AS locked_by_name,
              (SELECT COUNT(*) FROM timesheet_corrections tc WHERE tc.timesheet_id = t.id AND tc.status = 'pending') AS pending_corrections_count
       FROM timesheets t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN branches b ON b.id = t.branch_id
       LEFT JOIN users au ON au.id = t.approved_by
       LEFT JOIN users lu ON lu.id = t.locked_by
       WHERE t.id = ?`,
      timesheetId
    );
    if (rows.length === 0) {
      throw new AppError('TIMESHEET_NOT_FOUND', 'Timesheet not found', 404);
    }

    const ts = this.mapTimesheetRow(rows[0]);

    const [dayRows, correctionRows, historyRows] = await Promise.all([
      prisma.$queryRawUnsafe<any[]>(
        `SELECT * FROM timesheet_days WHERE timesheet_id = ? ORDER BY work_date ASC, shift_start_time ASC`,
        timesheetId
      ),
      prisma.$queryRawUnsafe<any[]>(
        `SELECT tc.*, u.name AS user_name, u.email AS user_email, b.name AS branch_name,
                ru.name AS reviewer_name
         FROM timesheet_corrections tc
         JOIN users u ON u.id = tc.user_id
         LEFT JOIN branches b ON b.id = tc.branch_id
         LEFT JOIN users ru ON ru.id = tc.reviewed_by
         WHERE tc.timesheet_id = ?
         ORDER BY tc.created_at DESC`,
        timesheetId
      ),
      prisma.$queryRawUnsafe<any[]>(
        `SELECT * FROM timesheet_history WHERE timesheet_id = ? ORDER BY created_at DESC`,
        timesheetId
      ),
    ]);

    ts.days = dayRows.map((d) => this.mapDayRow(d));
    ts.corrections = correctionRows.map((c) => this.mapCorrectionRow(c));
    ts.history = historyRows.map((h) => this.mapHistoryRow(h));

    return ts;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // GUARD & MANAGER QUERIES
  // ──────────────────────────────────────────────────────────────────────────

  async getMyTimesheet(actor: ActorContext, weekStart?: string): Promise<Timesheet> {
    return this.buildOrSyncTimesheetForUser(actor.id, weekStart, actor);
  }

  async listTimesheets(
    manager: ActorContext,
    query: ListTimesheetsQuery
  ): Promise<{
    week_start: string;
    week_end: string;
    timesheets: Timesheet[];
    summary: {
      total_count: number;
      open_count: number;
      submitted_count: number;
      approved_count: number;
      locked_count: number;
      total_planned_hours: number;
      total_actual_hours: number;
      total_overtime_hours: number;
      total_leave_days: number;
      total_missing_checkouts: number;
      total_system_checkouts: number;
    };
  }> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Manager permissions required', 403);
    }

    const effectiveBranchId =
      manager.role !== 'admin' && manager.branch_id ? manager.branch_id : query.branch_id;

    let branchTz = 'Europe/London';
    if (effectiveBranchId) {
      const b = await prisma.branch.findUnique({
        where: { id: effectiveBranchId },
        select: { timezone: true },
      });
      if (b?.timezone) branchTz = resolveTimezone(b.timezone);
    }

    const { weekStart, weekEnd } = getWeekRange(query.week_start, branchTz);

    // Sync open timesheets for active employees matching filters
    const empWhere: any = {
      status: 'active',
      role: { not: 'admin' },
    };
    if (effectiveBranchId) empWhere.branch_id = effectiveBranchId;
    if (query.user_id) empWhere.id = query.user_id;

    const employees = await prisma.user.findMany({
      where: empWhere,
      select: { id: true },
      orderBy: { name: 'asc' },
    });

    for (const emp of employees) {
      await this.buildOrSyncTimesheetForUser(emp.id, weekStart, manager);
    }

    const conditions: string[] = ['t.week_start = ?'];
    const params: any[] = [weekStart];

    if (effectiveBranchId) {
      conditions.push('t.branch_id = ?');
      params.push(effectiveBranchId);
    }
    if (query.user_id) {
      conditions.push('t.user_id = ?');
      params.push(query.user_id);
    }
    if (query.status && query.status !== 'all') {
      conditions.push('t.status = ?');
      params.push(query.status);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT t.*, u.name AS user_name, u.email AS user_email,
              b.name AS branch_name,
              au.name AS approved_by_name,
              lu.name AS locked_by_name,
              (SELECT COUNT(*) FROM timesheet_corrections tc WHERE tc.timesheet_id = t.id AND tc.status = 'pending') AS pending_corrections_count
       FROM timesheets t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN branches b ON b.id = t.branch_id
       LEFT JOIN users au ON au.id = t.approved_by
       LEFT JOIN users lu ON lu.id = t.locked_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY u.name ASC`,
      ...params
    );

    const timesheets = await Promise.all(rows.map((r) => this.hydrateTimesheet(r.id)));

    const summary = {
      total_count: timesheets.length,
      open_count: timesheets.filter((t) => t.status === 'open').length,
      submitted_count: timesheets.filter((t) => t.status === 'submitted').length,
      approved_count: timesheets.filter((t) => t.status === 'approved').length,
      locked_count: timesheets.filter((t) => t.status === 'locked').length,
      total_planned_hours: Number(
        timesheets.reduce((s, t) => s + t.total_planned_hours, 0).toFixed(2)
      ),
      total_actual_hours: Number(
        timesheets.reduce((s, t) => s + t.total_actual_hours, 0).toFixed(2)
      ),
      total_overtime_hours: Number(
        timesheets.reduce((s, t) => s + t.total_overtime_hours, 0).toFixed(2)
      ),
      total_leave_days: Number(timesheets.reduce((s, t) => s + t.total_leave_days, 0).toFixed(1)),
      total_missing_checkouts: timesheets.reduce((s, t) => s + t.missing_checkout_count, 0),
      total_system_checkouts: timesheets.reduce((s, t) => s + t.system_checkout_count, 0),
    };

    return {
      week_start: weekStart,
      week_end: weekEnd,
      timesheets,
      summary,
    };
  }

  private assertCanAccessTimesheet(actor: ActorContext, ts: Timesheet): void {
    if (actor.role === 'admin') return;
    if (isManagerActor(actor)) {
      if (actor.branch_id && ts.branch_id && actor.branch_id !== ts.branch_id) {
        throw new AppError(
          'BRANCH_ACCESS_DENIED',
          'You do not have permission to access timesheets outside your assigned branch',
          403
        );
      }
      return;
    }
    if (ts.user_id !== actor.id) {
      throw new AppError('FORBIDDEN', 'You can only access your own timesheets', 403);
    }
  }

  async getTimesheetById(actor: ActorContext, id: string): Promise<Timesheet> {
    const ts = await this.hydrateTimesheet(id);
    this.assertCanAccessTimesheet(actor, ts);
    return ts;
  }

  async getTimesheetHistory(actor: ActorContext, id: string): Promise<TimesheetHistoryEntry[]> {
    const ts = await this.hydrateTimesheet(id);
    this.assertCanAccessTimesheet(actor, ts);
    return ts.history || [];
  }

  // ──────────────────────────────────────────────────────────────────────────
  // LIFECYCLE TRANSITIONS: SUBMIT, APPROVE, BULK APPROVE, LOCK, UNLOCK
  // ──────────────────────────────────────────────────────────────────────────

  async submitMyTimesheet(
    actor: ActorContext,
    weekStart?: string,
    input: SubmitTimesheetInput = {}
  ): Promise<Timesheet> {
    const cached = await this.checkIdempotency<Timesheet>(input.request_id);
    if (cached) return cached;

    const ts = await this.buildOrSyncTimesheetForUser(actor.id, weekStart, actor);
    return this.submitTimesheet(actor, ts.id, input);
  }

  async submitTimesheet(
    actor: ActorContext,
    id: string,
    input: SubmitTimesheetInput = {}
  ): Promise<Timesheet> {
    const cached = await this.checkIdempotency<Timesheet>(input.request_id);
    if (cached) return cached;

    let ts = await this.hydrateTimesheet(id);
    this.assertCanAccessTimesheet(actor, ts);

    if (ts.status === 'locked') {
      throw new AppError('TIMESHEET_LOCKED', 'Locked timesheets cannot be modified', 409);
    }
    if (ts.status !== 'open') {
      throw new AppError(
        'INVALID_STATUS',
        `Only 'open' timesheets can be submitted (current status: '${ts.status}')`,
        400
      );
    }

    // Re-sync right before submitting so latest attendance is captured
    ts = await this.buildOrSyncTimesheetForUser(ts.user_id, ts.week_start, actor);

    await prisma.$executeRawUnsafe(
      `UPDATE timesheets SET status = 'submitted', submitted_by = ?, submitted_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      actor.id,
      id
    );

    await this.appendHistory({
      timesheetId: id,
      actor,
      action: 'SUBMITTED',
      previousStatus: 'open',
      newStatus: 'submitted',
      summary: `Timesheet submitted by ${actor.name} (${ts.total_actual_hours.toFixed(2)}h actual, ${ts.total_overtime_hours.toFixed(2)}h overtime).`,
      reason: input.note || 'Submitted for manager review',
      metadata: {
        total_planned_hours: ts.total_planned_hours,
        total_actual_hours: ts.total_actual_hours,
        total_overtime_hours: ts.total_overtime_hours,
      },
      requestId: input.request_id || null,
    });

    await recordAuditLog({
      userId: actor.id,
      action: 'TIMESHEET_SUBMITTED',
      entity: 'timesheets',
      entityId: id,
      details: { week_start: ts.week_start, week_end: ts.week_end },
    });

    const updated = await this.hydrateTimesheet(id);
    await this.saveIdempotency(input.request_id, 'SUBMIT', id, updated);
    return updated;
  }

  async approveTimesheet(
    manager: ActorContext,
    id: string,
    input: ApproveTimesheetInput = {}
  ): Promise<Timesheet> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Only managers can approve timesheets', 403);
    }

    const cached = await this.checkIdempotency<Timesheet>(input.request_id);
    if (cached) return cached;

    let ts = await this.hydrateTimesheet(id);
    this.assertCanAccessTimesheet(manager, ts);

    if (ts.status === 'locked') {
      throw new AppError('TIMESHEET_LOCKED', 'Locked timesheets cannot be modified', 409);
    }
    if (ts.status === 'approved') {
      throw new AppError('ALREADY_APPROVED', 'Timesheet is already approved', 400);
    }

    const pendingCount = Number(ts.pending_corrections_count || 0);
    if (pendingCount > 0) {
      throw new AppError(
        'PENDING_CORRECTIONS_EXIST',
        `Cannot approve timesheet while ${pendingCount} ${pendingCount === 1 ? 'correction request is' : 'correction requests are'} pending.`,
        409
      );
    }

    if (ts.status === 'open') {
      ts = await this.buildOrSyncTimesheetForUser(ts.user_id, ts.week_start, manager);
    }

    const prevStatus = ts.status;

    await prisma.$executeRawUnsafe(
      `UPDATE timesheets SET status = 'approved', approved_by = ?, approved_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      manager.id,
      id
    );

    await this.appendHistory({
      timesheetId: id,
      actor: manager,
      action: 'APPROVED',
      previousStatus: prevStatus,
      newStatus: 'approved',
      summary: `Timesheet approved by ${manager.name} (${ts.total_actual_hours.toFixed(2)}h actual, ${ts.total_overtime_hours.toFixed(2)}h overtime, ${ts.total_leave_days.toFixed(1)}d leave).`,
      reason: input.note || 'Approved by manager',
      metadata: {
        total_actual_hours: ts.total_actual_hours,
        total_overtime_hours: ts.total_overtime_hours,
        missing_checkout_count: ts.missing_checkout_count,
      },
      requestId: input.request_id || null,
    });

    await recordAuditLog({
      userId: manager.id,
      action: 'TIMESHEET_APPROVED',
      entity: 'timesheets',
      entityId: id,
      details: { employee_id: ts.user_id, week_start: ts.week_start, note: input.note || null },
    });

    const updated = await this.hydrateTimesheet(id);
    await this.saveIdempotency(input.request_id, 'APPROVE', id, updated);
    return updated;
  }

  async bulkApproveBranchWeek(
    manager: ActorContext,
    input: BulkApproveTimesheetsInput
  ): Promise<{
    branch_id: string;
    week_start: string;
    week_end: string;
    approved_count: number;
    skipped_count: number;
    approved_ids: string[];
    skipped: Array<{ timesheet_id: string; user_id: string; user_name: string; reason: string }>;
  }> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Only managers can bulk approve timesheets', 403);
    }

    if (manager.role !== 'admin' && manager.branch_id && manager.branch_id !== input.branch_id) {
      throw new AppError(
        'BRANCH_ACCESS_DENIED',
        'You do not have permission to bulk approve timesheets for another branch',
        403
      );
    }

    const cached = await this.checkIdempotency<any>(input.request_id);
    if (cached) return cached;

    const branch = await prisma.branch.findUnique({
      where: { id: input.branch_id },
      select: { id: true, name: true, timezone: true },
    });
    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', `Branch '${input.branch_id}' not found`, 404);
    }

    const { weekStart, weekEnd } = getWeekRange(input.week_start, resolveTimezone(branch.timezone));

    // Ensure all active employees in the branch have synced timesheets for this week
    const employees = await prisma.user.findMany({
      where: { branch_id: input.branch_id, status: 'active', role: { not: 'admin' } },
      select: { id: true },
    });

    for (const emp of employees) {
      await this.buildOrSyncTimesheetForUser(emp.id, weekStart, manager);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT t.*, u.name AS user_name,
              (SELECT COUNT(*) FROM timesheet_corrections tc WHERE tc.timesheet_id = t.id AND tc.status = 'pending') AS pending_corrections_count
       FROM timesheets t
       JOIN users u ON u.id = t.user_id
       WHERE t.branch_id = ? AND t.week_start = ?`,
      input.branch_id,
      weekStart
    );

    const approvedIds: string[] = [];
    const skipped: Array<{ timesheet_id: string; user_id: string; user_name: string; reason: string }> = [];

    for (const r of rows) {
      if (r.status === 'locked' || r.status === 'approved') {
        skipped.push({
          timesheet_id: r.id,
          user_id: r.user_id,
          user_name: r.user_name,
          reason: `Already ${r.status}`,
        });
        continue;
      }

      if (Number(r.pending_corrections_count || 0) > 0) {
        skipped.push({
          timesheet_id: r.id,
          user_id: r.user_id,
          user_name: r.user_name,
          reason: 'Has pending correction requests',
        });
        continue;
      }

      const prevStatus = r.status;
      await prisma.$executeRawUnsafe(
        `UPDATE timesheets SET status = 'approved', approved_by = ?, approved_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
         WHERE id = ?`,
        manager.id,
        r.id
      );

      await this.appendHistory({
        timesheetId: r.id,
        actor: manager,
        action: 'BULK_APPROVED',
        previousStatus: prevStatus,
        newStatus: 'approved',
        summary: `Timesheet bulk-approved for branch '${branch.name}' week ${weekStart} by ${manager.name}.`,
        reason: input.note || 'Bulk branch week approval',
        metadata: { branch_id: branch.id, week_start: weekStart },
      });

      approvedIds.push(r.id);
    }

    await recordAuditLog({
      userId: manager.id,
      action: 'TIMESHEET_BULK_APPROVED',
      entity: 'timesheets',
      entityId: input.branch_id,
      details: {
        branch_id: input.branch_id,
        week_start: weekStart,
        approved_count: approvedIds.length,
        skipped_count: skipped.length,
      },
    });

    const result = {
      branch_id: input.branch_id,
      week_start: weekStart,
      week_end: weekEnd,
      approved_count: approvedIds.length,
      skipped_count: skipped.length,
      approved_ids: approvedIds,
      skipped,
    };

    await this.saveIdempotency(input.request_id, 'BULK_APPROVE', input.branch_id, result);
    return result;
  }

  async lockTimesheet(
    manager: ActorContext,
    id: string,
    input: LockTimesheetInput = {}
  ): Promise<Timesheet> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Only managers can lock timesheets', 403);
    }

    const cached = await this.checkIdempotency<Timesheet>(input.request_id);
    if (cached) return cached;

    const ts = await this.hydrateTimesheet(id);
    this.assertCanAccessTimesheet(manager, ts);

    if (ts.status === 'locked') {
      throw new AppError('TIMESHEET_LOCKED', 'Timesheet is already locked', 409);
    }
    if (ts.status !== 'approved') {
      throw new AppError(
        'MUST_BE_APPROVED_BEFORE_LOCK',
        `Timesheet must be approved before it can be locked (current status: '${ts.status}')`,
        400
      );
    }

    await prisma.$executeRawUnsafe(
      `UPDATE timesheets SET status = 'locked', locked_by = ?, locked_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      manager.id,
      id
    );

    await this.appendHistory({
      timesheetId: id,
      actor: manager,
      action: 'LOCKED',
      previousStatus: 'approved',
      newStatus: 'locked',
      summary: `Timesheet locked by ${manager.name}. Further modifications are blocked until unlocked.`,
      reason: input.note || 'Locked after approval',
      metadata: {
        total_actual_hours: ts.total_actual_hours,
        total_overtime_hours: ts.total_overtime_hours,
      },
      requestId: input.request_id || null,
    });

    await recordAuditLog({
      userId: manager.id,
      action: 'TIMESHEET_LOCKED',
      entity: 'timesheets',
      entityId: id,
      details: { week_start: ts.week_start, note: input.note || null },
    });

    const updated = await this.hydrateTimesheet(id);
    await this.saveIdempotency(input.request_id, 'LOCK', id, updated);
    return updated;
  }

  async unlockTimesheet(
    manager: ActorContext,
    id: string,
    input: UnlockTimesheetInput
  ): Promise<Timesheet> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Only managers can unlock timesheets', 403);
    }

    const cached = await this.checkIdempotency<Timesheet>(input.request_id);
    if (cached) return cached;

    const ts = await this.hydrateTimesheet(id);
    this.assertCanAccessTimesheet(manager, ts);

    if (ts.status !== 'locked') {
      throw new AppError(
        'TIMESHEET_NOT_LOCKED',
        `Only locked timesheets can be unlocked (current status: '${ts.status}')`,
        400
      );
    }

    await prisma.$executeRawUnsafe(
      `UPDATE timesheets SET status = 'open', unlocked_by = ?, unlocked_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      manager.id,
      id
    );

    await this.appendHistory({
      timesheetId: id,
      actor: manager,
      action: 'UNLOCKED',
      previousStatus: 'locked',
      newStatus: 'open',
      summary: `Timesheet unlocked by ${manager.name} (returned to 'open' for review/corrections).`,
      reason: input.reason,
      metadata: { unlocked_from: 'locked', unlocked_to: 'open' },
      requestId: input.request_id || null,
    });

    await recordAuditLog({
      userId: manager.id,
      action: 'TIMESHEET_UNLOCKED',
      entity: 'timesheets',
      entityId: id,
      details: { week_start: ts.week_start, reason: input.reason },
    });

    const updated = await this.hydrateTimesheet(id);
    await this.saveIdempotency(input.request_id, 'UNLOCK', id, updated);
    return updated;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // CORRECTIONS WORKFLOW (NEVER EDITS ATTENDANCE TABLE)
  // ──────────────────────────────────────────────────────────────────────────

  async requestCorrection(
    user: ActorContext,
    input: CreateCorrectionInput
  ): Promise<TimesheetCorrection> {
    if (input.request_id) {
      const existingByReq: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM timesheet_corrections WHERE request_id = ?`,
        input.request_id
      );
      if (existingByReq.length > 0) {
        return this.getCorrectionById(existingByReq[0].id);
      }
    }

    // Ensure timesheet exists for that date's week
    let ts: Timesheet;
    if (input.timesheet_id) {
      ts = await this.hydrateTimesheet(input.timesheet_id);
      if (ts.user_id !== user.id) {
        throw new AppError('FORBIDDEN', 'You can only request corrections on your own timesheet', 403);
      }
    } else {
      ts = await this.buildOrSyncTimesheetForUser(user.id, input.date, user);
    }

    if (input.date < ts.week_start || input.date > ts.week_end) {
      throw new AppError(
        'DATE_OUTSIDE_TIMESHEET_WEEK',
        `Date ${input.date} does not fall within timesheet week ${ts.week_start} to ${ts.week_end}`,
        400
      );
    }

    if (ts.status === 'locked') {
      throw new AppError(
        'TIMESHEET_LOCKED',
        'Cannot request a correction because this timesheet is locked',
        409
      );
    }
    if (ts.status === 'approved') {
      throw new AppError(
        'TIMESHEET_ALREADY_APPROVED',
        'Cannot request a correction on an already approved timesheet',
        409
      );
    }

    // Locate matching timesheet day
    const days = ts.days || [];
    const targetDay = input.timesheet_day_id
      ? days.find((d) => d.id === input.timesheet_day_id)
      : days.find((d) => d.work_date === input.date);

    if (!targetDay) {
      throw new AppError('TIMESHEET_DAY_NOT_FOUND', `No day entry found for ${input.date}`, 404);
    }

    // Prevent duplicate pending correction for the same day
    const pendingRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM timesheet_corrections
       WHERE timesheet_id = ? AND work_date = ? AND (timesheet_day_id = ? OR timesheet_day_id IS NULL) AND status = 'pending'`,
      ts.id,
      input.date,
      targetDay.id
    );
    if (pendingRows.length > 0) {
      throw new AppError(
        'PENDING_CORRECTION_EXISTS',
        `A pending correction request already exists for ${input.date}`,
        409
      );
    }

    const reqCheckIn = normalizeToBranchTime(input.requested_check_in, ts.branch_timezone);
    const reqCheckOut = normalizeToBranchTime(input.requested_check_out, ts.branch_timezone);

    const origIn = targetDay.is_corrected ? targetDay.corrected_check_in : targetDay.actual_check_in;
    const origOut = targetDay.is_corrected ? targetDay.corrected_check_out : targetDay.actual_check_out;

    const correctionId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO timesheet_corrections (
        id, timesheet_id, timesheet_day_id, user_id, branch_id, work_date,
        original_check_in, original_check_out, original_actual_hours, original_overtime_hours,
        requested_check_in, requested_check_out, requested_break_minutes, requested_lunch_deduction_minutes,
        reason, status, request_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      correctionId,
      ts.id,
      targetDay.id,
      user.id,
      ts.branch_id,
      input.date,
      origIn,
      origOut,
      targetDay.actual_hours,
      targetDay.overtime_hours,
      reqCheckIn,
      reqCheckOut,
      input.requested_break_minutes ?? 0,
      input.requested_lunch_deduction_minutes ?? null,
      input.reason,
      input.request_id || null
    );

    await this.appendHistory({
      timesheetId: ts.id,
      actor: user,
      action: 'CORRECTION_REQUESTED',
      previousStatus: ts.status,
      newStatus: ts.status,
      summary: `${user.name} requested a correction for ${input.date}: ${origIn || '--:--'}–${origOut || '--:--'} → ${reqCheckIn}–${reqCheckOut} (${ts.branch_timezone}).`,
      reason: input.reason,
      metadata: {
        correction_id: correctionId,
        work_date: input.date,
        original_check_in: origIn,
        original_check_out: origOut,
        requested_check_in: reqCheckIn,
        requested_check_out: reqCheckOut,
      },
    });

    await recordAuditLog({
      userId: user.id,
      action: 'TIMESHEET_CORRECTION_REQUESTED',
      entity: 'timesheet_corrections',
      entityId: correctionId,
      details: { timesheet_id: ts.id, work_date: input.date, reason: input.reason },
    });

    return this.getCorrectionById(correctionId);
  }

  private async getCorrectionById(id: string): Promise<TimesheetCorrection> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT tc.*, u.name AS user_name, u.email AS user_email,
              b.name AS branch_name, t.week_start, t.week_end, t.status AS timesheet_status,
              ru.name AS reviewer_name
       FROM timesheet_corrections tc
       JOIN users u ON u.id = tc.user_id
       JOIN timesheets t ON t.id = tc.timesheet_id
       LEFT JOIN branches b ON b.id = tc.branch_id
       LEFT JOIN users ru ON ru.id = tc.reviewed_by
       WHERE tc.id = ?`,
      id
    );
    if (rows.length === 0) {
      throw new AppError('CORRECTION_NOT_FOUND', 'Timesheet correction request not found', 404);
    }
    return this.mapCorrectionRow(rows[0]);
  }

  async getMyCorrections(
    user: ActorContext,
    query: ListCorrectionsQuery
  ): Promise<{ corrections: TimesheetCorrection[]; total: number; page: number; limit: number }> {
    return this.queryCorrections({ ...query, user_id: user.id }, undefined);
  }

  async listCorrections(
    manager: ActorContext,
    query: ListCorrectionsQuery
  ): Promise<{ corrections: TimesheetCorrection[]; total: number; page: number; limit: number }> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Manager permissions required', 403);
    }
    const enforcedBranch =
      manager.role !== 'admin' && manager.branch_id ? manager.branch_id : query.branch_id;
    return this.queryCorrections({ ...query, branch_id: enforcedBranch }, enforcedBranch);
  }

  private async queryCorrections(
    query: ListCorrectionsQuery,
    _enforcedBranch?: string
  ): Promise<{ corrections: TimesheetCorrection[]; total: number; page: number; limit: number }> {
    const conditions: string[] = ['1=1'];
    const params: any[] = [];

    if (query.status && query.status !== 'all') {
      conditions.push('tc.status = ?');
      params.push(query.status);
    }
    if (query.branch_id) {
      conditions.push('tc.branch_id = ?');
      params.push(query.branch_id);
    }
    if (query.user_id) {
      conditions.push('tc.user_id = ?');
      params.push(query.user_id);
    }
    if (query.week_start) {
      const { weekStart } = getWeekRange(query.week_start);
      conditions.push('t.week_start = ?');
      params.push(weekStart);
    }

    const whereSql = conditions.join(' AND ');
    const countRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) AS cnt
       FROM timesheet_corrections tc
       JOIN timesheets t ON t.id = tc.timesheet_id
       WHERE ${whereSql}`,
      ...params
    );
    const total = Number(countRows[0]?.cnt || 0);

    const offset = (query.page - 1) * query.limit;
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT tc.*, u.name AS user_name, u.email AS user_email,
              b.name AS branch_name, t.week_start, t.week_end, t.status AS timesheet_status,
              ru.name AS reviewer_name
       FROM timesheet_corrections tc
       JOIN users u ON u.id = tc.user_id
       JOIN timesheets t ON t.id = tc.timesheet_id
       LEFT JOIN branches b ON b.id = tc.branch_id
       LEFT JOIN users ru ON ru.id = tc.reviewed_by
       WHERE ${whereSql}
       ORDER BY CASE WHEN tc.status = 'pending' THEN 0 ELSE 1 END, tc.created_at DESC
       LIMIT ? OFFSET ?`,
      ...params,
      query.limit,
      offset
    );

    return {
      corrections: rows.map((r) => this.mapCorrectionRow(r)),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async approveCorrection(
    manager: ActorContext,
    correctionId: string,
    input: ApproveCorrectionInput = {}
  ): Promise<TimesheetCorrection> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Only managers can approve corrections', 403);
    }

    const cached = await this.checkIdempotency<TimesheetCorrection>(input.request_id);
    if (cached) return cached;

    const correction = await this.getCorrectionById(correctionId);
    const ts = await this.hydrateTimesheet(correction.timesheet_id);
    this.assertCanAccessTimesheet(manager, ts);

    if (ts.status === 'locked') {
      throw new AppError(
        'TIMESHEET_LOCKED',
        'Cannot approve correction because the timesheet is locked',
        409
      );
    }
    if (correction.status !== 'pending') {
      throw new AppError(
        'INVALID_CORRECTION_STATUS',
        `Cannot approve correction with status '${correction.status}'`,
        400
      );
    }

    // Find target timesheet day (never modifies the attendance table)
    const targetDay =
      (correction.timesheet_day_id &&
        (ts.days || []).find((d) => d.id === correction.timesheet_day_id)) ||
      (ts.days || []).find((d) => d.work_date === correction.work_date);

    if (!targetDay) {
      throw new AppError('TIMESHEET_DAY_NOT_FOUND', 'Target timesheet day not found', 404);
    }

    let shiftRules: {
      start_time: string;
      end_time: string;
      lunch_deduction_minutes: number;
      overtime_enabled: boolean;
      overtime_limit_hours: number;
    } | null = null;

    if (targetDay.shift_id) {
      const sh = await prisma.shift.findUnique({
        where: { id: targetDay.shift_id },
        select: {
          start_time: true,
          end_time: true,
          lunch_deduction_minutes: true,
          overtime_enabled: true,
          overtime_limit_hours: true,
        },
      });
      if (sh) shiftRules = sh;
    }

    const calc = computeWorkedHoursForDay({
      workDate: correction.work_date,
      checkInTime: correction.requested_check_in,
      checkOutTime: correction.requested_check_out,
      timeZone: ts.branch_timezone,
      shift: shiftRules,
      breakMinutes: correction.requested_break_minutes,
      lunchDeductionOverride: correction.requested_lunch_deduction_minutes,
    });

    await prisma.$executeRawUnsafe(
      `UPDATE timesheet_days SET
        is_corrected = TRUE,
        correction_id = ?,
        corrected_check_in = ?,
        corrected_check_out = ?,
        is_missing_checkout = FALSE,
        actual_hours = ?,
        regular_hours = ?,
        overtime_hours = ?,
        break_minutes = ?,
        lunch_deduction_minutes = ?,
        notes = ?,
        updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      correction.id,
      correction.requested_check_in,
      correction.requested_check_out,
      calc.actualHours,
      calc.regularHours,
      calc.overtimeHours,
      calc.breakMinutes,
      calc.lunchDeductionMinutes,
      input.manager_note
        ? `Correction approved: ${input.manager_note}`
        : `Correction approved (${correction.requested_check_in}-${correction.requested_check_out})`,
      targetDay.id
    );

    await prisma.$executeRawUnsafe(
      `UPDATE timesheet_corrections SET
        status = 'approved',
        manager_note = ?,
        reviewed_by = ?,
        reviewed_at = UTC_TIMESTAMP(),
        updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      input.manager_note || null,
      manager.id,
      correction.id
    );

    await this.recalculateTimesheetTotals(ts.id);

    await this.appendHistory({
      timesheetId: ts.id,
      actor: manager,
      action: 'CORRECTION_APPROVED',
      previousStatus: ts.status,
      newStatus: ts.status,
      summary: `Correction approved for ${correction.work_date} by ${manager.name}: ${correction.original_actual_hours.toFixed(2)}h → ${calc.actualHours.toFixed(2)}h (${correction.requested_check_in}–${correction.requested_check_out} ${ts.branch_timezone}). Original attendance record untouched.`,
      reason: input.manager_note || correction.reason,
      metadata: {
        correction_id: correction.id,
        work_date: correction.work_date,
        old_actual_hours: correction.original_actual_hours,
        new_actual_hours: calc.actualHours,
        new_overtime_hours: calc.overtimeHours,
        attendance_record_edited: false,
      },
      requestId: input.request_id || null,
    });

    await recordAuditLog({
      userId: manager.id,
      action: 'TIMESHEET_CORRECTION_APPROVED',
      entity: 'timesheet_corrections',
      entityId: correction.id,
      details: {
        timesheet_id: ts.id,
        work_date: correction.work_date,
        new_actual_hours: calc.actualHours,
        manager_note: input.manager_note || null,
      },
    });

    const updated = await this.getCorrectionById(correction.id);
    await this.saveIdempotency(input.request_id, 'APPROVE_CORRECTION', correction.id, updated);
    return updated;
  }

  async rejectCorrection(
    manager: ActorContext,
    correctionId: string,
    input: RejectCorrectionInput
  ): Promise<TimesheetCorrection> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Only managers can reject corrections', 403);
    }

    const cached = await this.checkIdempotency<TimesheetCorrection>(input.request_id);
    if (cached) return cached;

    const correction = await this.getCorrectionById(correctionId);
    const ts = await this.hydrateTimesheet(correction.timesheet_id);
    this.assertCanAccessTimesheet(manager, ts);

    if (ts.status === 'locked') {
      throw new AppError(
        'TIMESHEET_LOCKED',
        'Cannot reject correction because the timesheet is locked',
        409
      );
    }
    if (correction.status !== 'pending') {
      throw new AppError(
        'INVALID_CORRECTION_STATUS',
        `Cannot reject correction with status '${correction.status}'`,
        400
      );
    }

    await prisma.$executeRawUnsafe(
      `UPDATE timesheet_corrections SET
        status = 'rejected',
        manager_note = ?,
        reviewed_by = ?,
        reviewed_at = UTC_TIMESTAMP(),
        updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      input.manager_note,
      manager.id,
      correction.id
    );

    await this.appendHistory({
      timesheetId: ts.id,
      actor: manager,
      action: 'CORRECTION_REJECTED',
      previousStatus: ts.status,
      newStatus: ts.status,
      summary: `Correction rejected for ${correction.work_date} by ${manager.name}.`,
      reason: input.manager_note,
      metadata: {
        correction_id: correction.id,
        work_date: correction.work_date,
      },
      requestId: input.request_id || null,
    });

    await recordAuditLog({
      userId: manager.id,
      action: 'TIMESHEET_CORRECTION_REJECTED',
      entity: 'timesheet_corrections',
      entityId: correction.id,
      details: {
        timesheet_id: ts.id,
        work_date: correction.work_date,
        manager_note: input.manager_note,
      },
    });

    const updated = await this.getCorrectionById(correction.id);
    await this.saveIdempotency(input.request_id, 'REJECT_CORRECTION', correction.id, updated);
    return updated;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // EXPORT APPROVED TIMESHEETS (CSV / EXCEL)
  // ──────────────────────────────────────────────────────────────────────────

  async exportApprovedTimesheets(
    manager: ActorContext,
    query: ExportTimesheetsQuery
  ): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
    if (!isManagerActor(manager)) {
      throw new AppError('FORBIDDEN', 'Only managers can export timesheets', 403);
    }

    const effectiveBranchId =
      manager.role !== 'admin' && manager.branch_id ? manager.branch_id : query.branch_id;

    let timesheets: Timesheet[] = [];

    if (query.timesheet_id) {
      const ts = await this.hydrateTimesheet(query.timesheet_id);
      this.assertCanAccessTimesheet(manager, ts);
      if (ts.status !== 'approved' && ts.status !== 'locked') {
        throw new AppError(
          'TIMESHEET_NOT_APPROVED',
          'Only approved or locked timesheets can be exported',
          400
        );
      }
      timesheets = [ts];
    } else {
      const conditions: string[] = [`t.status IN ('approved', 'locked')`];
      const params: any[] = [];

      if (query.week_start) {
        const { weekStart } = getWeekRange(query.week_start);
        conditions.push('t.week_start = ?');
        params.push(weekStart);
      }
      if (effectiveBranchId) {
        conditions.push('t.branch_id = ?');
        params.push(effectiveBranchId);
      }
      if (query.user_id) {
        conditions.push('t.user_id = ?');
        params.push(query.user_id);
      }

      const rows: any[] = await prisma.$queryRawUnsafe(
        `SELECT t.id FROM timesheets t
         JOIN users u ON u.id = t.user_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY t.week_start DESC, u.name ASC`,
        ...params
      );

      timesheets = await Promise.all(rows.map((r) => this.hydrateTimesheet(r.id)));
    }

    const weekLabel = query.week_start ? getWeekRange(query.week_start).weekStart : 'all-weeks';
    if (query.format === 'csv') {
      return {
        buffer: generateTimesheetsCsv(timesheets),
        contentType: 'text/csv; charset=utf-8',
        filename: `RSG-Timesheets-Approved-${weekLabel}.csv`,
      };
    }

    return {
      buffer: generateTimesheetsExcel(timesheets),
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename: `RSG-Timesheets-Approved-${weekLabel}.xlsx`,
    };
  }
}

export const timesheetsService = new TimesheetsService();
