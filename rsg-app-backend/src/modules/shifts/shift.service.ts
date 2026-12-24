import { Request } from 'express';
import { CheckType, Prisma, Role, Shift, ShiftAssignment, UserStatus } from '@prisma/client';
import * as XLSX from 'xlsx';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { notifyPushEvent } from '../../plugins';
import {
  addDaysPlainDate,
  enrichBranchWithTimeZone,
  getDayBoundsUtc,
  getTimeZoneShortLabel,
  getTodayInTimeZone,
  resolveTimeZone,
} from '../../utils/timezone';
import {
  CreateShiftInput,
  UpdateShiftInput,
  AssignShiftInput,
  ListShiftsQuery,
  RemoveAssignmentInput,
  DeleteShiftInput,
  ShiftHistoryQuery,
} from './shift.validation';

// Convert HH:mm to minutes from midnight
const parseTimeToMinutes = (timeStr: string): number => {
  const [hours, minutes] = timeStr.split(':').map(Number);
  return hours * 60 + minutes;
};

/**
 * Checks if two daily shift time ranges overlap.
 * Properly accounts for both daytime and overnight shifts (e.g. 22:00 - 06:00).
 */
export const doShiftTimesOverlap = (
  s1Start: string,
  s1End: string,
  s2Start: string,
  s2End: string
): boolean => {
  const start1 = parseTimeToMinutes(s1Start);
  const end1 = parseTimeToMinutes(s1End);
  const start2 = parseTimeToMinutes(s2Start);
  const end2 = parseTimeToMinutes(s2End);

  // Helper: Get interval ranges in a 24h window (0 - 1440)
  // If end <= start, the shift wraps past midnight into next morning
  const getIntervals = (s: number, e: number): [number, number][] => {
    if (s < e) {
      return [[s, e]];
    }
    return [
      [s, 1440],
      [0, e],
    ];
  };

  const intervals1 = getIntervals(start1, end1);
  const intervals2 = getIntervals(start2, end2);

  for (const [a1, b1] of intervals1) {
    for (const [a2, b2] of intervals2) {
      // Overlap if max(start) < min(end)
      if (Math.max(a1, a2) < Math.min(b1, b2)) {
        return true;
      }
    }
  }

  return false;
};

/**
 * Checks if two date ranges overlap.
 */
export const doDateRangesOverlap = (
  start1: Date,
  end1: Date | null,
  start2: Date,
  end2: Date | null
): boolean => {
  const s1 = start1.getTime();
  const e1 = end1 ? end1.getTime() : Infinity;
  const s2 = start2.getTime();
  const e2 = end2 ? end2.getTime() : Infinity;

  // If either range has end date strictly before start date (voided/removed assignment), no overlap
  if (e1 < s1 || e2 < s2) {
    return false;
  }

  return s1 <= e2 && s2 <= e1;
};

const toUtcDateStr = (d: Date): string => d.toISOString().slice(0, 10);

const parseUtcMidnight = (dateStr: string): Date => new Date(`${dateStr}T00:00:00.000Z`);

/**
 * Finds the first calendar date (YYYY-MM-DD) where two shift assignments are both active,
 * taking into account date ranges, days_of_week, and excluded_dates on both assignments.
 * Returns null if there is no active overlapping day.
 */
