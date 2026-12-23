import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import {
  AvailableCoverGuard,
  HalfDayPeriod,
  PermissionDurationType,
  PermissionRequest,
  PermissionResponseItem,
  PermissionStatus,
} from './types';

class AppError extends Error {
  code: string;
  statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function computeDurationHours(startTime: string, endTime: string): number {
  const startMin = timeToMinutes(startTime);
  let endMin = timeToMinutes(endTime);
  if (endMin <= startMin) {
    endMin += 24 * 60; // overnight wrap
  }
  return Math.round(((endMin - startMin) / 60) * 100) / 100;
}

function toSegments(startMin: number, endMin: number): Array<[number, number]> {
  if (endMin > startMin) {
    return [[startMin, endMin]];
  }
  // Overnight shift/window: [start, 1440] and [0, end]
  return [
    [startMin, 24 * 60],
    [0, endMin],
  ];
}

function windowsOverlap(
  aStartStr: string,
  aEndStr: string,
  bStartStr: string,
  bEndStr: string
): boolean {
  const aSegs = toSegments(timeToMinutes(aStartStr), timeToMinutes(aEndStr));
  const bSegs = toSegments(timeToMinutes(bStartStr), timeToMinutes(bEndStr));
  for (const [as, ae] of aSegs) {
    for (const [bs, be] of bSegs) {
      if (as < be && bs < ae) {
        return true;
      }
    }
  }
  return false;
}

function isAssignmentActiveOnDate(
  assignment: {
    start_date: Date;
    end_date: Date | null;
    days_of_week: unknown;
    excluded_dates: unknown;
  },
  dateStr: string
): boolean {
  const startStr = assignment.start_date.toISOString().slice(0, 10);
  if (dateStr < startStr) return false;
  if (assignment.end_date) {
    const endStr = assignment.end_date.toISOString().slice(0, 10);
    if (dateStr > endStr) return false;
  }
  if (Array.isArray(assignment.excluded_dates) && assignment.excluded_dates.includes(dateStr)) {
    return false;
  }
  if (Array.isArray(assignment.days_of_week) && assignment.days_of_week.length > 0) {
    const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
    if (!assignment.days_of_week.includes(dow)) return false;
  }
  return true;
}

function generateRequestNumber(): string {
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `PRM-${ymd}-${rand}`;
}

async function notifyUsers(
  userIds: string[],
  title: string,
  message: string,
  type: string,
  data: Record<string, unknown>
): Promise<void> {
  if (userIds.length === 0) return;
  await prisma.notification.createMany({
    data: userIds.map((uid) => ({
      user_id: uid,
      title,
      message,
      type,
      data: data as any,
      is_read: false,
    })),
  });
}

async function getBranchManagersAndAdmins(branchId: string | null): Promise<string[]> {
  const managers = await prisma.user.findMany({
    where: {
      status: 'active',
      OR: [
        { role: 'admin' },
        {
          AND: [
            { OR: [{ role: 'manager' }, { managerial_access: true }] },
            branchId ? { OR: [{ branch_id: branchId }, { branch_id: null }] } : {},
          ],
        },
      ],
    },
    select: { id: true },
  });
  return managers.map((m) => m.id);
}

async function escalateToLeaveRequestIfEnabled(perm: {
  id: string;
  request_number: string;
  user_id: string;
  branch_id: string | null;
  permission_date: string;
  start_time: string;
  end_time: string;
  hours: number;
  reason: string;
}): Promise<void> {
  try {
    const types = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM leave_types WHERE is_active = TRUE ORDER BY CASE WHEN \`key\` = 'casual' THEN 0 ELSE 1 END, sort_order ASC LIMIT 1`
    );
    if (!types.length) return;
    const leaveReqId = `PRM-LV-${perm.request_number}`;
    const existing = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM leave_requests WHERE request_number = ? LIMIT 1`,
      leaveReqId
    );
    if (existing.length > 0) return;

    await prisma.$executeRawUnsafe(
      `
      INSERT INTO leave_requests (
        id, request_number, user_id, branch_id, leave_type_id,
        start_date, end_date, is_half_day, half_day_period, days_count,
        reason, status, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, ?, ?, ?, 'pending', ?)
      `,
      crypto.randomUUID(),
      leaveReqId,
      perm.user_id,
      perm.branch_id,
      types[0].id,
      perm.permission_date,
      perm.permission_date,
      `${perm.start_time}-${perm.end_time}`,
      0.5,
      `[Permission ${perm.hours}h: ${perm.start_time}-${perm.end_time}] ${perm.reason}`,
      `esc-${perm.id}`
    );
  } catch {
    // Leave plugin tables may not exist if leave plugin is disabled; ignore safely
  }
}

function mapRow(row: any): PermissionRequest {
  return {
    id: row.id,
    request_number: row.request_number,
    user_id: row.user_id,
    branch_id: row.branch_id ?? null,
    shift_id: row.shift_id ?? null,
    duration_type: row.duration_type as PermissionDurationType,
    permission_date: row.permission_date,
    start_time: row.start_time,
    end_time: row.end_time,
    hours: Number(row.hours),
    half_day_period: (row.half_day_period as HalfDayPeriod) ?? null,
    reason: row.reason,
    status: row.status as PermissionStatus,
    assigned_guard_id: row.assigned_guard_id ?? null,
    assignment_source: row.assignment_source ?? null,
    assigned_by: row.assigned_by ?? null,
    assigned_at: row.assigned_at ? new Date(row.assigned_at).toISOString() : null,
    admin_note: row.admin_note ?? null,
    reviewed_by: row.reviewed_by ?? null,
    reviewed_at: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
    cancelled_at: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
    request_id: row.request_id ?? null,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
    guard_name: row.guard_name,
    guard_email: row.guard_email ?? null,
    guard_phone: row.guard_phone ?? null,
    branch_name: row.branch_name ?? null,
    shift_name: row.shift_name ?? null,
    shift_start_time: row.shift_start_time ?? null,
    shift_end_time: row.shift_end_time ?? null,
    assigned_guard_name: row.assigned_guard_name ?? null,
    assigned_guard_phone: row.assigned_guard_phone ?? null,
    assigned_by_name: row.assigned_by_name ?? null,
    is_overtime: row.status === 'assigned' && Boolean(row.assigned_guard_id),
    overtime_hours:
      row.status === 'assigned' && Boolean(row.assigned_guard_id)
        ? Number(row.hours)
        : 0,
    my_response_status: row.my_response_status ?? null,
    my_response_note: row.my_response_note ?? null,
  };
}

const BASE_SELECT = `
  SELECT
    pr.*,
    u.name AS guard_name,
    u.email AS guard_email,
    u.phone AS guard_phone,
    b.name AS branch_name,
    s.name AS shift_name,
    s.start_time AS shift_start_time,
    s.end_time AS shift_end_time,
    ag.name AS assigned_guard_name,
    ag.phone AS assigned_guard_phone,
    ab.name AS assigned_by_name
  FROM permission_requests pr
  JOIN users u ON pr.user_id = u.id
  LEFT JOIN branches b ON pr.branch_id = b.id
  LEFT JOIN shifts s ON pr.shift_id = s.id
  LEFT JOIN users ag ON pr.assigned_guard_id = ag.id
  LEFT JOIN users ab ON pr.assigned_by = ab.id
`;

export const permissionsService = {
  async getResponsesForPermission(permissionId: string): Promise<PermissionResponseItem[]> {
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `
      SELECT
        presp.*,
        u.name AS guard_name,
        u.phone AS guard_phone
      FROM permission_responses presp
      JOIN users u ON presp.guard_id = u.id
      WHERE presp.permission_id = ?
      ORDER BY presp.created_at ASC
      `,
      permissionId
    );
    return rows.map((r) => ({
      id: r.id,
      permission_id: r.permission_id,
      guard_id: r.guard_id,
      guard_name: r.guard_name,
      guard_phone: r.guard_phone ?? null,
      status: r.status,
      response_note: r.response_note ?? null,
      responded_at: r.responded_at ? new Date(r.responded_at).toISOString() : null,
      created_at: new Date(r.created_at).toISOString(),
    }));
  },

  async getById(id: string, includeResponses = true): Promise<PermissionRequest | null> {
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `${BASE_SELECT} WHERE pr.id = ? LIMIT 1`,
      id
    );
    if (!rows.length) return null;
    const item = mapRow(rows[0]);
    if (includeResponses) {
      item.responses = await this.getResponsesForPermission(id);
    }
    return item;
  },

  async createPermissionRequest(
    userId: string,
    input: {
      duration_type: PermissionDurationType;
      permission_date: string;
      shift_id?: string | null;
      start_time: string;
      end_time: string;
      hours?: number;
      half_day_period?: HalfDayPeriod | null;
      reason: string;
      request_id?: string | null;
    }
  ): Promise<PermissionRequest> {
    // 1. Idempotency check
    if (input.request_id) {
      const existing = await prisma.$queryRawUnsafe<any[]>(
        `SELECT id FROM permission_requests WHERE request_id = ? LIMIT 1`,
        input.request_id
      );
      if (existing.length > 0) {
        const found = await this.getById(existing[0].id);
        if (found) return found;
      }
    }

    // 2. Load requester
    const requester = await prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });
    if (!requester) {
      throw new AppError('NOT_FOUND', 'User not found', 404);
    }

    // 3. Resolve shift & branch
    let shiftId = input.shift_id ?? null;
    let branchId = requester.branch_id ?? null;
    let shiftName: string | null = null;

    if (shiftId) {
      const shift = await prisma.shift.findUnique({ where: { id: shiftId } });
      if (!shift) {
        throw new AppError('NOT_FOUND', 'Shift not found', 404);
      }
      if (!branchId) branchId = shift.branch_id;
      shiftName = shift.name;
    } else {
      // Auto-detect requester's shift on permission_date if assigned
      const assignments = await prisma.shiftAssignment.findMany({
        where: { user_id: userId },
        include: { shift: true },
      });
      const activeToday = assignments.find((a) =>
        isAssignmentActiveOnDate(a, input.permission_date)
      );
      if (activeToday) {
        shiftId = activeToday.shift_id;
        shiftName = activeToday.shift.name;
        if (!branchId) branchId = activeToday.shift.branch_id;
      }
    }

    const hours =
      input.hours ?? computeDurationHours(input.start_time, input.end_time);
    if (hours <= 0 || hours > 12) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Permission duration must be between 0.5 and 12 hours',
        400
      );
    }

    // 4. Find eligible same-branch guards ONLY (other guards in the exact same branch)
    let eligibleGuardIds: string[] = [];
    if (branchId) {
      const branchGuards = await prisma.user.findMany({
        where: {
          status: 'active',
          role: 'employee',
          id: { not: userId },
          branch_id: branchId,
        },
        include: {
          shift_assignments: {
            include: { shift: true },
          },
        },
      });

      eligibleGuardIds = branchGuards
        .filter((guard) => {
          const shiftsOnDate = guard.shift_assignments.filter((a) =>
            isAssignmentActiveOnDate(a, input.permission_date)
          );
          // Exclude guards already on the exact same shift on this date;
          // guards on other shifts (e.g., Night Shift vs Morning Shift) or off-duty are eligible for overtime cover.
          if (shiftId) {
            const onSameShift = shiftsOnDate.some((a) => a.shift_id === shiftId);
            return !onSameShift;
          }
          const hasFullOverlap = shiftsOnDate.some((a) =>
            windowsOverlap(
              a.shift.start_time,
              a.shift.end_time,
              input.start_time,
              input.end_time
            )
          );
          return !hasFullOverlap;
        })
        .map((g) => g.id);
    }

    const initialStatus: PermissionStatus =
      eligibleGuardIds.length > 0 ? 'pending_guard' : 'needs_admin';

    const id = crypto.randomUUID();
    const requestNumber = generateRequestNumber();

    await prisma.$executeRawUnsafe(
      `
      INSERT INTO permission_requests (
        id, request_number, user_id, branch_id, shift_id,
        duration_type, permission_date, start_time, end_time, hours,
        half_day_period, reason, status, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      id,
      requestNumber,
      userId,
      branchId,
      shiftId,
      input.duration_type,
      input.permission_date,
      input.start_time,
      input.end_time,
      hours,
      input.duration_type === 'half_day' ? (input.half_day_period ?? 'first_half') : null,
      input.reason,
      initialStatus,
      input.request_id ?? null
    );

    const branchLabel = requester.branch?.name ?? 'your branch';
    const shiftLabel = shiftName ? ` (${shiftName})` : '';
    const durationLabel =
      input.duration_type === 'half_day'
        ? `Half Day (${input.start_time}-${input.end_time})`
        : `${hours}h (${input.start_time}-${input.end_time})`;

    if (eligibleGuardIds.length > 0) {
      // Create response records for each eligible same-branch guard
      for (const guardId of eligibleGuardIds) {
        await prisma.$executeRawUnsafe(
          `
          INSERT INTO permission_responses (id, permission_id, guard_id, status)
          VALUES (?, ?, ?, 'pending')
          `,
          crypto.randomUUID(),
          id,
          guardId
        );
      }

      await notifyUsers(
        eligibleGuardIds,
        'Overtime Cover Request',
        `${requester.name}${shiftLabel} requested ${durationLabel} permission on ${input.permission_date} at ${branchLabel}. You can cover this as overtime — Accept or Reject.`,
        'permission_request',
        {
          permission_id: id,
          request_number: requestNumber,
          branch_id: branchId,
          permission_date: input.permission_date,
          start_time: input.start_time,
          end_time: input.end_time,
          duration_type: input.duration_type,
          hours,
        }
      );
    } else {
      // No eligible same-branch guard found -> escalate straight to admin & leave queue
      await escalateToLeaveRequestIfEnabled({
        id,
        request_number: requestNumber,
        user_id: userId,
        branch_id: branchId,
        permission_date: input.permission_date,
        start_time: input.start_time,
        end_time: input.end_time,
        hours,
        reason: input.reason,
      });
      const managerIds = await getBranchManagersAndAdmins(branchId);
      await notifyUsers(
        managerIds,
        'Permission Needs Admin Assignment',
        `${requester.name}${shiftLabel} requested ${durationLabel} permission on ${input.permission_date} at ${branchLabel}. No same-branch guard is available; please assign a guard.`,
        'permission_needs_admin',
        {
          permission_id: id,
          request_number: requestNumber,
          branch_id: branchId,
          permission_date: input.permission_date,
        }
      );
    }

    const created = await this.getById(id);
    if (!created) {
      throw new AppError('INTERNAL_ERROR', 'Failed to load created permission request', 500);
    }
    return created;
  },

