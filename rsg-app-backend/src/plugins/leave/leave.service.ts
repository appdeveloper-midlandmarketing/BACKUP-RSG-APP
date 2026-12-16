import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { notifyPushEvent } from '../index';
import type {
  LeaveType,
  LeaveBalance,
  LeaveRequest,
  LeaveStatus,
  ClashingShiftInfo,
  LeaveCalendarEntry,
} from './types';
import type {
  CreateLeaveRequestInput,
  CreateManagerLeaveRequestInput,
  RejectLeaveRequestInput,
  ApproveLeaveRequestInput,
  ListLeaveRequestsQuery,
  CalendarQuery,
  UpdateLeaveBalanceInput,
  CreateLeaveTypeInput,
  UpdateLeaveTypeInput,
  ReplacementAssignmentInput,
  AvailableGuardsQuery,
} from './leave.validation';

// Helper: Get UTC YYYY-MM-DD from a Date object
function getUtcDateString(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Helper: Generate array of dates (YYYY-MM-DD) between start and end inclusive
function getDateRangeArray(startDateStr: string, endDateStr: string): string[] {
  const dates: string[] = [];
  const [sy, sm, sd] = startDateStr.split('-').map(Number);
  const [ey, em, ed] = endDateStr.split('-').map(Number);

  const cur = new Date(Date.UTC(sy, sm - 1, sd, 0, 0, 0));
  const end = new Date(Date.UTC(ey, em - 1, ed, 0, 0, 0));

  while (cur <= end) {
    dates.push(getUtcDateString(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

export class LeaveService {
  /**
   * Helper: Calculate leave days between start and end.
   */
  calculateDaysCount(startDateStr: string, endDateStr: string, isHalfDay?: boolean): number {
    if (startDateStr > endDateStr) {
      throw new AppError('INVALID_DATE_RANGE', 'Start date cannot be after end date', 400);
    }

    if (isHalfDay) {
      if (startDateStr !== endDateStr) {
        throw new AppError('INVALID_HALF_DAY', 'Half day leave must be requested for a single date', 400);
      }
      return 0.5;
    }

    const [sy, sm, sd] = startDateStr.split('-').map(Number);
    const [ey, em, ed] = endDateStr.split('-').map(Number);
    const start = new Date(Date.UTC(sy, sm - 1, sd));
    const end = new Date(Date.UTC(ey, em - 1, ed));

    const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return diffDays;
  }

  /**
   * Helper: Find clashing shift assignments for a user across a date range.
   */
  async findClashingShifts(userId: string, startDateStr: string, endDateStr: string): Promise<ClashingShiftInfo[]> {
    const dates = getDateRangeArray(startDateStr, endDateStr);
    const [sy, sm, sd] = startDateStr.split('-').map(Number);
    const [ey, em, ed] = endDateStr.split('-').map(Number);
    const startDateObj = new Date(Date.UTC(sy, sm - 1, sd, 0, 0, 0));
    const endDateObj = new Date(Date.UTC(ey, em - 1, ed, 23, 59, 59));

    const assignments: any[] = await prisma.shiftAssignment.findMany({
      where: {
        user_id: userId,
        shift: { deleted_at: null },
        start_date: { lte: endDateObj },
        OR: [{ end_date: null }, { end_date: { gte: startDateObj } }],
      },
      include: {
        shift: {
          include: {
            branch: { select: { id: true, name: true } },
          },
        },
      },
    });

    const clashes: ClashingShiftInfo[] = [];

    for (const a of assignments) {
      const excludedSet = new Set<string>(
        Array.isArray(a.excluded_dates) ? (a.excluded_dates as string[]) : []
      );
      const daysOfWeek: number[] | null =
        Array.isArray(a.days_of_week) && a.days_of_week.length > 0 ? (a.days_of_week as number[]) : null;

      for (const dStr of dates) {
        if (excludedSet.has(dStr)) continue;

        const [y, m, d] = dStr.split('-').map(Number);
        const dayDate = new Date(Date.UTC(y, m - 1, d));

        if (dayDate < a.start_date) continue;
        if (a.end_date && dayDate > a.end_date) continue;

        const dow = dayDate.getUTCDay();
        if (daysOfWeek && !daysOfWeek.includes(dow)) continue;

        clashes.push({
          assignment_id: a.id,
          shift_id: a.shift.id,
          shift_name: a.shift.name,
          branch_id: a.shift.branch.id,
          branch_name: a.shift.branch.name,
          start_time: a.shift.start_time,
          end_time: a.shift.end_time,
          date: dStr,
        });
      }
    }

    return clashes;
  }

  /**
   * Helper: Find active guards who do NOT have any shift assignment (and are not on approved leave) on a given date.
   */
  async getAvailableGuardsForDate(query: AvailableGuardsQuery): Promise<
    { id: string; name: string; email: string; branch_id: string | null; position: string | null }[]
  > {
    const [y, m, d] = query.date.split('-').map(Number);
    const dayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
    const dayEnd = new Date(Date.UTC(y, m - 1, d, 23, 59, 59));
    const dow = dayStart.getUTCDay();

    const userWhere: any = {
      status: 'active',
      role: { not: 'admin' },
    };
    if (query.branch_id) {
      userWhere.branch_id = query.branch_id;
    }
    if (query.exclude_user_id) {
      userWhere.id = { not: query.exclude_user_id };
    }

    const [activeGuards, assignments, approvedLeaves] = await Promise.all([
      prisma.user.findMany({
        where: userWhere,
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          email: true,
          branch_id: true,
          position: true,
        },
      }),
      prisma.shiftAssignment.findMany({
        where: {
          shift: { deleted_at: null },
          start_date: { lte: dayEnd },
          OR: [{ end_date: null }, { end_date: { gte: dayStart } }],
        },
        select: {
          user_id: true,
          excluded_dates: true,
          days_of_week: true,
        },
      }),
      prisma.$queryRawUnsafe<{ user_id: string }[]>(
        `SELECT user_id FROM leave_requests
         WHERE status = 'approved'
           AND start_date <= ?
           AND end_date >= ?`,
        query.date,
        query.date
      ),
    ]);

    const busyUserIds = new Set<string>();

    for (const a of assignments) {
      const excludedSet = new Set<string>(
        Array.isArray(a.excluded_dates) ? (a.excluded_dates as string[]) : []
      );
      if (excludedSet.has(query.date)) continue;

      const daysOfWeek: number[] | null =
        Array.isArray(a.days_of_week) && a.days_of_week.length > 0 ? (a.days_of_week as number[]) : null;
      if (daysOfWeek && !daysOfWeek.includes(dow)) continue;

      busyUserIds.add(a.user_id);
    }

    for (const lv of approvedLeaves) {
      busyUserIds.add(lv.user_id);
    }

    return activeGuards.filter((g) => !busyUserIds.has(g.id));
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 1. LEAVE TYPES & BALANCES
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * List active leave types with the current user's entitlement balances.
   */
  async getLeaveTypesWithUserBalance(userId: string, year?: number): Promise<any[]> {
    const targetYear = year || new Date().getFullYear();

    const types: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM leave_types WHERE is_active = TRUE ORDER BY sort_order ASC, name ASC`
    );

    const result = [];
    for (const t of types) {
      let balanceRow: any = null;
      const balances: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM leave_balances WHERE user_id = ? AND leave_type_id = ? AND year = ?`,
        userId,
        t.id,
        targetYear
      );

      if (balances.length > 0) {
        balanceRow = balances[0];
      } else if (t.needs_balance) {
        const newId = crypto.randomUUID();
        const defDays = Number(t.default_days_per_year || 0);
        await prisma.$executeRawUnsafe(
          `INSERT INTO leave_balances (id, user_id, leave_type_id, year, entitlement_days, used_days, pending_days)
           VALUES (?, ?, ?, ?, ?, 0.0, 0.0)`,
          newId,
          userId,
          t.id,
          targetYear,
          defDays
        );
        balanceRow = {
          id: newId,
          user_id: userId,
          leave_type_id: t.id,
          year: targetYear,
          entitlement_days: defDays,
          used_days: 0.0,
          pending_days: 0.0,
        };
      }

      const entitlement = Number(balanceRow?.entitlement_days || 0);
      const used = Number(balanceRow?.used_days || 0);
      const pending = Number(balanceRow?.pending_days || 0);
      const remaining = t.needs_balance ? Math.max(0, entitlement - used - pending) : 999;

      result.push({
        id: t.id,
        key: t.key,
        name: t.key,
        label: t.name,
        description: t.description,
        needs_balance: Boolean(t.needs_balance),
        attachment_allowed: Boolean(t.attachment_allowed),
        minimum_notice_days: Number(t.min_notice_days || 0),
        min_notice_days: Number(t.min_notice_days || 0),
        default_days_per_year: Number(t.default_days_per_year || 0),
        balance: {
          year: targetYear,
          entitlement_days: entitlement,
          used_days: used,
          pending_days: pending,
          remaining_days: remaining,
        },
      });
    }

    return result;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. APPLY & CREATE LEAVE REQUEST
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Guard applies for leave.
   */
  async createLeaveRequest(
    user: { id: string; name: string; role: string; branch_id?: string | null },
    input: CreateLeaveRequestInput,
    file?: Express.Multer.File
  ): Promise<LeaveRequest> {
    const types: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM leave_types WHERE (id = ? OR \`key\` = ? OR name = ?) AND is_active = TRUE`,
      input.leave_type_id,
      input.leave_type_id,
      input.leave_type_id
    );
    if (types.length === 0) {
      throw new AppError('INVALID_LEAVE_TYPE', 'Selected leave type is not active or does not exist', 400);
    }
    const leaveType = types[0];

    // Idempotency check
    if (input.request_id) {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM leave_requests WHERE request_id = ?`,
        input.request_id
      );
      if (existing.length > 0) {
        return this.getLeaveRequestById(user, existing[0].id);
      }
    }

    // Validate dates & calculate days count
    const daysCount = this.calculateDaysCount(input.start_date, input.end_date, input.is_half_day);

    // Rule: No past dates (medical allowed up to 3 days back)
    const todayStr = getUtcDateString(new Date());
    if (leaveType.key === 'medical') {
      const minPastDate = new Date();
      minPastDate.setUTCDate(minPastDate.getUTCDate() - 3);
      const minPastStr = getUtcDateString(minPastDate);
      if (input.start_date < minPastStr) {
        throw new AppError(
          'MEDICAL_PAST_LIMIT_EXCEEDED',
          `Medical leave can be backdated up to 3 days back (earliest allowed start date is ${minPastStr})`,
          400
        );
      }
    } else {
      if (input.start_date < todayStr) {
        throw new AppError(
          'PAST_DATE_NOT_ALLOWED',
          `Leave cannot start in the past (requested start date ${input.start_date} is before today ${todayStr})`,
          400
        );
      }
    }

    // Rule: Respect minimum notice days
    const minNoticeDays = Number(leaveType.min_notice_days || 0);
    if (minNoticeDays > 0) {
      const [ty, tm, td] = todayStr.split('-').map(Number);
      const [sy, sm, sd] = input.start_date.split('-').map(Number);
      const todayDate = new Date(Date.UTC(ty, tm - 1, td));
      const startDate = new Date(Date.UTC(sy, sm - 1, sd));
      const daysNotice = Math.round((startDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));

      if (daysNotice < minNoticeDays) {
        throw new AppError(
          'MINIMUM_NOTICE_NOT_MET',
          `${leaveType.name} requires at least ${minNoticeDays} days advance notice (requested with ${daysNotice} days notice)`,
          400
        );
      }
    }

    // Rule: No overlap with other pending or approved leave requests
    const overlaps: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, request_number, start_date, end_date, status FROM leave_requests
       WHERE user_id = ?
         AND status IN ('pending', 'approved')
         AND start_date <= ?
         AND end_date >= ?`,
      user.id,
      input.end_date,
      input.start_date
    );

    if (overlaps.length > 0) {
      const first = overlaps[0];
      const sStr = typeof first.start_date === 'string' ? first.start_date : first.start_date.toISOString().slice(0, 10);
      const eStr = typeof first.end_date === 'string' ? first.end_date : first.end_date.toISOString().slice(0, 10);
      throw new AppError(
        'LEAVE_OVERLAP',
        `Requested dates overlap with your existing ${first.status} leave request ${first.request_number} (${sStr} to ${eStr})`,
        400
      );
    }

    // Rule: Balance check
    const year = Number(input.start_date.slice(0, 4));
    let userBalance: any = null;
    if (leaveType.needs_balance) {
      const balances: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM leave_balances WHERE user_id = ? AND leave_type_id = ? AND year = ?`,
        user.id,
        leaveType.id,
        year
      );

      if (balances.length === 0) {
        const bId = crypto.randomUUID();
        const defDays = Number(leaveType.default_days_per_year || 0);
        await prisma.$executeRawUnsafe(
          `INSERT INTO leave_balances (id, user_id, leave_type_id, year, entitlement_days, used_days, pending_days)
           VALUES (?, ?, ?, ?, ?, 0.0, 0.0)`,
          bId,
          user.id,
          leaveType.id,
          year,
          defDays
        );
        userBalance = { id: bId, entitlement_days: defDays, used_days: 0.0, pending_days: 0.0 };
      } else {
        userBalance = balances[0];
      }

      const entitlement = Number(userBalance.entitlement_days);
      const used = Number(userBalance.used_days);
      const pending = Number(userBalance.pending_days);
      const remaining = entitlement - used - pending;

      if (remaining < daysCount) {
        throw new AppError(
          'INSUFFICIENT_LEAVE_BALANCE',
          `Your remaining ${leaveType.name} balance is ${remaining} days, which is insufficient for requested ${daysCount} days`,
          400
        );
      }
    }

    // Check clashing shifts
    const clashingShifts = await this.findClashingShifts(user.id, input.start_date, input.end_date);

    // Create leave request
    const requestId = crypto.randomUUID();
    const dateCode = todayStr.replace(/-/g, '');
    const randHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    const requestNumber = `LV-${dateCode}-${randHex}`;

    let attachmentUrl = null;
    let attachmentName = null;
    let attachmentSize = null;

    if (file) {
      attachmentUrl = `/uploads/leave/${file.filename}`;
      attachmentName = file.originalname;
      attachmentSize = file.size;
    }

    await prisma.$executeRawUnsafe(
      `INSERT INTO leave_requests (
        id, request_number, user_id, branch_id, leave_type_id, start_date, end_date,
        is_half_day, half_day_period, days_count, reason,
        attachment_url, attachment_name, attachment_size, status,
        added_by_manager, clash_shifts, request_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', FALSE, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      requestId,
      requestNumber,
      user.id,
      user.branch_id || null,
      leaveType.id,
      input.start_date,
      input.end_date,
      Boolean(input.is_half_day),
      input.is_half_day ? input.half_day_period || 'morning' : null,
      daysCount,
      input.reason || null,
      attachmentUrl,
      attachmentName,
      attachmentSize,
      JSON.stringify(clashingShifts),
      input.request_id || null
    );

    // Reserve pending days
    if (leaveType.needs_balance && userBalance) {
      await prisma.$executeRawUnsafe(
        `UPDATE leave_balances
         SET pending_days = pending_days + ?, updated_at = UTC_TIMESTAMP()
         WHERE id = ?`,
        daysCount,
        userBalance.id
      );
    }

    // Audit log
    await prisma.$executeRawUnsafe(
      `INSERT INTO leave_audit_logs (id, leave_request_id, user_id, action, note, previous_status, new_status, created_at)
       VALUES (?, ?, ?, 'APPLIED', ?, NULL, 'pending', UTC_TIMESTAMP())`,
      crypto.randomUUID(),
      requestId,
      user.id,
      `Guard requested ${daysCount} days ${leaveType.name} (${input.start_date} to ${input.end_date})`
    );

    // Create Alert in Alerts Queue
    const alertId = crypto.randomUUID();
    const alertMsg = `New leave request submitted by ${user.name} (${leaveType.name}, ${daysCount} days from ${input.start_date} to ${input.end_date})`;
    await prisma.$executeRawUnsafe(
      `INSERT INTO alerts (id, branch_id, owner_id, type, severity, status, message, created_at, updated_at)
       VALUES (?, ?, ?, 'leave_request', 'medium', 'open', ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      alertId,
      user.branch_id || null,
      user.id,
      alertMsg
    );

    return this.getLeaveRequestById(user, requestId);
  }

  /**
   * Manager applies leave for an employee (e.g. sick call or emergency leave).
   */
  async createManagerLeaveRequest(
    manager: { id: string; name: string; role: string },
    input: CreateManagerLeaveRequestInput,
    file?: Express.Multer.File
  ): Promise<LeaveRequest> {
    if (manager.role !== 'admin' && manager.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can record leave on behalf of employees', 403);
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: input.user_id },
      select: { id: true, name: true, role: true, branch_id: true },
    });
    if (!targetUser) {
      throw new AppError('USER_NOT_FOUND', 'Target employee does not exist', 404);
    }

    const types: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM leave_types WHERE (id = ? OR \`key\` = ? OR name = ?) AND is_active = TRUE`,
      input.leave_type_id,
      input.leave_type_id,
      input.leave_type_id
    );
    if (types.length === 0) {
      throw new AppError('INVALID_LEAVE_TYPE', 'Selected leave type is not active or does not exist', 400);
    }
    const leaveType = types[0];

    const daysCount = this.calculateDaysCount(input.start_date, input.end_date, input.is_half_day);
    const clashingShifts = await this.findClashingShifts(targetUser.id, input.start_date, input.end_date);

    const requestId = crypto.randomUUID();
    const todayStr = getUtcDateString(new Date());
    const dateCode = todayStr.replace(/-/g, '');
    const randHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    const requestNumber = `LV-${dateCode}-${randHex}`;

    let attachmentUrl = null;
    let attachmentName = null;
    let attachmentSize = null;

    if (file) {
      attachmentUrl = `/uploads/leave/${file.filename}`;
      attachmentName = file.originalname;
      attachmentSize = file.size;
    }

    const initialStatus: LeaveStatus = input.pre_approved ? 'approved' : 'pending';

    await prisma.$executeRawUnsafe(
      `INSERT INTO leave_requests (
        id, request_number, user_id, branch_id, leave_type_id, start_date, end_date,
        is_half_day, half_day_period, days_count, reason,
        attachment_url, attachment_name, attachment_size, status,
        manager_note, reviewed_by, reviewed_at,
        added_by_manager, clash_shifts, request_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      requestId,
      requestNumber,
      targetUser.id,
      targetUser.branch_id || null,
      leaveType.id,
      input.start_date,
      input.end_date,
      Boolean(input.is_half_day),
      input.is_half_day ? input.half_day_period || 'morning' : null,
      daysCount,
      input.reason || null,
      attachmentUrl,
      attachmentName,
      attachmentSize,
      initialStatus,
      input.manager_note || 'Added directly by manager',
      input.pre_approved ? manager.id : null,
      input.pre_approved ? new Date() : null,
      JSON.stringify(clashingShifts),
      input.request_id || null
    );

    const year = Number(input.start_date.slice(0, 4));

    if (leaveType.needs_balance) {
      const balances: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM leave_balances WHERE user_id = ? AND leave_type_id = ? AND year = ?`,
        targetUser.id,
        leaveType.id,
        year
      );
      if (balances.length === 0) {
        const bId = crypto.randomUUID();
        const defDays = Number(leaveType.default_days_per_year || 0);
        await prisma.$executeRawUnsafe(
          `INSERT INTO leave_balances (id, user_id, leave_type_id, year, entitlement_days, used_days, pending_days)
           VALUES (?, ?, ?, ?, ?, ?, 0.0)`,
          bId,
          targetUser.id,
          leaveType.id,
          year,
          defDays,
          input.pre_approved ? daysCount : 0.0
        );
      } else {
        const bal = balances[0];
        if (input.pre_approved) {
          await prisma.$executeRawUnsafe(
            `UPDATE leave_balances SET used_days = used_days + ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`,
            daysCount,
            bal.id
          );
        } else {
          await prisma.$executeRawUnsafe(
            `UPDATE leave_balances SET pending_days = pending_days + ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`,
            daysCount,
            bal.id
          );
        }
      }
    }

    let replacedNotes: string[] = [];
    if (input.pre_approved && clashingShifts.length > 0) {
      const repResult = await this.applyShiftRemovalAndReplacements(
        manager.id,
        targetUser.name,
        clashingShifts,
        input.replacements
      );
      replacedNotes = repResult.replacedNotes;
    }

    const auditNote = [
      `Manager ${manager.name} added leave for ${targetUser.name} (${daysCount} days, ${initialStatus})`,
      replacedNotes.length > 0 ? `Replacements: ${replacedNotes.join('; ')}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    await prisma.$executeRawUnsafe(
      `INSERT INTO leave_audit_logs (id, leave_request_id, user_id, action, note, previous_status, new_status, created_at)
       VALUES (?, ?, ?, 'MANAGER_CREATED', ?, NULL, ?, UTC_TIMESTAMP())`,
      crypto.randomUUID(),
      requestId,
      manager.id,
      auditNote,
      initialStatus
    );

    return this.getLeaveRequestById(manager, requestId);
  }

  private async applyShiftRemovalAndReplacements(
    managerId: string,
    userName: string,
    clashingShifts: ClashingShiftInfo[],
    replacements?: ReplacementAssignmentInput[]
  ): Promise<{ replacedNotes: string[] }> {
    const replacedNotes: string[] = [];
    const replacementMap = new Map<string, ReplacementAssignmentInput>();
    if (Array.isArray(replacements)) {
      for (const r of replacements) {
        replacementMap.set(`${r.assignment_id}::${r.date}`, r);
      }
    }

    for (const clash of clashingShifts) {
      const assignment = await prisma.shiftAssignment.findUnique({
        where: { id: clash.assignment_id },
      });
      if (assignment) {
        const currentExcluded: string[] = Array.isArray(assignment.excluded_dates)
          ? [...(assignment.excluded_dates as string[])]
          : [];

        if (!currentExcluded.includes(clash.date)) {
          currentExcluded.push(clash.date);
          await prisma.shiftAssignment.update({
            where: { id: clash.assignment_id },
            data: { excluded_dates: currentExcluded },
          });

          const rep = replacementMap.get(`${clash.assignment_id}::${clash.date}`);
          if (rep && rep.replacement_user_id) {
            const available = await this.getAvailableGuardsForDate({ date: clash.date });
            const repGuard = available.find((g) => g.id === rep.replacement_user_id);
            if (!repGuard) {
              throw new AppError(
                'GUARD_NOT_AVAILABLE',
                `Selected replacement guard is not available (already has a shift or is on leave) on ${clash.date}`,
                409
              );
            }

            const [y, m, d] = clash.date.split('-').map(Number);
            const startDateObj = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
            const endDateObj = new Date(Date.UTC(y, m - 1, d, 23, 59, 59));

            await prisma.shiftAssignment.create({
              data: {
                shift_id: clash.shift_id,
                user_id: repGuard.id,
                start_date: startDateObj,
                end_date: endDateObj,
                assigned_by: managerId,
                request_id: crypto.randomUUID(),
              },
            });

            replacedNotes.push(`${clash.shift_name} on ${clash.date} -> ${repGuard.name}`);
          } else {
            const alertId = crypto.randomUUID();
            const alertMsg = `Uncovered shift: ${clash.shift_name} at ${clash.branch_name} on ${clash.date} due to approved leave for ${userName}`;
            await prisma.$executeRawUnsafe(
              `INSERT INTO alerts (id, branch_id, type, severity, status, message, created_at, updated_at)
               VALUES (?, ?, 'uncovered_shift', 'high', 'open', ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
              alertId,
              clash.branch_id,
              alertMsg
            );
          }
        }
      }
    }

    return { replacedNotes };
  }

  private async restoreShiftDays(clashingShifts: ClashingShiftInfo[]): Promise<void> {
    for (const clash of clashingShifts) {
      const assignment = await prisma.shiftAssignment.findUnique({
        where: { id: clash.assignment_id },
      });
      if (assignment) {
        const currentExcluded: string[] = Array.isArray(assignment.excluded_dates)
          ? [...(assignment.excluded_dates as string[])]
          : [];

        const filtered = currentExcluded.filter((d) => d !== clash.date);
        await prisma.shiftAssignment.update({
          where: { id: clash.assignment_id },
          data: { excluded_dates: filtered },
        });
      }
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 3. APPROVE & REJECT (MANAGER ONLY)
  // ──────────────────────────────────────────────────────────────────────────

  async approveLeaveRequest(
    manager: { id: string; name: string; role: string },
    requestId: string,
    input: ApproveLeaveRequestInput
  ): Promise<LeaveRequest> {
    if (manager.role !== 'admin' && manager.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can approve leave requests', 403);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT r.*, lt.name as type_name, lt.needs_balance, u.name as user_name
       FROM leave_requests r
       JOIN leave_types lt ON lt.id = r.leave_type_id
       JOIN users u ON u.id = r.user_id
       WHERE r.id = ?`,
      requestId
    );
    if (rows.length === 0) {
      throw new AppError('REQUEST_NOT_FOUND', 'Leave request not found', 404);
    }
    const req = rows[0];

    if (req.status !== 'pending') {
      throw new AppError('INVALID_STATUS', `Cannot approve a leave request with status '${req.status}'`, 400);
    }

    const daysCount = Number(req.days_count);
    const startStr = typeof req.start_date === 'string' ? req.start_date : req.start_date.toISOString().slice(0, 10);
    const year = Number(startStr.slice(0, 4));

    if (req.needs_balance) {
      const balances: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM leave_balances WHERE user_id = ? AND leave_type_id = ? AND year = ?`,
        req.user_id,
        req.leave_type_id,
        year
      );
      if (balances.length > 0) {
        await prisma.$executeRawUnsafe(
          `UPDATE leave_balances
           SET pending_days = GREATEST(0.0, pending_days - ?),
               used_days = used_days + ?,
               updated_at = UTC_TIMESTAMP()
           WHERE id = ?`,
          daysCount,
          daysCount,
          balances[0].id
        );
      }
    }

    let parsedSavedClashes: ClashingShiftInfo[] = [];
    try {
      parsedSavedClashes = typeof req.clash_shifts === 'string' ? JSON.parse(req.clash_shifts) : req.clash_shifts || [];
    } catch {
      parsedSavedClashes = [];
    }
    const freshClashes = await this.findClashingShifts(req.user_id, req.start_date, req.end_date);
    const clashingShifts: ClashingShiftInfo[] = freshClashes.length > 0 ? freshClashes : parsedSavedClashes;
    let replacedNotes: string[] = [];
    if (clashingShifts.length > 0) {
      const repResult = await this.applyShiftRemovalAndReplacements(
        manager.id,
        req.user_name,
        clashingShifts,
        input.replacements
      );
      replacedNotes = repResult.replacedNotes;
    }

    await prisma.$executeRawUnsafe(
      `UPDATE leave_requests
       SET status = 'approved',
           clash_shifts = ?,
           manager_note = ?,
           reviewed_by = ?,
           reviewed_at = UTC_TIMESTAMP(),
           updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      JSON.stringify(clashingShifts),
      input.manager_note || null,
      manager.id,
      requestId
    );

    const approveAuditNote = [
      input.manager_note ? `Approved: ${input.manager_note}` : `Approved by ${manager.name}`,
      replacedNotes.length > 0 ? `Replacements: ${replacedNotes.join('; ')}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    await prisma.$executeRawUnsafe(
      `INSERT INTO leave_audit_logs (id, leave_request_id, user_id, action, note, previous_status, new_status, created_at)
       VALUES (?, ?, ?, 'APPROVED', ?, 'pending', 'approved', UTC_TIMESTAMP())`,
      crypto.randomUUID(),
      requestId,
      manager.id,
      approveAuditNote
    );

    await notifyPushEvent({
      userIds: [req.user_id],
      category: 'leave',
      title: 'Leave Request Approved',
      body: `Your leave request (${startStr}) has been approved.`,
      data: {
        notificationId: `leave_${requestId}_approved`,
        category: 'leave',
        targetScreen: 'Leave',
        entityId: requestId,
      },
    });

    return this.getLeaveRequestById(manager, requestId);
  }

  async rejectLeaveRequest(
    manager: { id: string; name: string; role: string },
    requestId: string,
    input: RejectLeaveRequestInput
  ): Promise<LeaveRequest> {
    if (manager.role !== 'admin' && manager.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can reject leave requests', 403);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT r.*, lt.needs_balance
       FROM leave_requests r
       JOIN leave_types lt ON lt.id = r.leave_type_id
       WHERE r.id = ?`,
      requestId
    );
    if (rows.length === 0) {
      throw new AppError('REQUEST_NOT_FOUND', 'Leave request not found', 404);
    }
    const req = rows[0];

    if (req.status !== 'pending') {
      throw new AppError('INVALID_STATUS', `Cannot reject a leave request with status '${req.status}'`, 400);
    }

    const daysCount = Number(req.days_count);
    const startStr = typeof req.start_date === 'string' ? req.start_date : req.start_date.toISOString().slice(0, 10);
    const year = Number(startStr.slice(0, 4));

    if (req.needs_balance) {
      const balances: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM leave_balances WHERE user_id = ? AND leave_type_id = ? AND year = ?`,
        req.user_id,
        req.leave_type_id,
        year
      );
      if (balances.length > 0) {
        await prisma.$executeRawUnsafe(
          `UPDATE leave_balances
           SET pending_days = GREATEST(0.0, pending_days - ?),
               updated_at = UTC_TIMESTAMP()
           WHERE id = ?`,
          daysCount,
          balances[0].id
        );
      }
    }

    await prisma.$executeRawUnsafe(
      `UPDATE leave_requests
       SET status = 'rejected',
           manager_note = ?,
           reviewed_by = ?,
           reviewed_at = UTC_TIMESTAMP(),
           updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      input.manager_note,
      manager.id,
      requestId
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO leave_audit_logs (id, leave_request_id, user_id, action, note, previous_status, new_status, created_at)
       VALUES (?, ?, ?, 'REJECTED', ?, 'pending', 'rejected', UTC_TIMESTAMP())`,
      crypto.randomUUID(),
      requestId,
      manager.id,
      `Rejected reason: ${input.manager_note}`
    );

    return this.getLeaveRequestById(manager, requestId);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 4. CANCEL LEAVE REQUEST (GUARD OR MANAGER)
  // ──────────────────────────────────────────────────────────────────────────

  async cancelLeaveRequest(
    user: { id: string; name: string; role: string },
    requestId: string,
    reason?: string
  ): Promise<LeaveRequest> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT r.*, lt.needs_balance
       FROM leave_requests r
       JOIN leave_types lt ON lt.id = r.leave_type_id
       WHERE r.id = ?`,
      requestId
    );
    if (rows.length === 0) {
      throw new AppError('REQUEST_NOT_FOUND', 'Leave request not found', 404);
    }
    const req = rows[0];

    const isManager = user.role === 'admin' || user.role === 'manager';
    if (!isManager && req.user_id !== user.id) {
      throw new AppError('FORBIDDEN', 'You can only cancel your own leave requests', 403);
    }

    if (req.status === 'cancelled' || req.status === 'rejected') {
      throw new AppError('INVALID_STATUS', `Leave request is already ${req.status}`, 400);
    }

    const startDateStr = typeof req.start_date === 'string' ? req.start_date.slice(0, 10) : getUtcDateString(new Date(req.start_date));
    const todayStr = getUtcDateString(new Date());

    if (req.status === 'approved' && !isManager && todayStr >= startDateStr) {
      throw new AppError(
        'CANNOT_CANCEL_STARTED_LEAVE',
        `Approved leave cannot be cancelled by guard on or after its start date (${startDateStr}). Contact your manager.`,
        400
      );
    }

    const previousStatus = req.status;
    const daysCount = Number(req.days_count);
    const year = Number(startDateStr.slice(0, 4));

    if (req.needs_balance) {
      const balances: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM leave_balances WHERE user_id = ? AND leave_type_id = ? AND year = ?`,
        req.user_id,
        req.leave_type_id,
        year
      );
      if (balances.length > 0) {
        if (previousStatus === 'approved') {
          await prisma.$executeRawUnsafe(
            `UPDATE leave_balances
             SET used_days = GREATEST(0.0, used_days - ?),
                 updated_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            daysCount,
            balances[0].id
          );
        } else if (previousStatus === 'pending') {
          await prisma.$executeRawUnsafe(
            `UPDATE leave_balances
             SET pending_days = GREATEST(0.0, pending_days - ?),
                 updated_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            daysCount,
            balances[0].id
          );
        }
      }
    }

    if (previousStatus === 'approved') {
      let clashingShifts: ClashingShiftInfo[] = [];
      try {
        clashingShifts = typeof req.clash_shifts === 'string' ? JSON.parse(req.clash_shifts) : req.clash_shifts || [];
      } catch {
        clashingShifts = [];
      }
      if (clashingShifts.length > 0) {
        await this.restoreShiftDays(clashingShifts);
      }
    }

    await prisma.$executeRawUnsafe(
      `UPDATE leave_requests
       SET status = 'cancelled',
           cancelled_at = UTC_TIMESTAMP(),
           updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      requestId
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO leave_audit_logs (id, leave_request_id, user_id, action, note, previous_status, new_status, created_at)
       VALUES (?, ?, ?, 'CANCELLED', ?, ?, 'cancelled', UTC_TIMESTAMP())`,
      crypto.randomUUID(),
      requestId,
      user.id,
      reason ? `Cancelled: ${reason}` : `Cancelled by ${user.name}`,
      previousStatus
    );

    return this.getLeaveRequestById(user, requestId);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 5. QUERY LEAVE REQUESTS
  // ──────────────────────────────────────────────────────────────────────────

  async getLeaveRequestById(
    user: { id: string; role: string; branch_id?: string | null },
    requestId: string
  ): Promise<LeaveRequest> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT r.*,
              u.name as user_name, u.email as user_email, u.branch_id as user_branch_id,
              b.name as branch_name,
              lt.key as leave_type_key, lt.name as leave_type_name,
              rev.name as reviewer_name
       FROM leave_requests r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN branches b ON b.id = u.branch_id
       JOIN leave_types lt ON lt.id = r.leave_type_id
       LEFT JOIN users rev ON rev.id = r.reviewed_by
       WHERE r.id = ?`,
      requestId
    );

    if (rows.length === 0) {
      throw new AppError('REQUEST_NOT_FOUND', 'Leave request not found', 404);
    }
    const row = rows[0];

    const isManager = user.role === 'admin' || user.role === 'manager';
    if (!isManager && row.user_id !== user.id) {
      throw new AppError('FORBIDDEN', 'Access denied to this leave request', 403);
    }

    const auditLogs: any[] = await prisma.$queryRawUnsafe(
      `SELECT a.*, u.name as user_name
       FROM leave_audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.leave_request_id = ?
       ORDER BY a.created_at ASC`,
      requestId
    );

    let clashingShifts: ClashingShiftInfo[] = [];
    try {
      clashingShifts = typeof row.clash_shifts === 'string' ? JSON.parse(row.clash_shifts) : row.clash_shifts || [];
    } catch {
      clashingShifts = [];
    }

    const sDate = typeof row.start_date === 'string' ? row.start_date : getUtcDateString(new Date(row.start_date));
    const eDate = typeof row.end_date === 'string' ? row.end_date : getUtcDateString(new Date(row.end_date));

    return {
      id: row.id,
      request_number: row.request_number,
      user_id: row.user_id,
      user_name: row.user_name,
      branch_id: row.user_branch_id,
      branch_name: row.branch_name,
      leave_type_id: row.leave_type_id,
      leave_type_name: row.leave_type_key,
      leave_type_label: row.leave_type_name,
      start_date: sDate,
      end_date: eDate,
      is_half_day: Boolean(row.is_half_day),
      half_day_period: row.half_day_period,
      days_count: Number(row.days_count),
      reason: row.reason,
      attachment_url: row.attachment_url,
      attachment_name: row.attachment_name,
      attachment_size: row.attachment_size ? Number(row.attachment_size) : null,
      status: row.status,
      manager_note: row.manager_note,
      reviewed_by: row.reviewed_by,
      reviewer_name: row.reviewer_name,
      reviewed_at: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
      added_by_manager: Boolean(row.added_by_manager),
      clashing_shifts: clashingShifts,
      request_id: row.request_id,
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
      audit_logs: auditLogs.map((a) => ({
        id: a.id,
        leave_request_id: a.leave_request_id,
        user_id: a.user_id,
        user_name: a.user_name,
        action: a.action,
        note: a.note,
        previous_status: a.previous_status,
        new_status: a.new_status,
        created_at: new Date(a.created_at).toISOString(),
      })),
    };
  }

  async listLeaveRequests(
    user: { id: string; role: string; branch_id?: string | null },
    query: ListLeaveRequestsQuery
  ): Promise<{ requests: LeaveRequest[]; total: number; page: number; limit: number }> {
    const isManager = user.role === 'admin' || user.role === 'manager';
    const params: any[] = [];
    let whereClause = 'WHERE 1=1';

    if (!isManager) {
      whereClause += ' AND r.user_id = ?';
      params.push(user.id);
    } else {
      if (query.user_id) {
        whereClause += ' AND r.user_id = ?';
        params.push(query.user_id);
      }
      if (query.branch_id) {
        whereClause += ' AND u.branch_id = ?';
        params.push(query.branch_id);
      } else if (user.role === 'manager' && user.branch_id) {
        whereClause += ' AND u.branch_id = ?';
        params.push(user.branch_id);
      }
    }

    if (query.status && query.status !== 'all') {
      whereClause += ' AND r.status = ?';
      params.push(query.status);
    }

    if (query.start_date) {
      whereClause += ' AND r.end_date >= ?';
      params.push(query.start_date);
    }

    if (query.end_date) {
      whereClause += ' AND r.start_date <= ?';
      params.push(query.end_date);
    }

    if (query.type) {
      whereClause += ' AND (lt.key = ? OR lt.name = ?)';
      params.push(query.type, query.type);
    }

    const countQuery = `
      SELECT COUNT(*) as cnt
      FROM leave_requests r
      JOIN users u ON u.id = r.user_id
      JOIN leave_types lt ON lt.id = r.leave_type_id
      ${whereClause}
    `;
    const countRows: any[] = await prisma.$queryRawUnsafe(countQuery, ...params);
    const total = Number(countRows[0]?.cnt || 0);

    const page = query.page || 1;
    const limit = query.limit || 50;
    const offset = (page - 1) * limit;

    const selectQuery = `
      SELECT r.*,
             u.name as user_name, u.email as user_email, u.branch_id as user_branch_id,
             b.name as branch_name,
             lt.key as leave_type_key, lt.name as leave_type_name
      FROM leave_requests r
      JOIN users u ON u.id = r.user_id
      LEFT JOIN branches b ON b.id = u.branch_id
      JOIN leave_types lt ON lt.id = r.leave_type_id
      ${whereClause}
      ORDER BY r.created_at DESC
      LIMIT ? OFFSET ?
    `;

    const rows: any[] = await prisma.$queryRawUnsafe(selectQuery, ...params, limit, offset);

    const requests = rows.map((row) => {
      let clashingShifts: ClashingShiftInfo[] = [];
      try {
        clashingShifts = typeof row.clash_shifts === 'string' ? JSON.parse(row.clash_shifts) : row.clash_shifts || [];
      } catch {
        clashingShifts = [];
      }

      const sDate = typeof row.start_date === 'string' ? row.start_date : getUtcDateString(new Date(row.start_date));
      const eDate = typeof row.end_date === 'string' ? row.end_date : getUtcDateString(new Date(row.end_date));

      return {
        id: row.id,
        request_number: row.request_number,
        user_id: row.user_id,
        user_name: row.user_name,
        branch_id: row.user_branch_id,
        branch_name: row.branch_name,
        leave_type_id: row.leave_type_id,
        leave_type_name: row.leave_type_key,
        leave_type_label: row.leave_type_name,
        start_date: sDate,
        end_date: eDate,
        is_half_day: Boolean(row.is_half_day),
        half_day_period: row.half_day_period,
        days_count: Number(row.days_count),
        reason: row.reason,
        attachment_url: row.attachment_url,
        attachment_name: row.attachment_name,
        attachment_size: row.attachment_size ? Number(row.attachment_size) : null,
        status: row.status,
        manager_note: row.manager_note,
        reviewed_by: row.reviewed_by,
        reviewed_at: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
        added_by_manager: Boolean(row.added_by_manager),
        clashing_shifts: clashingShifts,
        request_id: row.request_id,
        created_at: new Date(row.created_at).toISOString(),
        updated_at: new Date(row.updated_at).toISOString(),
      };
    });

    return { requests, total, page, limit };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 6. CALENDAR VIEW
  // ──────────────────────────────────────────────────────────────────────────

  async getLeaveCalendar(user: { role: string; branch_id?: string | null }, query: CalendarQuery): Promise<LeaveCalendarEntry[]> {
    const params: any[] = [];
    let whereClause = `WHERE r.status = 'approved'`;

    if (query.branch_id) {
      whereClause += ' AND u.branch_id = ?';
      params.push(query.branch_id);
    } else if (user.role === 'manager' && user.branch_id) {
      whereClause += ' AND u.branch_id = ?';
      params.push(user.branch_id);
    }

    if (query.start_date && query.end_date) {
      whereClause += ' AND r.start_date <= ? AND r.end_date >= ?';
      params.push(query.end_date, query.start_date);
    } else if (query.year && query.month) {
      const startOfMonth = `${query.year}-${String(query.month).padStart(2, '0')}-01`;
      const lastDay = new Date(Date.UTC(query.year, query.month, 0)).getUTCDate();
      const endOfMonth = `${query.year}-${String(query.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      whereClause += ' AND r.start_date <= ? AND r.end_date >= ?';
      params.push(endOfMonth, startOfMonth);
    }

    const sql = `
      SELECT r.id, r.request_number, r.user_id, r.start_date, r.end_date, r.is_half_day, r.half_day_period, r.days_count, r.status,
             u.name as user_name, u.branch_id,
             b.name as branch_name,
             lt.key as leave_type_key, lt.name as leave_type_name
      FROM leave_requests r
      JOIN users u ON u.id = r.user_id
      LEFT JOIN branches b ON b.id = u.branch_id
      JOIN leave_types lt ON lt.id = r.leave_type_id
      ${whereClause}
      ORDER BY r.start_date ASC
    `;

    const rows: any[] = await prisma.$queryRawUnsafe(sql, ...params);
    return rows.map((r) => {
      const sDate = typeof r.start_date === 'string' ? r.start_date : getUtcDateString(new Date(r.start_date));
      const eDate = typeof r.end_date === 'string' ? r.end_date : getUtcDateString(new Date(r.end_date));
      return {
        id: r.id,
        request_number: r.request_number,
        user_id: r.user_id,
        user_name: r.user_name,
        branch_id: r.branch_id || '',
        branch_name: r.branch_name || 'HQ / Unassigned',
        leave_type: r.leave_type_key,
        leave_type_label: r.leave_type_name,
        start_date: sDate,
        end_date: eDate,
        is_half_day: Boolean(r.is_half_day),
        half_day_period: r.half_day_period,
        days_count: Number(r.days_count),
        status: r.status,
      };
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 7. BALANCES MANAGEMENT (MANAGER)
  // ──────────────────────────────────────────────────────────────────────────

  async listEmployeeBalances(
    manager: { role: string; branch_id?: string | null },
    query: { branch_id?: string; year?: number; search?: string }
  ): Promise<any[]> {
    const targetYear = query.year || new Date().getFullYear();
    const params: any[] = [targetYear];
    let whereClause = `WHERE u.status != 'deleted' AND lb.year = ?`;

    if (query.branch_id) {
      whereClause += ' AND u.branch_id = ?';
      params.push(query.branch_id);
    } else if (manager.role === 'manager' && manager.branch_id) {
      whereClause += ' AND u.branch_id = ?';
      params.push(manager.branch_id);
    }

    if (query.search && query.search.trim()) {
      whereClause += ' AND (u.name LIKE ? OR u.email LIKE ?)';
      const s = `%${query.search.trim()}%`;
      params.push(s, s);
    }

    const sql = `
      SELECT lb.*,
             u.name as user_name, u.email as user_email, u.branch_id,
             b.name as branch_name,
             lt.key as leave_type_key, lt.name as leave_type_name, lt.needs_balance
      FROM leave_balances lb
      JOIN users u ON u.id = lb.user_id
      LEFT JOIN branches b ON b.id = u.branch_id
      JOIN leave_types lt ON lt.id = lb.leave_type_id
      ${whereClause}
      ORDER BY u.name ASC, lt.sort_order ASC
    `;

    const rows: any[] = await prisma.$queryRawUnsafe(sql, ...params);
    return rows.map((r) => {
      const ent = Number(r.entitlement_days);
      const used = Number(r.used_days);
      const pend = Number(r.pending_days);
      const rem = r.needs_balance ? Math.max(0, ent - used - pend) : 999;
      return {
        id: r.id,
        user_id: r.user_id,
        user_name: r.user_name,
        user_email: r.user_email,
        branch_id: r.branch_id,
        branch_name: r.branch_name || 'HQ / Unassigned',
        leave_type_id: r.leave_type_id,
        leave_type_name: r.leave_type_key,
        leave_type_label: r.leave_type_name,
        year: Number(r.year),
        entitlement_days: ent,
        used_days: used,
        pending_days: pend,
        remaining_days: rem,
        updated_at: new Date(r.updated_at).toISOString(),
      };
    });
  }

  async updateEmployeeBalance(
    manager: { id: string; name: string; role: string },
    balanceId: string,
    input: UpdateLeaveBalanceInput
  ): Promise<any> {
    if (manager.role !== 'admin' && manager.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can update leave entitlements', 403);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT lb.*, u.name as user_name, lt.name as type_name
       FROM leave_balances lb
       JOIN users u ON u.id = lb.user_id
       JOIN leave_types lt ON lt.id = lb.leave_type_id
       WHERE lb.id = ?`,
      balanceId
    );
    if (rows.length === 0) {
      throw new AppError('BALANCE_NOT_FOUND', 'Leave balance record not found', 404);
    }
    const b = rows[0];

    await prisma.$executeRawUnsafe(
      `UPDATE leave_balances
       SET entitlement_days = ?, updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      input.entitlement_days,
      balanceId
    );

    return {
      id: b.id,
      user_id: b.user_id,
      user_name: b.user_name,
      leave_type_id: b.leave_type_id,
      leave_type_label: b.type_name,
      year: b.year,
      entitlement_days: Number(input.entitlement_days),
      used_days: Number(b.used_days),
      pending_days: Number(b.pending_days),
      remaining_days: Math.max(0, Number(input.entitlement_days) - Number(b.used_days) - Number(b.pending_days)),
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 8. SETTINGS: LEAVE TYPES MANAGEMENT (MANAGER)
  // ──────────────────────────────────────────────────────────────────────────

  async listLeaveTypes(): Promise<LeaveType[]> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM leave_types ORDER BY sort_order ASC, name ASC`
    );
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.key,
      label: r.name,
      description: r.description,
      needs_balance: Boolean(r.needs_balance),
      attachment_allowed: Boolean(r.attachment_allowed),
      minimum_notice_days: Number(r.min_notice_days || 0),
      is_active: Boolean(r.is_active),
      created_at: new Date(r.created_at).toISOString(),
      updated_at: new Date(r.updated_at).toISOString(),
    }));
  }

  async createLeaveType(manager: { role: string }, input: CreateLeaveTypeInput): Promise<LeaveType> {
    if (manager.role !== 'admin' && manager.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can create leave types', 403);
    }

    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM leave_types WHERE \`key\` = ? OR name = ?`,
      input.name,
      input.label
    );
    if (existing.length > 0) {
      throw new AppError('DUPLICATE_TYPE', `Leave type '${input.name}' already exists`, 400);
    }

    const id = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO leave_types (id, \`key\`, name, description, needs_balance, attachment_allowed, min_notice_days, default_days_per_year, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0.0, TRUE, 10)`,
      id,
      input.name,
      input.label,
      input.description || null,
      Boolean(input.needs_balance),
      Boolean(input.attachment_allowed),
      input.minimum_notice_days
    );

    const created: any[] = await prisma.$queryRawUnsafe(`SELECT * FROM leave_types WHERE id = ?`, id);
    const r = created[0];
    return {
      id: r.id,
      key: r.key,
      name: r.key,
      label: r.name,
      description: r.description,
      needs_balance: Boolean(r.needs_balance),
      attachment_allowed: Boolean(r.attachment_allowed),
      minimum_notice_days: Number(r.min_notice_days || 0),
      is_active: Boolean(r.is_active),
      created_at: new Date(r.created_at).toISOString(),
      updated_at: new Date(r.updated_at).toISOString(),
    };
  }

  async updateLeaveType(manager: { role: string }, typeId: string, input: UpdateLeaveTypeInput): Promise<LeaveType> {
    if (manager.role !== 'admin' && manager.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can update leave types', 403);
    }

    const existing: any[] = await prisma.$queryRawUnsafe(`SELECT * FROM leave_types WHERE id = ?`, typeId);
    if (existing.length === 0) {
      throw new AppError('TYPE_NOT_FOUND', 'Leave type not found', 404);
    }
    const current = existing[0];

    const label = input.label ?? current.name;
    const description = input.description !== undefined ? input.description : current.description;
    const needsBalance = input.needs_balance !== undefined ? input.needs_balance : current.needs_balance;
    const attachmentAllowed = input.attachment_allowed !== undefined ? input.attachment_allowed : current.attachment_allowed;
    const minNotice = input.minimum_notice_days !== undefined ? input.minimum_notice_days : current.min_notice_days;
    const isActive = input.is_active !== undefined ? input.is_active : current.is_active;

    await prisma.$executeRawUnsafe(
      `UPDATE leave_types
       SET name = ?, description = ?, needs_balance = ?, attachment_allowed = ?, min_notice_days = ?, is_active = ?, updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      label,
      description,
      needsBalance,
      attachmentAllowed,
      minNotice,
      isActive,
      typeId
    );

    const updatedRows: any[] = await prisma.$queryRawUnsafe(`SELECT * FROM leave_types WHERE id = ?`, typeId);
    const r = updatedRows[0];
    return {
      id: r.id,
      key: r.key,
      name: r.key,
      label: r.name,
      description: r.description,
      needs_balance: Boolean(r.needs_balance),
      attachment_allowed: Boolean(r.attachment_allowed),
      minimum_notice_days: Number(r.min_notice_days || 0),
      is_active: Boolean(r.is_active),
      created_at: new Date(r.created_at).toISOString(),
      updated_at: new Date(r.updated_at).toISOString(),
    };
  }
}

export const leaveService = new LeaveService();