export const findOverlappingActiveDate = (
  existing: {
    start_date: Date;
    end_date: Date | null;
    days_of_week: unknown;
    excluded_dates: unknown;
  },
  incoming: {
    startDate: Date;
    endDate: Date | null;
    daysOfWeek?: number[] | null;
    excludedDates?: string[];
  }
): string | null => {
  const existingStartStr = toUtcDateStr(existing.start_date);
  const existingEndStr = existing.end_date ? toUtcDateStr(existing.end_date) : null;
  const newStartStr = toUtcDateStr(incoming.startDate);
  const newEndStr = incoming.endDate ? toUtcDateStr(incoming.endDate) : null;

  if (existingEndStr && existingEndStr < existingStartStr) return null;
  if (newEndStr && newEndStr < newStartStr) return null;

  const overlapStartStr = existingStartStr > newStartStr ? existingStartStr : newStartStr;
  let overlapEndStr: string | null = null;
  if (existingEndStr && newEndStr) {
    overlapEndStr = existingEndStr < newEndStr ? existingEndStr : newEndStr;
  } else {
    overlapEndStr = existingEndStr ?? newEndStr;
  }

  if (overlapEndStr !== null && overlapStartStr > overlapEndStr) {
    return null;
  }

  const existingDays =
    Array.isArray(existing.days_of_week) && existing.days_of_week.length > 0
      ? new Set(existing.days_of_week as number[])
      : null;
  const newDays =
    Array.isArray(incoming.daysOfWeek) && incoming.daysOfWeek.length > 0
      ? new Set(incoming.daysOfWeek)
      : null;

  let hasCommonDow = false;
  for (let d = 0; d < 7; d++) {
    if ((!existingDays || existingDays.has(d)) && (!newDays || newDays.has(d))) {
      hasCommonDow = true;
      break;
    }
  }
  if (!hasCommonDow) return null;

  const existingExcluded = new Set<string>(
    Array.isArray(existing.excluded_dates) ? (existing.excluded_dates as string[]) : []
  );
  const newExcluded = new Set<string>(incoming.excludedDates ?? []);

  // For two open-ended assignments, scan past the latest excluded date + 7 days to find a concrete active date
  let scanEndDate: Date;
  if (overlapEndStr !== null) {
    scanEndDate = parseUtcMidnight(overlapEndStr);
  } else {
    let maxExcl = overlapStartStr;
    for (const d of existingExcluded) if (d > maxExcl) maxExcl = d;
    for (const d of newExcluded) if (d > maxExcl) maxExcl = d;
    scanEndDate = parseUtcMidnight(maxExcl);
    scanEndDate.setUTCDate(scanEndDate.getUTCDate() + 7);
  }

  const cur = parseUtcMidnight(overlapStartStr);
  while (cur <= scanEndDate) {
    const curStr = toUtcDateStr(cur);
    const dow = cur.getUTCDay();
    const existingActive =
      (!existingDays || existingDays.has(dow)) && !existingExcluded.has(curStr);
    const newActive = (!newDays || newDays.has(dow)) && !newExcluded.has(curStr);
    if (existingActive && newActive) {
      return curStr;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  return overlapEndStr === null ? overlapStartStr : null;
};

/**
 * Fetch approved leave dates (YYYY-MM-DD) for a set of users from leave_requests.
 * Gracefully returns an empty map if the leave_requests table is not present.
 */
async function getApprovedLeaveDatesByUsers(
  userIds: string[],
  rangeStart?: string,
  rangeEnd?: string
): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>();
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  try {
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const params: any[] = [...uniqueIds];
    let sql = `SELECT user_id, start_date, end_date FROM leave_requests WHERE status = 'approved' AND user_id IN (${placeholders})`;
    if (rangeStart) {
      sql += ` AND end_date >= ?`;
      params.push(rangeStart);
    }
    if (rangeEnd) {
      sql += ` AND start_date <= ?`;
      params.push(rangeEnd);
    }

    const rows = await prisma.$queryRawUnsafe<{ user_id: string; start_date: string; end_date: string }[]>(
      sql,
      ...params
    );

    for (const row of rows) {
      let set = map.get(row.user_id);
      if (!set) {
        set = new Set<string>();
        map.set(row.user_id, set);
      }
      const effStart = rangeStart && rangeStart > row.start_date ? rangeStart : row.start_date;
      const effEnd = rangeEnd && rangeEnd < row.end_date ? rangeEnd : row.end_date;
      if (!effStart || !effEnd || effStart > effEnd) continue;

      const [sy, sm, sd] = effStart.split('-').map(Number);
      const [ey, em, ed] = effEnd.split('-').map(Number);
      const cur = new Date(Date.UTC(sy, sm - 1, sd));
      const end = new Date(Date.UTC(ey, em - 1, ed));
      while (cur <= end) {
        set.add(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }
  } catch {
    // Leave plugin table may not be initialized yet
  }

  return map;
}

/**
 * Merge approved leave dates into an assignment's excluded_dates array.
 */
function mergeLeaveExcludedDates(
  existingExcluded: unknown,
  leaveDates: Set<string> | undefined,
  startDate: Date,
  endDate: Date | null
): string[] {
  const base = Array.isArray(existingExcluded) ? [...(existingExcluded as string[])] : [];
  if (!leaveDates || leaveDates.size === 0) return base;

  const set = new Set<string>(base);
  const startStr = startDate.toISOString().slice(0, 10);
  const endStr = endDate ? endDate.toISOString().slice(0, 10) : null;

  for (const d of leaveDates) {
    if (d >= startStr && (!endStr || d <= endStr)) {
      set.add(d);
    }
  }
  return Array.from(set);
}

function enrichShiftWithBranchTimeZone<T extends { branch?: any }>(shift: T): T & {
  branchTimeZone: string | null;
  branchTimeZoneLabel: string | null;
} {
  const rawTz = shift.branch?.timezone;
  const branchTimeZone = rawTz ? resolveTimeZone(rawTz, 'Europe/London') : null;
  const branchTimeZoneLabel = branchTimeZone ? getTimeZoneShortLabel(branchTimeZone) : null;
  if (shift.branch) {
    return {
      ...shift,
      branchTimeZone,
      branchTimeZoneLabel,
      branch: enrichBranchWithTimeZone(shift.branch),
    };
  }
  return {
    ...shift,
    branchTimeZone,
    branchTimeZoneLabel,
  };
}

export class ShiftService {
  /**
   * Create a new shift for a branch.
   */
  async createShift(input: CreateShiftInput, managerId: string, req?: Request) {
    // Verify branch exists
    const branch = await prisma.branch.findUnique({
      where: { id: input.branch_id },
    });
    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', `Branch '${input.branch_id}' was not found`, 404);
    }

    const shift = await prisma.shift.create({
      data: {
        branch_id: input.branch_id,
        name: input.name,
        start_time: input.start_time,
        end_time: input.end_time,
        check_type: input.check_type ?? CheckType.gps,
        overtime_enabled: input.overtime_enabled,
        overtime_limit_hours: input.overtime_enabled ? input.overtime_limit_hours : 0,
        lunch_deduction_minutes: input.lunch_deduction_minutes,
        is_active: input.is_active,
      },
      include: {
        branch: {
          select: { id: true, name: true, timezone: true },
        },
      },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'SHIFT_CREATED',
      entity: 'shifts',
      entityId: shift.id,
      details: {
        name: shift.name,
        branch_id: shift.branch_id,
        start_time: shift.start_time,
        end_time: shift.end_time,
        check_type: shift.check_type,
      },
      req,
    });

    return enrichShiftWithBranchTimeZone(shift);
  }

  /**
   * List shifts with pagination, search, branch filter, and active/disabled filter.
   */
  async listShifts(query: ListShiftsQuery) {
    const { page, limit, search, branch_id, is_active } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.ShiftWhereInput = {
      deleted_at: null,
    };

    if (branch_id) where.branch_id = branch_id;
    if (is_active !== undefined) where.is_active = is_active;
    if (search) {
      where.name = { contains: search };
    }

    const [total, items] = await Promise.all([
      prisma.shift.count({ where }),
      prisma.shift.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        include: {
          branch: {
            select: { id: true, name: true, timezone: true },
          },
          shift_assignments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  photo_url: true,
                  status: true,
                },
              },
            },
            orderBy: { start_date: 'asc' },
          },
          _count: {
            select: {
              shift_assignments: true,
            },
          },
        },
      }),
    ]);

    const allUserIds = items.flatMap((s: any) =>
      (s.shift_assignments || []).map((a: any) => a.user_id)
    );
    const leaveMap = await getApprovedLeaveDatesByUsers(allUserIds);

    const enrichedItems = items.map((s: any) =>
      enrichShiftWithBranchTimeZone({
        ...s,
        shift_assignments: (s.shift_assignments || []).map((a: any) => ({
          ...a,
          excluded_dates: mergeLeaveExcludedDates(
            a.excluded_dates,
            leaveMap.get(a.user_id),
            a.start_date,
            a.end_date
          ),
        })),
      })
    );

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
   * Get single shift by ID.
   */
  async getShiftById(id: string) {
    const shift = await prisma.shift.findUnique({
      where: { id },
      include: {
        branch: true,
        _count: {
          select: {
            shift_assignments: true,
            attendance_records: true,
          },
        },
      },
    });

    if (!shift) {
      throw new AppError('SHIFT_NOT_FOUND', `Shift with ID '${id}' was not found`, 404);
    }

    return enrichShiftWithBranchTimeZone(shift);
  }

  /**
   * Update shift details.
   */
  async updateShift(
    id: string,
    input: UpdateShiftInput,
    managerId: string,
    req?: Request
  ) {
    await this.getShiftById(id);

    if (input.branch_id) {
      const branch = await prisma.branch.findUnique({
        where: { id: input.branch_id },
      });
      if (!branch) {
        throw new AppError('BRANCH_NOT_FOUND', `Branch '${input.branch_id}' not found`, 404);
      }
    }

    const updateData: Prisma.ShiftUpdateInput = {};

    if (input.name !== undefined) updateData.name = input.name;
    if (input.start_time !== undefined) updateData.start_time = input.start_time;
    if (input.end_time !== undefined) updateData.end_time = input.end_time;
    if (input.check_type !== undefined) updateData.check_type = input.check_type;
    if (input.overtime_enabled !== undefined) updateData.overtime_enabled = input.overtime_enabled;
    if (input.overtime_limit_hours !== undefined)
      updateData.overtime_limit_hours = input.overtime_limit_hours;
    if (input.lunch_deduction_minutes !== undefined)
      updateData.lunch_deduction_minutes = input.lunch_deduction_minutes;
    if (input.is_active !== undefined) updateData.is_active = input.is_active;

    const updated = await prisma.shift.update({
      where: { id },
      data: updateData,
      include: { branch: { select: { id: true, name: true, timezone: true } } },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'SHIFT_UPDATED',
      entity: 'shifts',
      entityId: id,
      details: { updatedFields: input },
      req,
    });

    return enrichShiftWithBranchTimeZone(updated);
  }

  /**
   * Enable or disable a shift.
   */
  async setShiftActive(id: string, isActive: boolean, managerId: string, req?: Request) {
    await this.getShiftById(id);

    const updated = await prisma.shift.update({
      where: { id },
      data: { is_active: isActive },
      include: { branch: { select: { id: true, name: true, timezone: true } } },
    });

    await recordAuditLog({
      userId: managerId,
      action: isActive ? 'SHIFT_ENABLED' : 'SHIFT_DISABLED',
      entity: 'shifts',
      entityId: id,
      details: { is_active: isActive },
      req,
    });

    return enrichShiftWithBranchTimeZone(updated);
  }

  /**
   * Assign shift to one employee or all employees in the branch.
   * Checks for overlapping shifts and creates notification records.
   */
  async assignShift(
    shiftId: string,
    input: AssignShiftInput,
    managerId: string,
    req?: Request
  ) {
    const shift = await this.getShiftById(shiftId);

    const startDate = new Date(input.start_date);
    const endDate = input.end_date && input.end_date.trim() ? new Date(input.end_date) : null;
    const excludedDates = input.excluded_dates || [];

    // Target employees to assign
    let targetUsers: { id: string; name: string; email: string }[] = [];

    if (input.assign_all_branch) {
      targetUsers = await prisma.user.findMany({
        where: {
          branch_id: shift.branch_id,
          status: UserStatus.active,
          role: { not: Role.admin },
        },
        select: { id: true, name: true, email: true },
      });

      if (targetUsers.length === 0) {
        throw new AppError(
          'NO_EMPLOYEES_IN_BRANCH',
          `No active employees found in branch '${shift.branch.name}' to assign`,
          400
        );
      }
    } else if (input.user_id) {
      const user = await prisma.user.findUnique({
        where: { id: input.user_id },
        select: { id: true, name: true, email: true, status: true, role: true },
      });

      if (!user || user.role === Role.admin) {
        throw new AppError('EMPLOYEE_NOT_FOUND', `Employee '${input.user_id}' was not found`, 404);
      }

      if (user.status === UserStatus.suspended) {
        throw new AppError(
          'EMPLOYEE_SUSPENDED',
          `Cannot assign shift to suspended employee '${user.name}'`,
          400
        );
      }

      targetUsers = [user];
    }

    // Overlapping Shift Detection:
    // Check each target employee's existing assignments for schedule overlaps
    for (const employee of targetUsers) {
      const existingAssignments = await prisma.shiftAssignment.findMany({
        where: {
          user_id: employee.id,
          shift: {
            deleted_at: null,
          },
        },
        include: {
          shift: true,
        },
      });

      for (const existing of existingAssignments) {
        // Skip if shift is soft-deleted or missing
        if (!existing.shift || existing.shift.deleted_at) continue;

        // 1. Check if daily shift hours overlap first (fast O(1))
        const timeOverlap = doShiftTimesOverlap(
          shift.start_time,
          shift.end_time,
          existing.shift.start_time,
          existing.shift.end_time
        );
        if (!timeOverlap) continue;

        // 2. Check if there is at least one active (non-excluded) calendar day in common
        const conflictDate = findOverlappingActiveDate(existing, {
          startDate,
          endDate,
          daysOfWeek: input.days_of_week,
          excludedDates,
        });

        if (conflictDate) {
          throw new AppError(
            'OVERLAPPING_SHIFT',
            `Overlapping shift detected for employee '${employee.name}': already assigned to shift '${existing.shift.name}' (${existing.shift.start_time} - ${existing.shift.end_time}) on ${conflictDate}`,
            409
          );
        }
      }
    }

    // Check approved leave dates for target employees
    const startStr = input.start_date.slice(0, 10);
    const endStr = input.end_date && input.end_date.trim() ? input.end_date.slice(0, 10) : undefined;
    const leaveMap = await getApprovedLeaveDatesByUsers(
      targetUsers.map((u) => u.id),
      startStr,
      endStr
    );

    const eligibleEmployees: { employee: { id: string; name: string; email: string }; excluded: string[] }[] = [];
    for (const employee of targetUsers) {
      const empLeaveDates = leaveMap.get(employee.id);
      const mergedExcluded = mergeLeaveExcludedDates(excludedDates, empLeaveDates, startDate, endDate);

      if (endDate) {
        const excludedSet = new Set(mergedExcluded);
        const daysOfWeek =
          Array.isArray(input.days_of_week) && input.days_of_week.length > 0 ? input.days_of_week : null;
        const [sy, sm, sd] = startStr.split('-').map(Number);
        const [ey, em, ed] = (endStr || startStr).split('-').map(Number);
        const cur = new Date(Date.UTC(sy, sm - 1, sd));
        const end = new Date(Date.UTC(ey, em - 1, ed));
        let hasActiveDay = false;
        while (cur <= end) {
          const iso = cur.toISOString().slice(0, 10);
          const dow = cur.getUTCDay();
          if ((!daysOfWeek || daysOfWeek.includes(dow)) && !excludedSet.has(iso)) {
            hasActiveDay = true;
            break;
          }
          cur.setUTCDate(cur.getUTCDate() + 1);
        }

        if (!hasActiveDay) {
          if (input.assign_all_branch) {
            continue;
          }
          throw new AppError(
            'EMPLOYEE_ON_LEAVE',
            `${employee.name} is on approved leave for the selected dates`,
            409
          );
        }
      }

      eligibleEmployees.push({ employee, excluded: mergedExcluded });
    }

    if (eligibleEmployees.length === 0) {
      throw new AppError(
        'NO_AVAILABLE_EMPLOYEES',
        'All active branch guards are on approved leave for the selected dates',
        409
      );
    }

    // Create assignments and notifications
    const createdAssignments = [];

    for (const { employee, excluded: empExcludedDates } of eligibleEmployees) {
      const assignment = await prisma.shiftAssignment.create({
        data: {
          shift_id: shift.id,
          user_id: employee.id,
          start_date: startDate,
          end_date: endDate,
          days_of_week:
            input.days_of_week !== undefined &&
            input.days_of_week !== null &&
            Array.isArray(input.days_of_week) &&
            input.days_of_week.length > 0
              ? input.days_of_week
              : Prisma.JsonNull,
          excluded_dates: empExcludedDates.length > 0 ? empExcludedDates : Prisma.JsonNull,
        },
      });

      // Create Notification record for the employee
      const dateRangeStr = endDate
        ? `from ${input.start_date} to ${input.end_date}`
        : `starting ${input.start_date}`;

      await prisma.notification.create({
        data: {
          user_id: employee.id,
          title: `New Shift Assignment: ${shift.name}`,
          message: `You have been assigned to '${shift.name}' (${shift.start_time} - ${shift.end_time}) ${dateRangeStr} at ${shift.branch.name}.`,
          type: 'shift_assignment',
          data: {
            shift_id: shift.id,
            shift_name: shift.name,
            start_time: shift.start_time,
            end_time: shift.end_time,
            start_date: input.start_date,
            end_date: input.end_date || null,
            excluded_dates: empExcludedDates,
          },
        },
      });

      await notifyPushEvent({
        userIds: [employee.id],
        category: 'shift',
        title: `New Shift Assignment: ${shift.name}`,
        body: `You have been assigned to '${shift.name}' (${shift.start_time} - ${shift.end_time}) ${dateRangeStr} at ${shift.branch.name}.`,
        data: {
          notificationId: `shift_${assignment.id}`,
          category: 'shift',
          targetScreen: 'Shifts',
          entityId: assignment.id,
        },
      });

      await recordAuditLog({
        userId: managerId,
        action: 'SHIFT_ASSIGNED',
        entity: 'shift_assignments',
        entityId: assignment.id,
        details: {
          shift_id: shift.id,
          shift_name: shift.name,
          employee_id: employee.id,
          employee_name: employee.name,
          start_date: input.start_date,
          end_date: input.end_date,
        },
        req,
      });

      createdAssignments.push({
        ...assignment,
        employee_name: employee.name,
        employee_email: employee.email,
      });
    }

    return {
      message: `Shift '${shift.name}' assigned to ${createdAssignments.length} ${createdAssignments.length === 1 ? 'employee' : 'employees'}`,
      assignments: createdAssignments,
    };
  }

  /**
   * Generate demo Excel (.xlsx) template for bulk shift imports.
   */
  generateDemoTemplate(): Buffer {
    const headers = [
      'branch_name_or_id',
      'shift_name',
      'start_time',
      'end_time',
      'overtime_enabled',
      'overtime_limit_hours',
      'lunch_deduction_minutes',
    ];

    const sampleRows = [
      {
        branch_name_or_id: 'RSG Central Headquarters',
        shift_name: 'Morning Gate Shift',
        start_time: '06:00',
        end_time: '14:00',
        overtime_enabled: 'true',
        overtime_limit_hours: 4,
        lunch_deduction_minutes: 30,
      },
      {
        branch_name_or_id: 'RSG Central Headquarters',
        shift_name: 'Overnight Perimeter Patrol',
        start_time: '22:00',
        end_time: '06:00',
        overtime_enabled: 'false',
        overtime_limit_hours: 0,
        lunch_deduction_minutes: 45,
      },
    ];

    const ws = XLSX.utils.json_to_sheet(sampleRows, { header: headers });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Shifts_Template');

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  /**
   * Import shifts from an uploaded Excel (.xlsx) file with row-by-row validation report.
   */
  async importShiftsFromExcel(fileBuffer: Buffer, managerId: string, req?: Request) {
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(fileBuffer, { type: 'buffer' });
    } catch {
      throw new AppError('INVALID_EXCEL_FILE', 'Unable to parse uploaded Excel file', 400);
    }

    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new AppError('EMPTY_WORKBOOK', 'Excel file contains no worksheets', 400);
    }

    const worksheet = workbook.Sheets[firstSheetName];
    const headerRows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1 });
    const headerCells = Array.isArray(headerRows[0]) ? headerRows[0] : [];
    const normalizedHeaders = headerCells.map((h) =>
      String(h ?? '')
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_')
    );

    const rawData = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet);

    if (rawData.length === 0) {
      throw new AppError('EMPTY_SHEET', 'No rows found in the Excel worksheet', 400);
    }

    const legacyCheckTypeHeaderAliases = new Set(['check_type', 'check_in_type']);
    const hasLegacyCheckTypeColumn =
      normalizedHeaders.some((h) => legacyCheckTypeHeaderAliases.has(h)) ||
      rawData.some((row) =>
        Object.keys(row).some((key) =>
          legacyCheckTypeHeaderAliases.has(
            key
              .trim()
              .toLowerCase()
              .replace(/[\s-]+/g, '_')
          )
        )
      );

    const warnings: string[] = [];
    if (hasLegacyCheckTypeColumn) {
      warnings.push('Ignored columns: check_in_type');
    }

    // Cache existing branches for fast lookup
    const allBranches = await prisma.branch.findMany({
      select: { id: true, name: true },
    });

    const branchMap = new Map<string, string>();
    for (const b of allBranches) {
      branchMap.set(b.id.toLowerCase(), b.id);
      branchMap.set(b.name.toLowerCase().trim(), b.id);
    }

    const errors: { row: number; name?: string; errors: string[] }[] = [];
    const validShiftsToCreate: Prisma.ShiftCreateManyInput[] = [];

    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

    for (let i = 0; i < rawData.length; i++) {
      const row = rawData[i];
      const rowNumber = i + 2; // +2 accounting for header row and 1-based indexing
      const rowErrors: string[] = [];

      const branchRef = String(
        row.branch_name_or_id || row['Branch Name or ID'] || row.branch_id || ''
      ).trim();
      const shiftName = String(row.shift_name || row['Shift Name'] || '').trim();
      const startTime = String(row.start_time || row['Start Time'] || '').trim();
      const endTime = String(row.end_time || row['End Time'] || '').trim();
      const overtimeRaw = String(row.overtime_enabled || row['Overtime Enabled'] || 'false')
        .toLowerCase()
        .trim();
      const overtimeLimit = Number(row.overtime_limit_hours || row['Overtime Limit Hours'] || 0);
      const lunchDeduction = Number(row.lunch_deduction_minutes || row['Lunch Deduction Minutes'] || 0);

      // Validate Branch
      const matchedBranchId = branchMap.get(branchRef.toLowerCase());
      if (!matchedBranchId) {
        rowErrors.push(`Branch '${branchRef}' not found`);
      }

      // Validate Name
      if (!shiftName || shiftName.length < 2) {
        rowErrors.push('Shift name must be at least 2 characters');
      }

      // Validate Start & End Times
      if (!timeRegex.test(startTime)) {
        rowErrors.push(`Start time '${startTime}' is invalid (expected HH:mm format)`);
      }
      if (!timeRegex.test(endTime)) {
        rowErrors.push(`End time '${endTime}' is invalid (expected HH:mm format)`);
      }

      // Validate Overtime
      const isOvertime = overtimeRaw === 'true' || overtimeRaw === 'yes' || overtimeRaw === '1';
      if (isOvertime && (overtimeLimit < 1 || overtimeLimit > 50)) {
        rowErrors.push('Overtime limit hours must be between 1 and 50 when overtime is enabled');
      }

      // Validate Lunch Deduction
      if (lunchDeduction < 0) {
        rowErrors.push('Lunch deduction minutes cannot be negative');
      }

      if (rowErrors.length > 0) {
        errors.push({
          row: rowNumber,
          name: shiftName || undefined,
          errors: rowErrors,
        });
      } else if (matchedBranchId) {
        validShiftsToCreate.push({
          branch_id: matchedBranchId,
          name: shiftName,
          start_time: startTime,
          end_time: endTime,
          check_type: CheckType.gps,
          overtime_enabled: isOvertime,
          overtime_limit_hours: isOvertime ? overtimeLimit : 0,
          lunch_deduction_minutes: lunchDeduction,
          is_active: true,
        });
      }
    }

    let importedCount = 0;
    if (validShiftsToCreate.length > 0) {
      const created = await prisma.shift.createMany({
        data: validShiftsToCreate,
      });
      importedCount = created.count;

      await recordAuditLog({
        userId: managerId,
        action: 'SHIFTS_IMPORTED',
        entity: 'shifts',
        details: {
          totalRows: rawData.length,
          importedCount,
          failedCount: errors.length,
          ...(warnings.length > 0 ? { warnings } : {}),
        },
        req,
      });
    }

    return {
      totalRows: rawData.length,
      importedCount,
      failedCount: errors.length,
      warnings,
      errors,
    };
  }

  /**
   * Get employee's personal rota (upcoming and active shift assignments).
   */
  async getEmployeeRota(userId: string) {
    const now = new Date();
    // Query with a 1-day UTC lookback so branches behind UTC still include their local "today"
    const utcYesterday = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 0, 0, 0, 0)
    );
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));

    const assignments = await prisma.shiftAssignment.findMany({
      where: {
        user_id: userId,
        shift: {
          deleted_at: null,
        },
        OR: [
          { end_date: null },
          { end_date: { gte: utcYesterday } },
        ],
      },
      orderBy: {
        start_date: 'asc',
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
    });

    const empLeaveMap = await getApprovedLeaveDatesByUsers([userId]);
    const empLeaveDates = empLeaveMap.get(userId);

    const enrichedAssignments = assignments.map((a: any) => ({
      ...a,
      excluded_dates: mergeLeaveExcludedDates(a.excluded_dates, empLeaveDates, a.start_date, a.end_date),
    }));

    const activeAssignments = enrichedAssignments.filter((a: any) => {
      if (a.end_date && a.end_date < a.start_date) return false;

      const branchTz = resolveTimeZone(a.shift?.branch?.timezone, 'Europe/London');
      const branchTodayStr = getTodayInTimeZone(branchTz, now);
      const branchToday = new Date(`${branchTodayStr}T00:00:00.000Z`);

      if (a.end_date) {
        const endStr = a.end_date.toISOString().slice(0, 10);
        if (endStr < branchTodayStr) return false;
      }

      const excluded = new Set<string>(
        Array.isArray(a.excluded_dates) ? (a.excluded_dates as string[]) : []
      );
      if (excluded.size === 0) return true;

      const aStart = new Date(Math.max(a.start_date.getTime(), branchToday.getTime()));
      const aEndMs = a.end_date ? a.end_date.getTime() : Infinity;
      if (aStart.getTime() > aEndMs) return false;

      const cur = new Date(Date.UTC(aStart.getUTCFullYear(), aStart.getUTCMonth(), aStart.getUTCDate()));
      const endLimitMs = aEndMs === Infinity ? cur.getTime() + 90 * 24 * 60 * 60 * 1000 : aEndMs;
      const endLimitDate = new Date(endLimitMs);
      const endLimit = new Date(Date.UTC(endLimitDate.getUTCFullYear(), endLimitDate.getUTCMonth(), endLimitDate.getUTCDate()));

      const daysOfWeek = Array.isArray(a.days_of_week) && a.days_of_week.length > 0 ? (a.days_of_week as number[]) : null;

      let hasActiveDate = false;
      while (cur <= endLimit) {
        const iso = cur.toISOString().slice(0, 10);
        const dow = cur.getUTCDay();
        if ((!daysOfWeek || daysOfWeek.includes(dow)) && !excluded.has(iso)) {
          hasActiveDate = true;
          break;
        }
        cur.setUTCDate(cur.getUTCDate() + 1);
      }

      return hasActiveDate;
    });

    const rota = activeAssignments.map((a: any) => {
      const startStr =
        a.start_date instanceof Date
          ? a.start_date.toISOString().slice(0, 10)
          : String(a.start_date).slice(0, 10);
      const endStr = a.end_date
        ? a.end_date instanceof Date
          ? a.end_date.toISOString().slice(0, 10)
          : String(a.end_date).slice(0, 10)
        : null;

      const branchTz = a.shift.branch?.timezone
        ? resolveTimeZone(a.shift.branch.timezone, 'Europe/London')
        : null;
      const enrichedBranch = a.shift.branch
        ? enrichBranchWithTimeZone({
            id: a.shift.branch.id,
            name: a.shift.branch.name,
            address: a.shift.branch.address,
            lat: Number(a.shift.branch.lat),
            lng: Number(a.shift.branch.lng),
            radius_m: Number(a.shift.branch.radius_m),
            timezone: a.shift.branch.timezone,
          })
        : undefined;

      return {
        id: a.id,
        assignment_id: a.id,
        shift_id: a.shift_id,
        user_id: a.user_id,
        start_date: startStr,
        end_date: endStr,
        excluded_dates: a.excluded_dates,
        days_of_week: a.days_of_week,
        branchTimeZone: branchTz,
        shift: {
          id: a.shift.id,
          branch_id: a.shift.branch_id,
          name: a.shift.name,
          start_time: a.shift.start_time,
          end_time: a.shift.end_time,
          check_type: a.shift.check_type,
          overtime_enabled: a.shift.overtime_enabled,
          overtime_limit_hours: a.shift.overtime_limit_hours,
          lunch_deduction_minutes: a.shift.lunch_deduction_minutes,
          branchTimeZone: branchTz,
          branch: enrichedBranch,
        },
      };
    });

    // Leave plugin hook: attach leave_days to employee rota without modifying existing rota fields
    let leave_days: Array<{
      id: string;
      leave_type: string;
      leave_type_name: string;
      start_date: string;
      end_date: string;
      is_half_day: boolean;
      status: string;
      dates: string[];
    }> = [];
    try {
      const todayIso = today.toISOString().slice(0, 10);
      const leaves = await prisma.$queryRaw<any[]>`
        SELECT r.id, r.leave_type_id, r.start_date, r.end_date, r.is_half_day, r.status, t.name as leave_type_name, t.key as leave_type_key
        FROM leave_requests r
        JOIN leave_types t ON r.leave_type_id = t.id
        WHERE r.user_id = ${userId}
          AND r.status IN ('pending', 'approved')
          AND r.end_date >= ${todayIso}
        ORDER BY r.start_date ASC
      `;
      leave_days = leaves.map((l: any) => {
        const sStr = typeof l.start_date === 'string' ? l.start_date.slice(0, 10) : l.start_date.toISOString().slice(0, 10);
        const eStr = typeof l.end_date === 'string' ? l.end_date.slice(0, 10) : l.end_date.toISOString().slice(0, 10);
        const dates: string[] = [];
        const [sy, sm, sd] = sStr.split('-').map(Number);
        const [ey, em, ed] = eStr.split('-').map(Number);
        const cur = new Date(Date.UTC(sy, sm - 1, sd));
        const end = new Date(Date.UTC(ey, em - 1, ed));
        while (cur <= end) {
          dates.push(cur.toISOString().slice(0, 10));
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
        return {
          id: l.id,
          leave_type: l.leave_type_key,
          leave_type_name: l.leave_type_name,
          start_date: sStr,
          end_date: eStr,
          is_half_day: Boolean(l.is_half_day),
          status: l.status,
          dates,
        };
      });
    } catch (_err) {
      // Table may not exist yet or leave plugin not initialized
    }

    // Permissions plugin hook: include accepted/assigned same-branch overtime permission covers in rota
    try {
      const yesterdayIso = addDaysPlainDate(today.toISOString().slice(0, 10), -1);
      const assignedPerms = await prisma.$queryRawUnsafe<any[]>(
        `
        SELECT id, request_number, branch_id, shift_id, permission_date, start_time, end_time, hours
        FROM permission_requests
        WHERE assigned_guard_id = ?
          AND status = 'assigned'
          AND branch_id IS NOT NULL
          AND permission_date >= ?
        ORDER BY permission_date ASC, start_time ASC
        `,
        userId,
        yesterdayIso
      );

      for (const perm of assignedPerms) {
        let permShift = perm.shift_id
          ? await prisma.shift.findFirst({
              where: { id: perm.shift_id, deleted_at: null },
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
            })
          : null;

        if (!permShift && perm.branch_id) {
          permShift = await prisma.shift.findFirst({
            where: { branch_id: perm.branch_id, is_active: true, deleted_at: null },
            orderBy: { created_at: 'asc' },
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
          });
        }

        if (!permShift) continue;

        const permBranchTz = permShift.branch?.timezone
          ? resolveTimeZone(permShift.branch.timezone, 'Europe/London')
          : null;
        const permDateStr = String(perm.permission_date).slice(0, 10);
        if (permBranchTz && permDateStr < getTodayInTimeZone(permBranchTz, now)) {
          continue;
        }

        const enrichedPermBranch = permShift.branch
          ? enrichBranchWithTimeZone({
              id: permShift.branch.id,
              name: permShift.branch.name,
              address: permShift.branch.address,
              lat: Number(permShift.branch.lat),
              lng: Number(permShift.branch.lng),
              radius_m: Number(permShift.branch.radius_m),
              timezone: permShift.branch.timezone,
            })
          : undefined;

        rota.push({
          id: `perm-ot-${perm.id}`,
          assignment_id: `perm-ot-${perm.id}`,
          shift_id: permShift.id,
          user_id: userId,
          start_date: permDateStr,
          end_date: permDateStr,
          excluded_dates: [],
          days_of_week: null,
          branchTimeZone: permBranchTz,
          is_overtime_cover: true,
          permission_id: perm.id,
          permission_request_number: perm.request_number,
          shift: {
            id: permShift.id,
            branch_id: permShift.branch_id,
            name: `${permShift.name} (Overtime Cover)`,
            start_time: perm.start_time,
            end_time: perm.end_time,
            check_type: permShift.check_type,
            overtime_enabled: true,
            overtime_limit_hours: Number(perm.hours ?? permShift.overtime_limit_hours ?? 0),
            lunch_deduction_minutes: 0,
            branchTimeZone: permBranchTz,
            branch: enrichedPermBranch,
          },
        } as any);
      }
    } catch (_err) {
      // Permissions table may not exist yet or permissions plugin not initialized
    }

    return { rota, leave_days };
  }

  /**
   * Remove an employee from a shift assignment.
   * - scope: 'single_day' -> adds date to excluded_dates JSON array.
   * - scope: 'future_days' -> sets end_date to the day before the date, keeping all past days intact.
   * Records an immutable audit log entry for shift history.
   */
  async removeShiftAssignment(
    shiftId: string,
    assignmentId: string,
    input: RemoveAssignmentInput,
    managerId: string,
    req?: Request
  ) {
    const assignment = await prisma.shiftAssignment.findUnique({
      where: { id: assignmentId },
      include: {
        shift: {
          include: {
            branch: { select: { id: true, name: true } },
          },
        },
        user: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (!assignment || assignment.shift_id !== shiftId) {
      throw new AppError('ASSIGNMENT_NOT_FOUND', 'Shift assignment record not found', 404);
    }

    const targetDateStr = input.date; // e.g. '2026-11-17'
    let updatedAssignment;

    if (input.scope === 'single_day') {
      const currentExcluded: string[] = Array.isArray(assignment.excluded_dates)
        ? [...(assignment.excluded_dates as string[])]
        : [];

      if (!currentExcluded.includes(targetDateStr)) {
        currentExcluded.push(targetDateStr);
      }

      updatedAssignment = await prisma.shiftAssignment.update({
        where: { id: assignmentId },
        data: {
          excluded_dates: currentExcluded,
        },
      });
    } else {
      // 'future_days': targetDate and all coming days are removed; past days kept.
      const [y, m, d] = targetDateStr.split('-').map(Number);
      const targetDateObj = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
      // End date becomes the day before the target date at 23:59:59.999 UTC
      const dayBefore = new Date(targetDateObj.getTime() - 24 * 60 * 60 * 1000);
      dayBefore.setUTCHours(23, 59, 59, 999);

      updatedAssignment = await prisma.shiftAssignment.update({
        where: { id: assignmentId },
        data: {
          end_date: dayBefore,
        },
      });
    }

    // Manager info for audit log
    const manager = await prisma.user.findUnique({
      where: { id: managerId },
      select: { name: true },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'SHIFT_ASSIGNMENT_REMOVED',
      entity: 'shift_assignments',
      entityId: assignment.id,
      details: {
        shift_id: assignment.shift.id,
        shift_name: assignment.shift.name,
        branch_id: assignment.shift.branch_id,
        branch_name: assignment.shift.branch?.name,
        start_time: assignment.shift.start_time,
        end_time: assignment.shift.end_time,
        employee_id: assignment.user.id,
        employee_name: assignment.user.name,
        employee_email: assignment.user.email,
        scope: input.scope,
        date: targetDateStr,
        reason: input.reason || null,
        performed_by_name: manager?.name || 'Administrator',
      },
      req,
    });

    return {
      message: `Removed ${assignment.user.name} from shift '${assignment.shift.name}' (${
        input.scope === 'single_day' ? `only on ${targetDateStr}` : `from ${targetDateStr} onwards`
      })`,
      assignment: updatedAssignment,
    };
  }

  /**
   * Soft-delete a shift.
   * Does NOT remove the record from the database.
   * Checks whether attendance records exist for today. If yes, disallows deletion.
   * Records an audit log entry with assigned employees and reason.
   */
  async deleteShift(shiftId: string, input: DeleteShiftInput, managerId: string, req?: Request) {
    const shift = await prisma.shift.findUnique({
      where: { id: shiftId },
      include: {
        branch: { select: { id: true, name: true, timezone: true } },
        shift_assignments: {
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    if (!shift) {
      throw new AppError('SHIFT_NOT_FOUND', `Shift with ID '${shiftId}' was not found`, 404);
    }

    if (shift.deleted_at) {
      throw new AppError('SHIFT_ALREADY_DELETED', 'Shift is already deleted', 400);
    }

    // Check attendance for today in the shift's BRANCH time zone
    const now = new Date();
    const branchTz = resolveTimeZone(shift.branch?.timezone, 'Europe/London');
    const branchTodayStr = getTodayInTimeZone(branchTz, now);
    const { startUtc: todayStart, endUtc: todayEnd } = getDayBoundsUtc(branchTodayStr, branchTz);

    const todayAttendance = await prisma.attendance.findFirst({
      where: {
        shift_id: shiftId,
        OR: [
          { check_in_at: { gte: todayStart, lte: todayEnd } },
          { created_at: { gte: todayStart, lte: todayEnd } },
          { device_time: { gte: todayStart, lte: todayEnd } },
        ],
      },
    });

    if (todayAttendance) {
      throw new AppError(
        'SHIFT_HAS_ATTENDANCE_TODAY',
        'Cannot delete a shift that has attendance records for today. You may delete it after today.',
        400
      );
    }

    const assignedEmployees = (shift.shift_assignments || []).map((a: any) => ({
      id: a.user?.id,
      name: a.user?.name,
      email: a.user?.email,
    }));

    const manager = await prisma.user.findUnique({
      where: { id: managerId },
      select: { name: true },
    });

    const updated = await prisma.shift.update({
      where: { id: shiftId },
      data: {
        deleted_at: new Date(),
        deleted_by: managerId,
        delete_reason: input.reason || null,
      },
      include: {
        branch: { select: { id: true, name: true, timezone: true } },
      },
    });

    // Delete all shift assignments associated with this soft-deleted shift to prevent false overlap conflicts
    await prisma.shiftAssignment.deleteMany({
      where: { shift_id: shiftId },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'SHIFT_DELETED',
      entity: 'shifts',
      entityId: shift.id,
      details: {
        shift_id: shift.id,
        shift_name: shift.name,
        branch_id: shift.branch_id,
        branch_name: shift.branch?.name,
        branch_timezone: branchTz,
        start_time: shift.start_time,
        end_time: shift.end_time,
        reason: input.reason || null,
        assigned_employees: assignedEmployees,
        performed_by_name: manager?.name || 'Administrator',
      },
      req,
    });

    return {
      message: `Shift '${shift.name}' has been deleted and archived to Shift History`,
      shift: enrichShiftWithBranchTimeZone(updated),
    };
  }

  /**
   * Restore a soft-deleted shift back into active rotation.
   */
  async restoreShift(shiftId: string, managerId: string, req?: Request) {
    const shift = await prisma.shift.findUnique({
      where: { id: shiftId },
      include: {
        branch: { select: { id: true, name: true, timezone: true } },
      },
    });

    if (!shift) {
      throw new AppError('SHIFT_NOT_FOUND', `Shift with ID '${shiftId}' was not found`, 404);
    }

    if (!shift.deleted_at) {
      throw new AppError('SHIFT_NOT_DELETED', 'Shift is not deleted', 400);
    }

    const manager = await prisma.user.findUnique({
      where: { id: managerId },
      select: { name: true },
    });

    const restored = await prisma.shift.update({
      where: { id: shiftId },
      data: {
        deleted_at: null,
        deleted_by: null,
        delete_reason: null,
      },
      include: {
        branch: { select: { id: true, name: true, timezone: true } },
      },
    });

    const restoreBranchTz = resolveTimeZone(shift.branch?.timezone, 'Europe/London');

    await recordAuditLog({
      userId: managerId,
      action: 'SHIFT_RESTORED',
      entity: 'shifts',
      entityId: shift.id,
      details: {
        shift_id: shift.id,
        shift_name: shift.name,
        branch_id: shift.branch_id,
        branch_name: shift.branch?.name,
        branch_timezone: restoreBranchTz,
        start_time: shift.start_time,
        end_time: shift.end_time,
        performed_by_name: manager?.name || 'Administrator',
      },
      req,
    });

    return {
      message: `Shift '${restored.name}' restored successfully`,
      shift: enrichShiftWithBranchTimeZone(restored),
    };
  }

  /**
   * Retrieve immutable shift history (deleted shifts and removed assignments).
   * Supports filtering by date and search query.
   */
  async getShiftHistory(query: ShiftHistoryQuery) {
    const { page, limit, search, date, type } = query;
    const skip = (page - 1) * limit;

    const actionList: string[] = [];
    if (type === 'shift_deleted') {
      actionList.push('SHIFT_DELETED');
    } else if (type === 'assignment_removed') {
      actionList.push('SHIFT_ASSIGNMENT_REMOVED');
    } else {
      actionList.push('SHIFT_DELETED', 'SHIFT_ASSIGNMENT_REMOVED', 'SHIFT_RESTORED');
    }

    const where: Prisma.AuditLogWhereInput = {
      action: { in: actionList },
    };

    if (date) {
      const [y, m, d] = date.split('-').map(Number);
      const startOfDay = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
      const endOfDay = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
      where.created_at = {
        gte: startOfDay,
        lte: endOfDay,
      };
    }

    const [total, rawLogs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
        },
      }),
    ]);

    // Fetch live shift deleted status for all shift IDs in logs
    const shiftIds = Array.from(
      new Set(
        rawLogs
          .map((log: any) => {
            const details = (log.details as any) || {};
            return details.shift_id || (log.entity === 'shifts' ? log.entity_id : null);
          })
          .filter(Boolean)
      )
    ) as string[];

    const shifts = await prisma.shift.findMany({
      where: { id: { in: shiftIds } },
      select: {
        id: true,
        deleted_at: true,
        branch_id: true,
        branch: { select: { id: true, timezone: true } },
      },
    });
    const shiftDeletedMap = new Map<string, boolean>();
    const shiftBranchTzMap = new Map<string, string>();
    shifts.forEach((s) => {
      shiftDeletedMap.set(s.id, Boolean(s.deleted_at));
      if (s.branch?.timezone) {
        shiftBranchTzMap.set(s.id, resolveTimeZone(s.branch.timezone, 'Europe/London'));
      }
    });

    const branchIds = Array.from(
      new Set(
        rawLogs
          .map((log: any) => ((log.details as any) || {}).branch_id)
          .filter(Boolean)
      )
    ) as string[];
    const branchTzMap = new Map<string, string>();
    if (branchIds.length > 0) {
      const branchRows = await prisma.branch.findMany({
        where: { id: { in: branchIds } },
        select: { id: true, timezone: true },
      });
      for (const b of branchRows) {
        branchTzMap.set(b.id, resolveTimeZone(b.timezone, 'Europe/London'));
      }
    }

    const items = rawLogs.map((log: any) => {
      const details = (log.details as any) || {};
      const shiftId = details.shift_id || (log.entity === 'shifts' ? log.entity_id : null);
      const isShiftDeleted = shiftId ? shiftDeletedMap.get(shiftId) ?? false : false;
      const branchTimeZone =
        (details.branch_id && branchTzMap.get(details.branch_id)) ||
        (shiftId && shiftBranchTzMap.get(shiftId)) ||
        (details.branch_timezone ? resolveTimeZone(details.branch_timezone, 'Europe/London') : null);
      const branchTimeZoneLabel = branchTimeZone
        ? getTimeZoneShortLabel(branchTimeZone, new Date(log.created_at))
        : null;

      // Extract employee name(s)
      let employeeName = details.employee_name || '—';
      if (!details.employee_name && details.assigned_employees) {
        if (Array.isArray(details.assigned_employees) && details.assigned_employees.length > 0) {
          employeeName = details.assigned_employees.map((e: any) => e.name || e).join(', ');
        } else {
          employeeName = 'None';
        }
      }

      return {
        id: log.id,
        action: log.action,
        created_at: log.created_at,
        performed_by: details.performed_by_name || log.user?.name || log.user?.email || 'Administrator',
        shift_id: shiftId,
        shift_name: details.shift_name || '—',
        branch_id: details.branch_id || null,
        branch_name: details.branch_name || '—',
        branchTimeZone,
        branchTimeZoneLabel,
        start_time: details.start_time,
        end_time: details.end_time,
        time: details.start_time && details.end_time ? `${details.start_time} - ${details.end_time}` : '—',
        employee_name: employeeName,
        reason: details.reason || '—',
        scope: details.scope || null,
        target_date: details.date || null,
        is_shift_deleted: isShiftDeleted,
      };
    });

    let filteredItems = items;
    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      filteredItems = items.filter(
        (item) =>
          item.shift_name.toLowerCase().includes(q) ||
          item.branch_name.toLowerCase().includes(q) ||
          item.employee_name.toLowerCase().includes(q) ||
          item.performed_by.toLowerCase().includes(q) ||
          item.reason.toLowerCase().includes(q)
      );
    }

    return {
      items: filteredItems,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }
}

export const shiftService = new ShiftService();