  async getMyRequests(userId: string): Promise<PermissionRequest[]> {
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `
      ${BASE_SELECT}
      WHERE pr.user_id = ?
      ORDER BY pr.created_at DESC
      LIMIT 100
      `,
      userId
    );
    return rows.map(mapRow);
  },

  async getIncomingRequestsForGuard(guardId: string): Promise<PermissionRequest[]> {
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `
      SELECT
        pr.*,
        u.name AS guard_name,
        u.email AS guard_email,
        u.phone AS guard_phone,
        b.name AS branch_name,
        s.name AS shift_name,
        s.start_time AS shift_start_time,
        s.end_time AS shift_end_time,
        ag.name AS assigned_guard_name,
        ag.phone AS assigned_guard_phone,
        ab.name AS assigned_by_name,
        presp.status AS my_response_status,
        presp.response_note AS my_response_note
      FROM permission_requests pr
      JOIN users u ON pr.user_id = u.id
      JOIN users u_guard ON u_guard.id = ?
      LEFT JOIN permission_responses presp
        ON presp.permission_id = pr.id AND presp.guard_id = u_guard.id
      LEFT JOIN branches b ON pr.branch_id = b.id
      LEFT JOIN shifts s ON pr.shift_id = s.id
      LEFT JOIN users ag ON pr.assigned_guard_id = ag.id
      LEFT JOIN users ab ON pr.assigned_by = ab.id
      WHERE (presp.guard_id = u_guard.id OR pr.assigned_guard_id = u_guard.id)
        AND u_guard.branch_id IS NOT NULL
        AND pr.branch_id = u_guard.branch_id
      ORDER BY
        CASE WHEN presp.status = 'pending' AND pr.status = 'pending_guard' THEN 0 ELSE 1 END,
        pr.created_at DESC
      LIMIT 100
      `,
      guardId
    );
    return rows.map(mapRow);
  },

  async respondToPermission(
    permissionId: string,
    guardId: string,
    action: 'accept' | 'decline',
    note?: string | null
  ): Promise<PermissionRequest> {
    const perm = await this.getById(permissionId, false);
    if (!perm) {
      throw new AppError('NOT_FOUND', 'Permission request not found', 404);
    }

    if (perm.user_id === guardId) {
      throw new AppError('FORBIDDEN', 'You cannot respond to your own permission request', 403);
    }

    const respRows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM permission_responses WHERE permission_id = ? AND guard_id = ? LIMIT 1`,
      permissionId,
      guardId
    );
    if (!respRows.length) {
      throw new AppError('FORBIDDEN', 'You were not notified for this permission request', 403);
    }

    if (perm.status !== 'pending_guard') {
      throw new AppError(
        'CONFLICT',
        `This permission request is already ${perm.status.replace('_', ' ')}`,
        409
      );
    }

    const guard = await prisma.user.findUnique({
      where: { id: guardId },
      select: { id: true, name: true, branch_id: true },
    });
    if (!guard) {
      throw new AppError('NOT_FOUND', 'Guard not found', 404);
    }

    if (action === 'accept') {
      if (!perm.branch_id || !guard.branch_id || guard.branch_id !== perm.branch_id) {
        throw new AppError(
          'FORBIDDEN',
          'Only guards from the same branch can take this permission as overtime',
          403
        );
      }
      await prisma.$transaction(async (tx) => {
        const updatedCount = await tx.$executeRawUnsafe(
          `
          UPDATE permission_requests
          SET status = 'assigned',
              assigned_guard_id = ?,
              assignment_source = 'guard_accepted',
              assigned_by = ?,
              assigned_at = UTC_TIMESTAMP()
          WHERE id = ? AND status = 'pending_guard'
          `,
          guardId,
          guardId,
          permissionId
        );

        if (!updatedCount) {
          throw new AppError(
            'CONFLICT',
            'This permission request was already accepted or closed',
            409
          );
        }

        await tx.$executeRawUnsafe(
          `
          UPDATE permission_responses
          SET status = 'accepted', response_note = ?, responded_at = UTC_TIMESTAMP()
          WHERE permission_id = ? AND guard_id = ?
          `,
          note ?? null,
          permissionId,
          guardId
        );

        await tx.$executeRawUnsafe(
          `
          UPDATE permission_responses
          SET status = 'expired'
          WHERE permission_id = ? AND guard_id != ? AND status = 'pending'
          `,
          permissionId,
          guardId
        );
      });

      // Notify requesting guard
      await notifyUsers(
        [perm.user_id],
        'Permission Request Accepted',
        `${guard.name} accepted your permission request (${perm.request_number}) on ${perm.permission_date} (${perm.start_time}-${perm.end_time}).`,
        'permission_assigned',
        {
          permission_id: permissionId,
          request_number: perm.request_number,
          assigned_guard_id: guardId,
          assigned_guard_name: guard.name,
        }
      );

      // Notify branch managers for visibility
      const managerIds = await getBranchManagersAndAdmins(perm.branch_id);
      await notifyUsers(
        managerIds,
        'Overtime Cover Accepted',
        `${guard.name} accepted ${perm.guard_name}'s permission (${perm.request_number}) as overtime on ${perm.permission_date} (${perm.start_time}-${perm.end_time}).`,
        'permission_assigned',
        {
          permission_id: permissionId,
          request_number: perm.request_number,
          assigned_guard_id: guardId,
        }
      );
    } else {
      // Decline
      if (respRows[0].status !== 'pending') {
        throw new AppError('CONFLICT', 'You have already responded to this request', 409);
      }

      await prisma.$executeRawUnsafe(
        `
        UPDATE permission_responses
        SET status = 'declined', response_note = ?, responded_at = UTC_TIMESTAMP()
        WHERE permission_id = ? AND guard_id = ?
        `,
        note ?? null,
        permissionId,
        guardId
      );

      const pendingRows = await prisma.$queryRawUnsafe<any[]>(
        `SELECT COUNT(*) AS cnt FROM permission_responses WHERE permission_id = ? AND status = 'pending'`,
        permissionId
      );
      const remainingPending = Number(pendingRows[0]?.cnt ?? 0);

      if (remainingPending === 0) {
        await prisma.$executeRawUnsafe(
          `
          UPDATE permission_requests
          SET status = 'needs_admin'
          WHERE id = ? AND status = 'pending_guard'
          `,
          permissionId
        );

        await escalateToLeaveRequestIfEnabled({
          id: permissionId,
          request_number: perm.request_number,
          user_id: perm.user_id,
          branch_id: perm.branch_id,
          permission_date: perm.permission_date,
          start_time: perm.start_time,
          end_time: perm.end_time,
          hours: perm.hours,
          reason: perm.reason,
        });

        const managerIds = await getBranchManagersAndAdmins(perm.branch_id);
        await notifyUsers(
          managerIds,
          'Permission Needs Admin Assignment',
          `Notified guards declined ${perm.guard_name}'s permission (${perm.request_number}) on ${perm.permission_date} (${perm.start_time}-${perm.end_time}). Please assign another guard.`,
          'permission_needs_admin',
          {
            permission_id: permissionId,
            request_number: perm.request_number,
            branch_id: perm.branch_id,
            permission_date: perm.permission_date,
          }
        );
      }
    }

    const updated = await this.getById(permissionId);
    if (!updated) {
      throw new AppError('INTERNAL_ERROR', 'Failed to reload permission request', 500);
    }
    return updated;
  },

  async listRequestsForManager(
    manager: { role: string; branch_id: string | null },
    filters: {
      status?: string;
      branch_id?: string;
      permission_date?: string;
      page: number;
      limit: number;
    }
  ): Promise<{ requests: PermissionRequest[]; total: number; page: number; limit: number }> {
    const conditions: string[] = [];
    const params: any[] = [];

    // Branch scope check: non-admin managers with a branch_id only see their branch
    const effectiveBranchId =
      manager.role !== 'admin' && manager.branch_id
        ? manager.branch_id
        : filters.branch_id;

    if (effectiveBranchId) {
      conditions.push('pr.branch_id = ?');
      params.push(effectiveBranchId);
    }
    if (filters.status && filters.status !== 'all') {
      conditions.push('pr.status = ?');
      params.push(filters.status);
    }
    if (filters.permission_date) {
      conditions.push('pr.permission_date = ?');
      params.push(filters.permission_date);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (filters.page - 1) * filters.limit;

    const countRows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT COUNT(*) AS total FROM permission_requests pr ${whereClause}`,
      ...params
    );
    const total = Number(countRows[0]?.total ?? 0);

    const rows = await prisma.$queryRawUnsafe<any[]>(
      `
      ${BASE_SELECT}
      ${whereClause}
      ORDER BY
        CASE pr.status
          WHEN 'needs_admin' THEN 0
          WHEN 'pending_guard' THEN 1
          WHEN 'assigned' THEN 2
          ELSE 3
        END,
        pr.created_at DESC
      LIMIT ? OFFSET ?
      `,
      ...params,
      filters.limit,
      offset
    );

    const requests = await Promise.all(
      rows.map(async (r) => {
        const mapped = mapRow(r);
        mapped.responses = await this.getResponsesForPermission(mapped.id);
        return mapped;
      })
    );

    return {
      requests,
      total,
      page: filters.page,
      limit: filters.limit,
    };
  },

  async getAvailableGuardsForAdmin(
    permissionId: string,
    manager: { role: string; branch_id: string | null }
  ): Promise<AvailableCoverGuard[]> {
    const perm = await this.getById(permissionId, true);
    if (!perm) {
      throw new AppError('NOT_FOUND', 'Permission request not found', 404);
    }

    if (manager.role !== 'admin' && manager.branch_id && perm.branch_id !== manager.branch_id) {
      throw new AppError('FORBIDDEN', 'Access denied for this branch', 403);
    }

    if (!perm.branch_id) {
      return [];
    }

    const guards = await prisma.user.findMany({
      where: {
        status: 'active',
        role: 'employee',
        id: { not: perm.user_id },
        branch_id: perm.branch_id,
      },
      include: {
        branch: { select: { name: true } },
        shift_assignments: {
          include: { shift: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    const respByGuard = new Map(
      (perm.responses ?? []).map((r) => [r.guard_id, r.status])
    );

    return guards.map((g) => {
      const shiftsOnDate = g.shift_assignments
        .filter((a) => isAssignmentActiveOnDate(a, perm.permission_date))
        .map((a) => ({
          shift_id: a.shift_id,
          shift_name: a.shift.name,
          start_time: a.shift.start_time,
          end_time: a.shift.end_time,
        }));

      const hasOverlap = shiftsOnDate.some((s) =>
        windowsOverlap(s.start_time, s.end_time, perm.start_time, perm.end_time)
      );

      return {
        id: g.id,
        name: g.name,
        email: g.email,
        phone: g.phone ?? null,
        branch_id: g.branch_id ?? null,
        branch_name: g.branch?.name ?? null,
        position: g.position ?? null,
        shifts_on_date: shiftsOnDate,
        has_time_overlap: hasOverlap,
        previous_response: respByGuard.get(g.id) ?? null,
      };
    });
  },

  async adminAssignGuard(
    permissionId: string,
    admin: { id: string; name: string; role: string; branch_id: string | null },
    input: { guard_id: string; admin_note?: string | null; request_id?: string | null }
  ): Promise<PermissionRequest> {
    const perm = await this.getById(permissionId, false);
    if (!perm) {
      throw new AppError('NOT_FOUND', 'Permission request not found', 404);
    }

    if (admin.role !== 'admin' && admin.branch_id && perm.branch_id !== admin.branch_id) {
      throw new AppError('FORBIDDEN', 'Access denied for this branch', 403);
    }

    if (perm.status !== 'needs_admin' && perm.status !== 'pending_guard') {
      throw new AppError(
        'CONFLICT',
        `Cannot assign a guard when status is ${perm.status}`,
        409
      );
    }

    if (input.guard_id === perm.user_id) {
      throw new AppError('VALIDATION_ERROR', 'Cannot assign the requesting guard to cover themselves', 400);
    }

    const targetGuard = await prisma.user.findUnique({
      where: { id: input.guard_id },
      select: { id: true, name: true, status: true, branch_id: true },
    });
    if (!targetGuard || targetGuard.status !== 'active') {
      throw new AppError('NOT_FOUND', 'Selected guard not found or inactive', 404);
    }

    if (!perm.branch_id || !targetGuard.branch_id || targetGuard.branch_id !== perm.branch_id) {
      throw new AppError(
        'FORBIDDEN',
        'Only guards from the same branch can be assigned to cover this permission as overtime',
        403
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `
        UPDATE permission_requests
        SET status = 'assigned',
            assigned_guard_id = ?,
            assignment_source = 'admin_assigned',
            assigned_by = ?,
            assigned_at = UTC_TIMESTAMP(),
            admin_note = ?,
            reviewed_by = ?,
            reviewed_at = UTC_TIMESTAMP()
        WHERE id = ?
        `,
        targetGuard.id,
        admin.id,
        input.admin_note ?? null,
        admin.id,
        permissionId
      );

      await tx.$executeRawUnsafe(
        `
        UPDATE permission_responses
        SET status = 'expired'
        WHERE permission_id = ? AND status = 'pending'
        `,
        permissionId
      );
    });

    // Notify assigned guard
    await notifyUsers(
      [targetGuard.id],
      'Assigned to Cover Permission (Overtime)',
      `Admin (${admin.name}) assigned you to cover ${perm.guard_name} on ${perm.permission_date} (${perm.start_time}-${perm.end_time}) as overtime.`,
      'permission_assigned',
      {
        permission_id: permissionId,
        request_number: perm.request_number,
        permission_date: perm.permission_date,
        start_time: perm.start_time,
        end_time: perm.end_time,
      }
    );

    // Notify requesting guard
    await notifyUsers(
      [perm.user_id],
      'Permission Guard Assigned',
      `Admin (${admin.name}) assigned ${targetGuard.name} to cover your permission (${perm.request_number}) on ${perm.permission_date} (${perm.start_time}-${perm.end_time}).`,
      'permission_assigned',
      {
        permission_id: permissionId,
        request_number: perm.request_number,
        assigned_guard_id: targetGuard.id,
        assigned_guard_name: targetGuard.name,
      }
    );

    const updated = await this.getById(permissionId);
    if (!updated) {
      throw new AppError('INTERNAL_ERROR', 'Failed to reload permission request', 500);
    }
    return updated;
  },

  async adminResolvePermission(
    permissionId: string,
    admin: { id: string; name: string; role: string; branch_id: string | null },
    adminNote?: string | null
  ): Promise<PermissionRequest> {
    const perm = await this.getById(permissionId, false);
    if (!perm) {
      throw new AppError('NOT_FOUND', 'Permission request not found', 404);
    }

    if (admin.role !== 'admin' && admin.branch_id && perm.branch_id !== admin.branch_id) {
      throw new AppError('FORBIDDEN', 'Access denied for this branch', 403);
    }

    if (perm.status !== 'needs_admin' && perm.status !== 'pending_guard') {
      throw new AppError(
        'CONFLICT',
        `Cannot resolve when status is ${perm.status}`,
        409
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `
        UPDATE permission_requests
        SET status = 'resolved',
            admin_note = ?,
            reviewed_by = ?,
            reviewed_at = UTC_TIMESTAMP()
        WHERE id = ?
        `,
        adminNote ?? 'Resolved by admin for requested permission hours',
        admin.id,
        permissionId
      );

      await tx.$executeRawUnsafe(
        `
        UPDATE permission_responses
        SET status = 'expired'
        WHERE permission_id = ? AND status = 'pending'
        `,
        permissionId
      );
    });

    await notifyUsers(
      [perm.user_id],
      'Permission Request Resolved',
      `Admin (${admin.name}) approved/resolved your permission request (${perm.request_number}) for ${perm.permission_date} (${perm.start_time}-${perm.end_time}).`,
      'permission_resolved',
      {
        permission_id: permissionId,
        request_number: perm.request_number,
      }
    );

    const updated = await this.getById(permissionId);
    if (!updated) {
      throw new AppError('INTERNAL_ERROR', 'Failed to reload permission request', 500);
    }
    return updated;
  },

  async adminRejectPermission(
    permissionId: string,
    admin: { id: string; name: string; role: string; branch_id: string | null },
    adminNote: string
  ): Promise<PermissionRequest> {
    const perm = await this.getById(permissionId, false);
    if (!perm) {
      throw new AppError('NOT_FOUND', 'Permission request not found', 404);
    }

    if (admin.role !== 'admin' && admin.branch_id && perm.branch_id !== admin.branch_id) {
      throw new AppError('FORBIDDEN', 'Access denied for this branch', 403);
    }

    if (perm.status !== 'needs_admin' && perm.status !== 'pending_guard') {
      throw new AppError(
        'CONFLICT',
        `Cannot reject when status is ${perm.status}`,
        409
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `
        UPDATE permission_requests
        SET status = 'rejected',
            admin_note = ?,
            reviewed_by = ?,
            reviewed_at = UTC_TIMESTAMP()
        WHERE id = ?
        `,
        adminNote,
        admin.id,
        permissionId
      );

      await tx.$executeRawUnsafe(
        `
        UPDATE permission_responses
        SET status = 'expired'
        WHERE permission_id = ? AND status = 'pending'
        `,
        permissionId
      );
    });

    await notifyUsers(
      [perm.user_id],
      'Permission Request Rejected',
      `Your permission request (${perm.request_number}) for ${perm.permission_date} was rejected: ${adminNote}`,
      'permission_rejected',
      {
        permission_id: permissionId,
        request_number: perm.request_number,
      }
    );

    const updated = await this.getById(permissionId);
    if (!updated) {
      throw new AppError('INTERNAL_ERROR', 'Failed to reload permission request', 500);
    }
    return updated;
  },

  async cancelRequest(permissionId: string, userId: string): Promise<PermissionRequest> {
    const perm = await this.getById(permissionId, false);
    if (!perm) {
      throw new AppError('NOT_FOUND', 'Permission request not found', 404);
    }
    if (perm.user_id !== userId) {
      throw new AppError('FORBIDDEN', 'You can only cancel your own permission request', 403);
    }
    if (perm.status !== 'pending_guard' && perm.status !== 'needs_admin') {
      throw new AppError(
        'CONFLICT',
        `Cannot cancel when status is ${perm.status}`,
        409
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `
        UPDATE permission_requests
        SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP()
        WHERE id = ?
        `,
        permissionId
      );
      await tx.$executeRawUnsafe(
        `
        UPDATE permission_responses
        SET status = 'expired'
        WHERE permission_id = ? AND status = 'pending'
        `,
        permissionId
      );
    });

    const updated = await this.getById(permissionId);
    if (!updated) {
      throw new AppError('INTERNAL_ERROR', 'Failed to reload permission request', 500);
    }
    return updated;
  },
};
