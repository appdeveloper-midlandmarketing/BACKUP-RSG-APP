import crypto from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { initHelpSupportDb } from './help-support.db';
import {
  HelpSupportRequestRecord,
  HelpSupportRequestType,
  HelpSupportStatus,
} from './types';

function generateRequestNumber(): string {
  const now = new Date();
  const datePart = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(
    now.getUTCDate()
  ).padStart(2, '0')}`;
  const randomPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `HLP-${datePart}-${randomPart}`;
}

export class HelpSupportService {
  private async findByRequestId(requestId: string): Promise<HelpSupportRequestRecord | null> {
    const rows = await prisma.$queryRawUnsafe<HelpSupportRequestRecord[]>(
      `SELECT h.*, b.name AS branch_name
       FROM help_support_requests h
       LEFT JOIN branches b ON b.id = h.branch_id
       WHERE h.request_id = ?
       LIMIT 1`,
      requestId
    );
    return rows[0] ?? null;
  }

  /**
   * Public endpoint for locked-out users on the Login screen to request a login unlock.
   */
  async createPublicLoginUnlockRequest(
    input: { email: string; reason: string; request_id?: string },
    req?: Request
  ) {
    await initHelpSupportDb();

    if (input.request_id) {
      const existing = await this.findByRequestId(input.request_id);
      if (existing) {
        return {
          request: existing,
          message: 'Your login unlock request has already been submitted.',
        };
      }
    }

    const cleanIdentifier = input.email.trim().toLowerCase();
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: cleanIdentifier },
          { email: input.email.trim() },
          { username: input.email.trim() },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        branch_id: true,
        is_locked: true,
      },
    });

    const id = crypto.randomUUID();
    const requestNumber = generateRequestNumber();

    await prisma.$executeRawUnsafe(
      `INSERT INTO help_support_requests
        (id, request_number, request_type, user_id, email, employee_name, branch_id, reason, status, request_id)
       VALUES (?, ?, 'login_unlock', ?, ?, ?, ?, ?, 'pending', ?)`,
      id,
      requestNumber,
      user?.id ?? null,
      user?.email ?? cleanIdentifier,
      user?.name ?? null,
      user?.branch_id ?? null,
      input.reason.trim(),
      input.request_id ?? null
    );

    await recordAuditLog({
      userId: user?.id,
      action: 'HELP_SUPPORT_LOGIN_UNLOCK_REQUESTED',
      entity: 'help_support_requests',
      entityId: id,
      details: {
        request_number: requestNumber,
        email: cleanIdentifier,
        user_found: Boolean(user),
      },
      req,
    });

    const created = await this.getRequestById(id);
    return {
      request: created,
      message: 'Your login unlock request has been sent to the administrator.',
    };
  }

  /**
   * Authenticated guard endpoint (from Profile -> Help & Support) to request check-in unlock or general support.
   */
  async createAuthenticatedRequest(
    userId: string,
    input: {
      request_type: HelpSupportRequestType;
      reason: string;
      attendance_id?: string;
      shift_id?: string;
      request_id?: string;
    },
    req?: Request
  ) {
    await initHelpSupportDb();

    if (input.request_id) {
      const existing = await this.findByRequestId(input.request_id);
      if (existing) {
        return {
          request: existing,
          message: 'Support request already submitted.',
        };
      }
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, branch_id: true },
    });

    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'User not found', 404);
    }

    let attendanceId = input.attendance_id ?? null;
    let shiftId = input.shift_id ?? null;

    if (input.request_type === 'checkin_unlock' && !attendanceId) {
      const latestLocked = await prisma.attendance.findFirst({
        where: {
          user_id: userId,
          status: 'absent',
          check_out_at: { not: null },
        },
        orderBy: { check_out_at: 'desc' },
        select: { id: true, shift_id: true },
      });
      if (latestLocked) {
        attendanceId = latestLocked.id;
        shiftId = shiftId ?? latestLocked.shift_id;
      }
    }

    const id = crypto.randomUUID();
    const requestNumber = generateRequestNumber();

    await prisma.$executeRawUnsafe(
      `INSERT INTO help_support_requests
        (id, request_number, request_type, user_id, email, employee_name, branch_id, attendance_id, shift_id, reason, status, request_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      id,
      requestNumber,
      input.request_type,
      user.id,
      user.email,
      user.name,
      user.branch_id,
      attendanceId,
      shiftId,
      input.reason.trim(),
      input.request_id ?? null
    );

    await recordAuditLog({
      userId: user.id,
      action: 'HELP_SUPPORT_REQUEST_CREATED',
      entity: 'help_support_requests',
      entityId: id,
      details: {
        request_number: requestNumber,
        request_type: input.request_type,
        attendance_id: attendanceId,
        shift_id: shiftId,
      },
      req,
    });

    const created = await this.getRequestById(id);
    return {
      request: created,
      message: 'Support request submitted. An administrator will review it shortly.',
    };
  }

  async getMyRequests(userId: string) {
    await initHelpSupportDb();
    const rows = await prisma.$queryRawUnsafe<HelpSupportRequestRecord[]>(
      `SELECT h.*, b.name AS branch_name, r.name AS resolved_by_name
       FROM help_support_requests h
       LEFT JOIN branches b ON b.id = h.branch_id
       LEFT JOIN users r ON r.id = h.resolved_by
       WHERE h.user_id = ?
       ORDER BY h.created_at DESC
       LIMIT 50`,
      userId
    );
    return rows;
  }

  async listRequests(params: {
    status?: HelpSupportStatus;
    request_type?: HelpSupportRequestType;
    search?: string;
    branch_id?: string;
    page?: number;
    limit?: number;
  }) {
    await initHelpSupportDb();

    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.status) {
      conditions.push('h.status = ?');
      values.push(params.status);
    }
    if (params.request_type) {
      conditions.push('h.request_type = ?');
      values.push(params.request_type);
    }
    if (params.branch_id) {
      conditions.push('h.branch_id = ?');
      values.push(params.branch_id);
    }
    if (params.search && params.search.trim()) {
      const like = `%${params.search.trim()}%`;
      conditions.push('(h.request_number LIKE ? OR h.email LIKE ? OR h.employee_name LIKE ? OR h.reason LIKE ?)');
      values.push(like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRows = await prisma.$queryRawUnsafe<Array<{ total: bigint | number }>>(
      `SELECT COUNT(*) AS total FROM help_support_requests h ${whereClause}`,
      ...values
    );
    const total = Number(countRows[0]?.total ?? 0);

    const rows = await prisma.$queryRawUnsafe<HelpSupportRequestRecord[]>(
      `SELECT h.*,
              b.name AS branch_name,
              r.name AS resolved_by_name,
              COALESCE(u.is_locked, FALSE) AS is_user_locked
       FROM help_support_requests h
       LEFT JOIN branches b ON b.id = h.branch_id
       LEFT JOIN users r ON r.id = h.resolved_by
       LEFT JOIN users u ON u.id = h.user_id
       ${whereClause}
       ORDER BY FIELD(h.status, 'pending', 'in_progress', 'resolved', 'rejected'), h.created_at DESC
       LIMIT ? OFFSET ?`,
      ...values,
      limit,
      offset
    );

    return {
      requests: rows.map((row) => ({
        ...row,
        is_user_locked: Boolean(row.is_user_locked),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  async getRequestById(id: string): Promise<HelpSupportRequestRecord> {
    await initHelpSupportDb();
    const rows = await prisma.$queryRawUnsafe<HelpSupportRequestRecord[]>(
      `SELECT h.*,
              b.name AS branch_name,
              r.name AS resolved_by_name,
              COALESCE(u.is_locked, FALSE) AS is_user_locked
       FROM help_support_requests h
       LEFT JOIN branches b ON b.id = h.branch_id
       LEFT JOIN users r ON r.id = h.resolved_by
       LEFT JOIN users u ON u.id = h.user_id
       WHERE h.id = ?
       LIMIT 1`,
      id
    );
    if (!rows[0]) {
      throw new AppError('NOT_FOUND', 'Help & Support request not found', 404);
    }
    return {
      ...rows[0],
      is_user_locked: Boolean(rows[0].is_user_locked),
    };
  }

  async resolveRequest(
    id: string,
    managerId: string,
    input: { status: 'in_progress' | 'resolved' | 'rejected'; admin_notes?: string },
    managerBranchId?: string | null,
    req?: Request
  ) {
    const existing = await this.getRequestById(id);

    if (managerBranchId && existing.branch_id && existing.branch_id !== managerBranchId) {
      throw new AppError('FORBIDDEN', 'You can only manage support requests in your branch', 403);
    }

    const isFinal = input.status === 'resolved' || input.status === 'rejected';

    await prisma.$executeRawUnsafe(
      `UPDATE help_support_requests
       SET status = ?,
           admin_notes = COALESCE(?, admin_notes),
           resolved_by = CASE WHEN ? THEN ? ELSE resolved_by END,
           resolved_at = CASE WHEN ? THEN UTC_TIMESTAMP() ELSE resolved_at END
       WHERE id = ?`,
      input.status,
      input.admin_notes?.trim() || null,
      isFinal,
      managerId,
      isFinal,
      id
    );

    await recordAuditLog({
      userId: managerId,
      action: 'HELP_SUPPORT_REQUEST_UPDATED',
      entity: 'help_support_requests',
      entityId: id,
      details: {
        request_number: existing.request_number,
        previous_status: existing.status,
        new_status: input.status,
        admin_notes: input.admin_notes ?? null,
      },
      req,
    });

    return this.getRequestById(id);
  }
}

export const helpSupportService = new HelpSupportService();
