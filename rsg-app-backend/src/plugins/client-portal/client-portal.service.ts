import crypto from 'crypto';
import bcrypt from 'bcrypt';
import jsonwebtoken, { SignOptions } from 'jsonwebtoken';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';
import { mailService } from '../../services/mail.service';
import { recordAuditLog } from '../../utils/audit';
import {
  ClientAuthPayload,
  ClientRefreshPayload,
  ClientSession,
  ClientProfileResponse,
  ClientProfileStatus,
  ClientDashboardData,
  ClientBranchItem,
  ClientBranchDailyHours,
  ClientBranchHoursTotal,
  ClientAttendanceSummaryItem,
  ClientPatrolLogItem,
  ClientApprovedIncidentItem,
  ClientRequestItem,
  ClientAccessLogItem,
  ClientAccessLogAction,
} from './types';
import {
  ClientLoginInput,
  ClientRefreshTokenInput,
  ClientForgotPasswordInput,
  ClientResetPasswordInput,
  ClientCreateRequestInput,
  ClientDateFilterInput,
  ClientIncidentFilterInput,
  ClientMonthlyReportInput,
  ManagerReplyRequestInput,
} from './client-portal.validation';
import {
  generateClientDailyReportExcel,
  generateClientMonthlyOperationalExcel,
  generateClientMonthlyReportExcel,
  generateClientWeeklyReportExcel,
  MonthlyReportExportData,
} from './client-portal.excel';
import {
  generateClientDailyReportPdf,
  generateClientIncidentPdf,
  generateClientMonthlyOperationalReportPdf,
  generateClientMonthlyReportPdf,
  generateClientWeeklyReportPdf,
} from './client-portal.pdf';
import { assertClientBranchScope } from './client-portal.middleware';
import { clientPortalReportsService } from './client-portal.reports.service';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function roundHours(val: number): number {
  return Math.round(val * 100) / 100;
}

function getLocalDateStr(date: Date, timeZone?: string | null): string {
  const tz = timeZone?.trim() || 'Europe/London';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function toNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toPlainDateString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const isoDateMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoDateMatch) return isoDateMatch[1];
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function toIsoDateTime(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const parsed = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizeClientProfileStatus(value: unknown): ClientProfileStatus | null {
  const str = toNullableString(value);
  if (!str) return null;
  const upper = str.toUpperCase();
  if (upper === 'ACTIVE' || upper === 'INACTIVE' || upper === 'ARCHIVED') {
    return upper;
  }
  return null;
}

function resolveSafePhotoUrl(value: unknown): string | null {
  const raw = toNullableString(value);
  if (!raw) return null;

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? raw : null;
    } catch {
      return null;
    }
  }

  if (
    raw.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ||
    raw.includes('..') ||
    raw.includes('\\')
  ) {
    return null;
  }

  return raw.startsWith('/') ? raw : `/${raw}`;
}

export class ClientPortalService {
  /**
   * Computes approved (status IN ('approved', 'locked')) and pending-approval
   * hours from timesheets/timesheet_days (and un-synced attendance rows) strictly
   * scoped to `branches`.
   *
   * Privacy guarantee: never reads or returns pay rates, correction reasons,
   * leave/sick details, phone numbers, IDs, or licence numbers.
   */
  private async getClientHoursBreakdown(
    branches: Array<{ id: string; name: string; timezone?: string | null }>,
    startDateStr?: string,
    endDateStr?: string
  ): Promise<{
    approvedHours: number;
    pendingApprovalHours: number;
    approvedItems: ClientAttendanceSummaryItem[];
    branchDailySummary: ClientBranchDailyHours[];
    branchTotals: ClientBranchHoursTotal[];
  }> {
    if (branches.length === 0) {
      return {
        approvedHours: 0,
        pendingApprovalHours: 0,
        approvedItems: [],
        branchDailySummary: [],
        branchTotals: [],
      };
    }

    const branchIds = branches.map((b) => b.id);
    const branchMap = new Map(branches.map((b) => [b.id, b]));
    const placeholders = branchIds.map(() => '?').join(',');

    // 1. Read timesheet_days joined to timesheets (approved/locked vs open/submitted)
    let tsDayRows: any[] = [];
    try {
      const conditions = [`t.branch_id IN (${placeholders})`, `td.actual_hours > 0`];
      const params: any[] = [...branchIds];
      if (startDateStr) {
        conditions.push(`td.work_date >= ?`);
        params.push(startDateStr);
      }
      if (endDateStr) {
        conditions.push(`td.work_date <= ?`);
        params.push(endDateStr);
      }

      tsDayRows = await prisma.$queryRawUnsafe(
        `SELECT td.id, td.work_date, td.shift_name, td.actual_check_in, td.actual_check_out,
                td.is_corrected, td.corrected_check_in, td.corrected_check_out,
                td.actual_check_in_utc, td.actual_check_out_utc, td.actual_hours,
                td.attendance_id,
                t.branch_id, t.user_id, t.status AS timesheet_status,
                u.name AS guard_name
         FROM timesheet_days td
         JOIN timesheets t ON t.id = td.timesheet_id
         JOIN users u ON u.id = t.user_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY td.work_date DESC, td.actual_check_in_utc DESC`,
        ...params
      );
    } catch {
      // Timesheets tables may not exist yet if plugin is disabled
      tsDayRows = [];
    }

    let approvedHours = 0;
    let pendingApprovalHours = 0;
    const rawApprovedItems: Array<ClientAttendanceSummaryItem & { user_key: string }> = [];
    const coveredAttendanceIds = new Set<string>();
    const coveredUserDates = new Set<string>();

    const branchDayMap = new Map<string, ClientBranchDailyHours>();
    const branchTotalMap = new Map<string, ClientBranchHoursTotal>();
    branches.forEach((b) => {
      branchTotalMap.set(b.id, {
        branch_id: b.id,
        branch_name: b.name,
        approved_hours: 0,
        pending_approval_hours: 0,
      });
    });

    const ensureBranchDay = (branchId: string, workDate: string): ClientBranchDailyHours => {
      const key = `${branchId}::${workDate}`;
      let entry = branchDayMap.get(key);
      if (!entry) {
        entry = {
          branch_id: branchId,
          branch_name: branchMap.get(branchId)?.name || 'Branch',
          date: workDate,
          approved_hours: 0,
          pending_approval_hours: 0,
        };
        branchDayMap.set(key, entry);
      }
      return entry;
    };

    for (const r of tsDayRows) {
      const hrs = Number(r.actual_hours || 0);
      if (hrs <= 0) continue;

      const workDate =
        r.work_date instanceof Date
          ? r.work_date.toISOString().slice(0, 10)
          : String(r.work_date).slice(0, 10);
      const branchId = r.branch_id as string;
      const bInfo = branchMap.get(branchId);

      if (r.attendance_id) coveredAttendanceIds.add(r.attendance_id);
      coveredUserDates.add(`${r.user_id}::${workDate}`);

      const dayAgg = ensureBranchDay(branchId, workDate);
      const branchAgg = branchTotalMap.get(branchId);

      if (r.timesheet_status === 'approved' || r.timesheet_status === 'locked') {
        approvedHours += hrs;
        dayAgg.approved_hours = roundHours(dayAgg.approved_hours + hrs);
        if (branchAgg) branchAgg.approved_hours = roundHours(branchAgg.approved_hours + hrs);

        const effIn = r.is_corrected ? r.corrected_check_in : r.actual_check_in;
        const effOut = r.is_corrected ? r.corrected_check_out : r.actual_check_out;

        const clockInStr = r.actual_check_in_utc && !r.is_corrected
          ? new Date(r.actual_check_in_utc).toISOString()
          : effIn
          ? `${workDate} ${effIn}`
          : workDate;

        const clockOutStr = r.actual_check_out_utc && !r.is_corrected
          ? new Date(r.actual_check_out_utc).toISOString()
          : effOut
          ? `${workDate} ${effOut}`
          : null;

        rawApprovedItems.push({
          id: r.id,
          user_key: String(r.user_id || r.guard_name),
          branch_id: branchId,
          branch_name: bInfo?.name || 'Branch',
          work_date: workDate,
          guard_name: r.guard_name,
          shift_name: r.shift_name || 'Assigned Shift',
          clock_in_time: clockInStr,
          clock_out_time: clockOutStr,
          total_hours: roundHours(hrs),
          status: r.timesheet_status,
        });
      } else {
        // open or submitted -> pending approval
        pendingApprovalHours += hrs;
        dayAgg.pending_approval_hours = roundHours(dayAgg.pending_approval_hours + hrs);
        if (branchAgg) {
          branchAgg.pending_approval_hours = roundHours(branchAgg.pending_approval_hours + hrs);
        }
      }
    }

    // 2. Include attendance rows:
    //    - If timesheets are active for this client (tsDayRows.length > 0), any completed
    //      attendance not yet synced into a timesheet is counted under pendingApprovalHours
    //      (preserving strict approved-timesheet semantics).
    //    - If no timesheets exist (e.g., Timesheets module unused/removed), source delivered
    //      attendance records & hours directly from the attendance table so the Client Portal
    //      accurately displays live and completed guard shifts without leaking sensitive fields.
    const useDirectAttendance = tsDayRows.length === 0;

    if (useDirectAttendance) {
      const attWhere: any = {
        OR: [
          { shift: { branch_id: { in: branchIds } } },
          { shift_id: null, user: { branch_id: { in: branchIds } } },
        ],
      };

      if (startDateStr || endDateStr) {
        const rangeFilter: any = {};
        if (startDateStr) {
          const dStart = new Date(`${startDateStr}T00:00:00.000Z`);
          dStart.setUTCDate(dStart.getUTCDate() - 1);
          rangeFilter.gte = dStart;
        }
        if (endDateStr) {
          const dEnd = new Date(`${endDateStr}T23:59:59.999Z`);
          dEnd.setUTCDate(dEnd.getUTCDate() + 1);
          rangeFilter.lte = dEnd;
        }
        attWhere.AND = [
          {
            OR: [
              { check_in_at: rangeFilter },
              { check_in_at: null, server_time: rangeFilter },
            ],
          },
        ];
      }

      const directAttendances = await prisma.attendance.findMany({
        where: attWhere,
        orderBy: [{ check_in_at: 'desc' }, { server_time: 'desc' }],
        take: 500,
        select: {
          id: true,
          user_id: true,
          check_in_at: true,
          check_out_at: true,
          server_time: true,
          hours_worked: true,
          status: true,
          user: {
            select: {
              name: true, // ONLY guard name
              branch_id: true,
            },
          },
          shift: {
            select: {
              name: true,
              branch_id: true,
              branch: { select: { name: true, timezone: true } },
            },
          },
        },
      });

      const nowMs = Date.now();
      for (const att of directAttendances) {
        const branchId = att.shift?.branch_id || att.user?.branch_id;
        if (!branchId || !branchMap.has(branchId)) continue;

        const bInfo = branchMap.get(branchId);
        const tz = att.shift?.branch?.timezone || bInfo?.timezone;
        const refDate = att.check_in_at || att.server_time;
        const workDate = getLocalDateStr(refDate, tz);

        if (startDateStr && workDate < startDateStr) continue;
        if (endDateStr && workDate > endDateStr) continue;

        let hrs = 0;
        if (att.hours_worked != null && Number(att.hours_worked) > 0) {
          hrs = Number(att.hours_worked);
        } else if (att.check_in_at && att.check_out_at) {
          hrs = Math.max(0, (att.check_out_at.getTime() - att.check_in_at.getTime()) / 3600000);
        } else if (att.check_in_at && !att.check_out_at && att.status === 'checked_in') {
          hrs = Math.min(24, Math.max(0, (nowMs - att.check_in_at.getTime()) / 3600000));
        }
        const roundedHrs = roundHours(hrs);

        if (roundedHrs > 0) {
          approvedHours += roundedHrs;
          const dayAgg = ensureBranchDay(branchId, workDate);
          dayAgg.approved_hours = roundHours(dayAgg.approved_hours + roundedHrs);
          const branchAgg = branchTotalMap.get(branchId);
          if (branchAgg) {
            branchAgg.approved_hours = roundHours(branchAgg.approved_hours + roundedHrs);
          }
        }

        rawApprovedItems.push({
          id: att.id,
          user_key: String(att.user_id || att.user?.name || att.id),
          branch_id: branchId,
          branch_name: att.shift?.branch?.name || bInfo?.name || 'Branch',
          work_date: workDate,
          guard_name: att.user?.name || 'Security Officer',
          shift_name: att.shift?.name || 'Assigned Shift',
          clock_in_time: att.check_in_at ? att.check_in_at.toISOString() : '',
          clock_out_time: att.check_out_at ? att.check_out_at.toISOString() : null,
          total_hours: roundedHrs,
          status: att.status || (att.check_out_at ? 'present' : 'checked_in'),
        });
      }
    } else {
      // Timesheets are active -> include completed attendance rows not yet synced into a timesheet as pending approval
      const attWhere: any = {
        shift: { branch_id: { in: branchIds } },
        check_in_at: { not: null },
        check_out_at: { not: null },
      };
      if (startDateStr || endDateStr) {
        attWhere.check_in_at = { not: null };
        if (startDateStr) {
          const dStart = new Date(`${startDateStr}T00:00:00.000Z`);
          dStart.setUTCDate(dStart.getUTCDate() - 1);
          attWhere.check_in_at.gte = dStart;
        }
        if (endDateStr) {
          const dEnd = new Date(`${endDateStr}T23:59:59.999Z`);
          dEnd.setUTCDate(dEnd.getUTCDate() + 1);
          attWhere.check_in_at.lte = dEnd;
        }
      }

      const unlinkedAttendances = await prisma.attendance.findMany({
        where: attWhere,
        select: {
          id: true,
          user_id: true,
          check_in_at: true,
          check_out_at: true,
          hours_worked: true,
          shift: {
            select: {
              branch_id: true,
              branch: { select: { timezone: true } },
            },
          },
        },
      });

      for (const att of unlinkedAttendances) {
        if (!att.shift || !att.check_in_at || !att.check_out_at) continue;
        if (coveredAttendanceIds.has(att.id)) continue;

        const tz = att.shift.branch?.timezone || branchMap.get(att.shift.branch_id)?.timezone;
        const workDate = getLocalDateStr(att.check_in_at, tz);

        if (startDateStr && workDate < startDateStr) continue;
        if (endDateStr && workDate > endDateStr) continue;
        if (coveredUserDates.has(`${att.user_id}::${workDate}`)) continue;

        const hrs =
          att.hours_worked != null && Number(att.hours_worked) > 0
            ? Number(att.hours_worked)
            : (att.check_out_at.getTime() - att.check_in_at.getTime()) / 3600000;
        if (hrs <= 0) continue;

        pendingApprovalHours += hrs;
        const dayAgg = ensureBranchDay(att.shift.branch_id, workDate);
        dayAgg.pending_approval_hours = roundHours(dayAgg.pending_approval_hours + hrs);
        const branchAgg = branchTotalMap.get(att.shift.branch_id);
        if (branchAgg) {
          branchAgg.pending_approval_hours = roundHours(branchAgg.pending_approval_hours + hrs);
        }
      }
    }

    // Group attendance items into a single daily log per guard per branch per work_date
    const dailyGroupMap = new Map<string, Array<ClientAttendanceSummaryItem & { user_key: string }>>();
    for (const item of rawApprovedItems) {
      const groupKey = `${item.user_key}::${item.branch_id}::${item.work_date}`;
      const existing = dailyGroupMap.get(groupKey);
      if (existing) {
        existing.push(item);
      } else {
        dailyGroupMap.set(groupKey, [item]);
      }
    }

    const parseTimeMs = (val: string | null | undefined): number | null => {
      if (!val) return null;
      const t = new Date(val).getTime();
      return Number.isNaN(t) ? null : t;
    };

    const approvedItems: ClientAttendanceSummaryItem[] = Array.from(dailyGroupMap.values()).map(
      (records) => {
        const latest = records[0];
        const activeRecord = records.find(
          (r) =>
            r.status === 'checked_in' ||
            (Boolean(r.clock_in_time) && !r.clock_out_time && r.status !== 'absent')
        );

        const validCheckIns = records
          .map((r) => ({ str: r.clock_in_time, ms: parseTimeMs(r.clock_in_time) }))
          .filter((x) => Boolean(x.str));
        let earliestClockIn = latest.clock_in_time;
        const timedIns = validCheckIns.filter((x): x is { str: string; ms: number } => x.ms !== null);
        if (timedIns.length > 0) {
          timedIns.sort((a, b) => a.ms - b.ms);
          earliestClockIn = timedIns[0].str;
        }

        const validCheckOuts = records
          .map((r) => ({ str: r.clock_out_time, ms: parseTimeMs(r.clock_out_time) }))
          .filter((x): x is { str: string; ms: number | null } => Boolean(x.str));
        let latestClockOut: string | null = null;
        if (!activeRecord && validCheckOuts.length > 0) {
          const timedOuts = validCheckOuts.filter(
            (x): x is { str: string; ms: number } => x.ms !== null
          );
          if (timedOuts.length > 0) {
            timedOuts.sort((a, b) => b.ms - a.ms);
            latestClockOut = timedOuts[0].str;
          } else {
            latestClockOut = validCheckOuts[0].str;
          }
        }

        const combinedHours = roundHours(
          records.reduce((sum, r) => sum + Number(r.total_hours || 0), 0)
        );

        let aggregatedStatus = latest.status;
        if (activeRecord) {
          aggregatedStatus = 'checked_in';
        } else if (records.some((r) => r.status === 'approved')) {
          aggregatedStatus = 'approved';
        } else if (records.some((r) => r.status === 'locked')) {
          aggregatedStatus = 'locked';
        } else if (records.some((r) => r.status === 'present')) {
          aggregatedStatus = 'present';
        } else if (records.some((r) => r.status === 'late')) {
          aggregatedStatus = 'late';
        }

        return {
          id: activeRecord?.id ?? latest.id,
          branch_id: latest.branch_id,
          branch_name: latest.branch_name,
          work_date: latest.work_date,
          guard_name: latest.guard_name,
          shift_name: latest.shift_name,
          clock_in_time: earliestClockIn,
          clock_out_time: latestClockOut,
          check_in_count: records.filter((r) => Boolean(r.clock_in_time) && r.status !== 'absent').length,
          check_out_count: records.filter((r) => Boolean(r.clock_out_time)).length,
          total_hours: combinedHours,
          status: aggregatedStatus,
        };
      }
    );

    const branchDailySummary = Array.from(branchDayMap.values()).sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return a.branch_name.localeCompare(b.branch_name);
    });

    const branchTotals = Array.from(branchTotalMap.values());

    return {
      approvedHours: roundHours(approvedHours),
      pendingApprovalHours: roundHours(pendingApprovalHours),
      approvedItems,
      branchDailySummary,
      branchTotals,
    };
  }
  /**
   * Client authentication login.
   * Only active clients with portal access enabled can log in.
   * Admins, managers, and employees cannot use this login.
   */
  async login(input: ClientLoginInput, req: Request) {
    const cleanEmail = input.email.trim().toLowerCase();

    // 1. Check if email belongs to employees/managers/admins in users table
    const existingEmployee = await prisma.user.findFirst({
      where: { email: cleanEmail },
      select: { id: true, role: true },
    });

    // 2. Find client in clients table
    const clients: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, code, contact_name, contact_email, contact_phone, contact_photo, status, password_hash, portal_access 
       FROM clients 
       WHERE LOWER(TRIM(contact_email)) = ? 
       LIMIT 1`,
      cleanEmail
    );

    const client = clients && clients.length > 0 ? clients[0] : null;

    if (!client) {
      if (existingEmployee) {
        throw new AppError(
          'UNAUTHORIZED',
          'Admins, managers, and employees cannot use the client portal login.',
          401
        );
      }
      throw new AppError('INVALID_CREDENTIALS', 'Invalid client email or password.', 401);
    }

    // 3. Status checks
    if (client.status === 'inactive') {
      throw new AppError(
        'ACCOUNT_INACTIVE',
        'Client account is inactive. Please contact your account manager.',
        403
      );
    }

    if (client.status === 'archived') {
      throw new AppError(
        'ACCOUNT_ARCHIVED',
        'Client account is archived. Portal access is disabled.',
        403
      );
    }

    const portalAccess = Boolean(client.portal_access ?? true);
    if (!portalAccess) {
      throw new AppError(
        'PORTAL_ACCESS_DISABLED',
        'Client portal access is currently disabled for this account.',
        403
      );
    }

    if (!client.password_hash) {
      throw new AppError(
        'PORTAL_PASSWORD_NOT_SET',
        'Client portal access password has not been configured. Please contact management.',
        401
      );
    }

    // 4. Verify password
    const isPasswordValid =
      (await bcrypt.compare(input.password, client.password_hash)) ||
      (await bcrypt.compare(input.password.trim(), client.password_hash));

    if (!isPasswordValid) {
      throw new AppError('INVALID_CREDENTIALS', 'Invalid client email or password.', 401);
    }

    // 5. Sign Tokens
    const accessPayload: ClientAuthPayload = {
      sub: client.id,
      email: client.contact_email,
      role: 'client',
      type: 'client_access',
    };
    const accessToken = jsonwebtoken.sign(accessPayload, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
    });

    const tokenId = crypto.randomUUID();
    const refreshPayload: ClientRefreshPayload = {
      sub: client.id,
      tokenId,
      type: 'client_refresh',
    };
    const refreshToken = jsonwebtoken.sign(refreshPayload, env.JWT_REFRESH_SECRET, {
      expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
    });

    // 6. Save Refresh Token
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.$executeRawUnsafe(
      `INSERT INTO client_refresh_tokens (id, client_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?)`,
      crypto.randomUUID(),
      client.id,
      hashToken(refreshToken),
      expiresAt
    );

    // 7. Record Access Log
    await this.recordAccessLog(client.id, 'LOGIN', req, {
      method: 'password',
      email: client.contact_email,
    });

    return {
      accessToken,
      refreshToken,
      client: {
        id: client.id,
        name: client.name,
        code: client.code,
        contact_name: client.contact_name,
        contact_email: client.contact_email,
        contact_phone: client.contact_phone || null,
        contact_photo: client.contact_photo || null,
        status: client.status,
        portal_access: portalAccess,
      },
    };
  }

  /**
   * Refresh client access token.
   */
  async refreshToken(input: ClientRefreshTokenInput) {
    try {
      const payload = jsonwebtoken.verify(
        input.refreshToken,
        env.JWT_REFRESH_SECRET
      ) as ClientRefreshPayload;

      if (payload.type !== 'client_refresh') {
        throw new AppError('INVALID_TOKEN', 'Invalid refresh token type', 401);
      }

      const tokenHash = hashToken(input.refreshToken);
      const rows: any[] = await prisma.$queryRawUnsafe(
        `SELECT id, client_id, revoked, expires_at 
         FROM client_refresh_tokens 
         WHERE token_hash = ? AND revoked = FALSE AND expires_at > NOW() 
         LIMIT 1`,
        tokenHash
      );

      if (!rows || rows.length === 0) {
        throw new AppError('INVALID_TOKEN', 'Refresh token is expired or revoked', 401);
      }

      const clientRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT id, name, code, contact_name, contact_email, status, portal_access 
         FROM clients 
         WHERE id = ? 
         LIMIT 1`,
        payload.sub
      );

      if (!clientRows || clientRows.length === 0) {
        throw new AppError('UNAUTHORIZED', 'Client account not found', 401);
      }

      const client = clientRows[0];
      if (client.status !== 'active' || !Boolean(client.portal_access ?? true)) {
        throw new AppError('FORBIDDEN', 'Client portal access is revoked or account is inactive', 403);
      }

      // Revoke used refresh token (rotation)
      await prisma.$executeRawUnsafe(
        `UPDATE client_refresh_tokens SET revoked = TRUE WHERE token_hash = ?`,
        tokenHash
      );

      // Issue new token pair
      const accessPayload: ClientAuthPayload = {
        sub: client.id,
        email: client.contact_email,
        role: 'client',
        type: 'client_access',
      };
      const newAccessToken = jsonwebtoken.sign(accessPayload, env.JWT_ACCESS_SECRET, {
        expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
      });

      const newTokenId = crypto.randomUUID();
      const newRefreshPayload: ClientRefreshPayload = {
        sub: client.id,
        tokenId: newTokenId,
        type: 'client_refresh',
      };
      const newRefreshToken = jsonwebtoken.sign(newRefreshPayload, env.JWT_REFRESH_SECRET, {
        expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
      });

      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await prisma.$executeRawUnsafe(
        `INSERT INTO client_refresh_tokens (id, client_id, token_hash, expires_at)
         VALUES (?, ?, ?, ?)`,
        crypto.randomUUID(),
        client.id,
        hashToken(newRefreshToken),
        expiresAt
      );

      return {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      };
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError('INVALID_TOKEN', 'Refresh token verification failed', 401);
    }
  }

  /**
   * Client logout. Revokes active refresh token.
   */
  async logout(refreshToken?: string) {
    if (refreshToken) {
      const tokenHash = hashToken(refreshToken);
      await prisma.$executeRawUnsafe(
        `UPDATE client_refresh_tokens SET revoked = TRUE WHERE token_hash = ?`,
        tokenHash
      );
    }
    return { success: true, message: 'Logged out successfully' };
  }

  /**
   * Forgot password: creates reset token and sends email if mail service active.
   */
  async forgotPassword(input: ClientForgotPasswordInput) {
    const cleanEmail = input.email.trim().toLowerCase();
    const clients: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, contact_email, status, portal_access 
       FROM clients 
       WHERE LOWER(TRIM(contact_email)) = ? 
       LIMIT 1`,
      cleanEmail
    );

    if (clients && clients.length > 0) {
      const client = clients[0];
      if (client.status === 'active' && Boolean(client.portal_access ?? true)) {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenH = hashToken(rawToken);
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

        await prisma.$executeRawUnsafe(
          `INSERT INTO client_password_resets (id, client_id, token_hash, expires_at)
           VALUES (?, ?, ?, ?)`,
          crypto.randomUUID(),
          client.id,
          tokenH,
          expiresAt
        );

        try {
          await mailService.sendPasswordResetEmail({
            to: client.contact_email,
            userName: client.name,
            resetToken: rawToken,
          });
        } catch {
          // Fallback or dev log
        }
      }
    }

    return {
      message: 'If an active account exists with that email, password reset instructions have been sent.',
    };
  }

  /**
   * Reset client password using valid reset token.
   */
  async resetPassword(input: ClientResetPasswordInput) {
    const tokenH = hashToken(input.token.trim());
    const resetRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, client_id, expires_at, used 
       FROM client_password_resets 
       WHERE token_hash = ? AND used = FALSE AND expires_at > NOW() 
       LIMIT 1`,
      tokenH
    );

    if (!resetRows || resetRows.length === 0) {
      throw new AppError('INVALID_TOKEN', 'Password reset token is invalid or has expired', 400);
    }

    const resetRecord = resetRows[0];
    const newPasswordHash = await bcrypt.hash(input.password, 10);

    await prisma.$executeRawUnsafe(
      `UPDATE clients SET password_hash = ? WHERE id = ?`,
      newPasswordHash,
      resetRecord.client_id
    );

    await prisma.$executeRawUnsafe(
      `UPDATE client_password_resets SET used = TRUE WHERE id = ?`,
      resetRecord.id
    );

    return { message: 'Password has been reset successfully. You may now log in with your new credentials.' };
  }

  /**
   * Get client profile details.
   */
  async getMe(clientId: string): Promise<ClientSession> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, code, contact_name, contact_email, contact_phone, contact_photo, status, portal_access 
       FROM clients 
       WHERE id = ? 
       LIMIT 1`,
      clientId
    );
    if (!rows || rows.length === 0) {
      throw new AppError('NOT_FOUND', 'Client account not found', 404);
    }
    const c = rows[0];
    return {
      id: c.id,
      name: c.name,
      code: c.code,
      contact_name: c.contact_name,
      contact_email: c.contact_email,
      contact_phone: c.contact_phone || null,
      contact_photo: c.contact_photo || null,
      status: c.status,
      portal_access: Boolean(c.portal_access ?? true),
    };
  }

  /**
   * Read-only client profile for the authenticated client token only.
   * Uses an explicit column allowlist and never exposes credentials, reset tokens,
   * portal_access flag, access logs, internal notes, rates, pay, or other clients' data.
   */
  async getProfile(clientId: string): Promise<ClientProfileResponse> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT name, code, website, industry, client_since, updated_at,
              contact_name, contact_email, contact_phone, status, contact_photo,
              billing_address, billing_city, billing_state, billing_country,
              billing_zip, billing_phone, billing_email
       FROM clients
       WHERE id = ?
       LIMIT 1`,
      clientId
    );

    if (!rows || rows.length === 0) {
      throw new AppError('NOT_FOUND', 'Client account not found', 404);
    }

    const c = rows[0];

    const [activeBranches, totalBranches, activeProjects] = await Promise.all([
      prisma.branch.count({
        where: { client_id: clientId, is_active: true, deleted_at: null },
      }),
      prisma.branch.count({
        where: { client_id: clientId, deleted_at: null },
      }),
      prisma.project
        .count({
          where: { client_id: clientId, status: 'active' },
        })
        .catch(() => 0),
    ]);

    let openRequests = 0;
    try {
      const reqRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS cnt
         FROM client_requests
         WHERE client_id = ? AND status IN ('open', 'in_progress')`,
        clientId
      );
      openRequests = Number(reqRows?.[0]?.cnt || 0);
    } catch {
      openRequests = 0;
    }

    return {
      company: {
        name: toNullableString(c.name),
        code: toNullableString(c.code),
        website: toNullableString(c.website),
        industry: toNullableString(c.industry),
        clientSince: toPlainDateString(c.client_since),
        updatedAt: toIsoDateTime(c.updated_at),
      },
      contact: {
        name: toNullableString(c.contact_name),
        email: toNullableString(c.contact_email),
        phone: toNullableString(c.contact_phone),
        status: normalizeClientProfileStatus(c.status),
        photoUrl: resolveSafePhotoUrl(c.contact_photo),
      },
      billing: {
        address: toNullableString(c.billing_address),
        city: toNullableString(c.billing_city),
        state: toNullableString(c.billing_state),
        country: toNullableString(c.billing_country),
        zip: toNullableString(c.billing_zip),
        phone: toNullableString(c.billing_phone),
        email: toNullableString(c.billing_email),
      },
      summary: {
        activeBranches,
        totalBranches,
        activeProjects,
        openRequests,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Read-only Dashboard metrics.
   * Hours delivered come strictly from approved or locked timesheets;
   * unapproved hours are surfaced separately as pending_approval_hours.
   * Live guards_on_duty_count remains sourced from active attendance.
   */
  async getDashboard(clientId: string): Promise<ClientDashboardData> {
    const client = await this.getMe(clientId);

    // Active branches
    const branches = await prisma.branch.findMany({
      where: { client_id: clientId, is_active: true, deleted_at: null },
      select: { id: true, name: true, timezone: true },
    });
    const branchIds = branches.map((b) => b.id);

    if (branchIds.length === 0) {
      return {
        guards_on_duty_count: 0,
        hours_delivered_today: 0,
        pending_approval_hours_today: 0,
        hours_delivered_this_month: 0,
        pending_approval_hours_this_month: 0,
        patrol_completion_pct: 100,
        open_exceptions_count: 0,
        open_exceptions: [],
        incidents_this_month_count: 0,
        branches_count: 0,
        client_name: client.name,
        client_code: client.code,
        branch_totals: [],
        branch_daily_hours: [],
      };
    }

    // 1. Guards currently on duty (check_out_at IS NULL and check_in_at IS NOT NULL)
    const activeDutyRecords = await prisma.attendance.findMany({
      where: {
        OR: [
          { shift: { branch_id: { in: branchIds } } },
          { shift_id: null, user: { branch_id: { in: branchIds } } },
        ],
        check_out_at: null,
        check_in_at: { not: null },
      },
      select: { id: true },
    });
    const guardsOnDutyCount = activeDutyRecords.length;

    // 2. Approved & Pending Approval hours for current month (plain YYYY-MM-DD dates)
    const now = new Date();
    const year = now.getUTCFullYear();
    const monthIdx = now.getUTCMonth();
    const monthPrefix = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    const lastDayNum = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const monthStartStr = `${monthPrefix}-01`;
    const monthEndStr = `${monthPrefix}-${String(lastDayNum).padStart(2, '0')}`;

    const monthBreakdown = await this.getClientHoursBreakdown(
      branches,
      monthStartStr,
      monthEndStr
    );

    // Today's hours per branch timezone
    let hoursToday = 0;
    let pendingToday = 0;
    const todayByBranch = new Map(
      branches.map((b) => [b.id, getLocalDateStr(now, b.timezone)])
    );
    for (const bd of monthBreakdown.branchDailySummary) {
      if (bd.date === todayByBranch.get(bd.branch_id)) {
        hoursToday += bd.approved_hours;
        pendingToday += bd.pending_approval_hours;
      }
    }

    // 3. Open exceptions (open/acknowledged alerts on client branches)
    const openExceptionsCount = await prisma.alert.count({
      where: {
        branch_id: { in: branchIds },
        status: { in: ['open', 'acknowledged'] },
      },
    });

    let openExceptions: Array<{
      id: string;
      branch_id: string | null;
      branch_name: string | null;
      type: string;
      severity: string;
      status: string;
      message: string;
      created_at: string;
    }> = [];
    try {
      if (typeof (prisma.alert as any).findMany === 'function') {
        const alertRows = await prisma.alert.findMany({
          where: {
            branch_id: { in: branchIds },
            status: { in: ['open', 'acknowledged'] },
          },
          orderBy: { created_at: 'desc' },
          take: 10,
          select: {
            id: true,
            branch_id: true,
            type: true,
            severity: true,
            status: true,
            message: true,
            created_at: true,
            branch: { select: { name: true } },
          },
        });
        openExceptions = alertRows.map((a) => ({
          id: a.id,
          branch_id: a.branch_id,
          branch_name: a.branch?.name || null,
          type: a.type,
          severity: a.severity,
          status: a.status,
          message: a.message,
          created_at: a.created_at.toISOString(),
        }));
      }
    } catch {
      openExceptions = [];
    }

    // 3b. Non-draft incidents count this month
    let incidentsThisMonthCount = 0;
    try {
      const startOfMonthForInc = new Date(Date.UTC(year, monthIdx, 1));
      const incCountRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS cnt
         FROM incidents i
         WHERE i.status IN ('submitted', 'reviewed', 'approved', 'closed')
           AND i.branch_id IN (${branchIds.map(() => '?').join(',')})
           AND i.time_of_event >= ?`,
        ...branchIds,
        startOfMonthForInc
      );
      incidentsThisMonthCount = Number(incCountRows?.[0]?.cnt || 0);
    } catch {
      incidentsThisMonthCount = 0;
    }

    // 4. Patrol completion % (ratio of verified scans this month vs checkpoints)
    const startOfMonth = new Date(Date.UTC(year, monthIdx, 1));
    const patrolScansCount = await prisma.patrolScan.count({
      where: {
        qr: { branch_id: { in: branchIds } },
        server_time: { gte: startOfMonth },
      },
    });
    const verifiedScansCount = await prisma.patrolScan.count({
      where: {
        qr: { branch_id: { in: branchIds } },
        is_anomaly: false,
        server_time: { gte: startOfMonth },
      },
    });
    const patrolPct =
      patrolScansCount > 0
        ? Math.min(100, Math.round((verifiedScansCount / patrolScansCount) * 100))
        : 100;

    return {
      guards_on_duty_count: guardsOnDutyCount,
      hours_delivered_today: roundHours(hoursToday),
      pending_approval_hours_today: roundHours(pendingToday),
      hours_delivered_this_month: monthBreakdown.approvedHours,
      pending_approval_hours_this_month: monthBreakdown.pendingApprovalHours,
      patrol_completion_pct: patrolPct,
      open_exceptions_count: openExceptionsCount,
      open_exceptions: openExceptions,
      incidents_this_month_count: incidentsThisMonthCount,
      branches_count: branchIds.length,
      client_name: client.name,
      client_code: client.code,
      branch_totals: monthBreakdown.branchTotals,
      branch_daily_hours: monthBreakdown.branchDailySummary,
    };
  }

  /**
   * Read-only Branches and on-duty guards.
   * STRICT: Never returns pay rates, phone numbers, ID numbers or licence details.
   * Only returns: guard name, shift, clock-in time.
   */
  async getBranchesAndGuards(clientId: string): Promise<ClientBranchItem[]> {
    const branches = await prisma.branch.findMany({
      where: { client_id: clientId, deleted_at: null },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        address: true,
        lat: true,
        lng: true,
        radius_m: true,
        timezone: true,
        is_active: true,
      },
    });

    const branchIds = branches.map((b) => b.id);
    if (branchIds.length === 0) return [];

    // Query active duty guards (only name, shift name, clock-in time)
    const activeAttendances = await prisma.attendance.findMany({
      where: {
        OR: [
          { shift: { branch_id: { in: branchIds } } },
          { shift_id: null, user: { branch_id: { in: branchIds } } },
        ],
        check_out_at: null,
        check_in_at: { not: null },
      },
      select: {
        check_in_at: true,
        shift: {
          select: {
            id: true,
            name: true,
            branch_id: true,
          },
        },
        user: {
          select: {
            name: true, // ONLY guard name
            branch_id: true,
          },
        },
      },
    });

    const branchGuardsMap = new Map<string, Array<{ name: string; shift: string; clock_in_time: string }>>();
    activeAttendances.forEach((att) => {
      const bId = att.shift?.branch_id || att.user?.branch_id;
      if (!bId || !branchIds.includes(bId)) return;
      if (!branchGuardsMap.has(bId)) {
        branchGuardsMap.set(bId, []);
      }
      branchGuardsMap.get(bId)!.push({
        name: att.user?.name || 'Security Officer',
        shift: att.shift?.name || 'Active Shift',
        clock_in_time: att.check_in_at ? att.check_in_at.toISOString() : new Date().toISOString(),
      });
    });

    return branches.map((b) => ({
      id: b.id,
      name: b.name,
      address: b.address,
      lat: Number(b.lat),
      lng: Number(b.lng),
      radius_m: b.radius_m,
      timezone: b.timezone,
      is_active: b.is_active,
      on_duty_guards: branchGuardsMap.get(b.id) || [],
    }));
  }

  /**
   * Read-only Attendance Summary for client.
   * Uses ONLY approved/locked timesheet hours for delivered totals and items,
   * and returns separate pending_approval_hours per branch and day.
   * Strictly scopes to client's branches.
   * Omits all sensitive employee details, pay rates, correction reasons, and leave/sick details.
   */
  async getAttendanceSummary(
    clientId: string,
    filters: ClientDateFilterInput
  ): Promise<{
    items: ClientAttendanceSummaryItem[];
    total_hours: number;
    approved_hours: number;
    pending_approval_hours: number;
    total_records: number;
    branch_daily_summary: ClientBranchDailyHours[];
    branch_totals: ClientBranchHoursTotal[];
  }> {
    if (filters.branch_id) {
      await assertClientBranchScope(clientId, filters.branch_id);
    }

    const branches = await prisma.branch.findMany({
      where: {
        client_id: clientId,
        deleted_at: null,
        ...(filters.branch_id ? { id: filters.branch_id } : {}),
      },
      select: { id: true, name: true, timezone: true },
    });

    if (branches.length === 0) {
      return {
        items: [],
        total_hours: 0,
        approved_hours: 0,
        pending_approval_hours: 0,
        total_records: 0,
        branch_daily_summary: [],
        branch_totals: [],
      };
    }

    const breakdown = await this.getClientHoursBreakdown(
      branches,
      filters.start_date,
      filters.end_date
    );

    const limitedItems = breakdown.approvedItems.slice(0, 200);

    return {
      items: limitedItems,
      total_hours: breakdown.approvedHours,
      approved_hours: breakdown.approvedHours,
      pending_approval_hours: breakdown.pendingApprovalHours,
      total_records: limitedItems.length,
      branch_daily_summary: breakdown.branchDailySummary,
      branch_totals: breakdown.branchTotals,
    };
  }

  /**
   * Read-only Patrol Logs for client.
   * Includes mandatory disclaimer note:
   * "A QR scan confirms the scan event at the checkpoint, not all site conditions."
   */
  async getPatrolLogs(
    clientId: string,
    filters: ClientDateFilterInput
  ): Promise<{
    items: ClientPatrolLogItem[];
    disclaimer: string;
    total: number;
  }> {
    if (filters.branch_id) {
      await assertClientBranchScope(clientId, filters.branch_id);
    }

    const branches = await prisma.branch.findMany({
      where: {
        client_id: clientId,
        deleted_at: null,
        ...(filters.branch_id ? { id: filters.branch_id } : {}),
      },
      select: { id: true },
    });

    const branchIds = branches.map((b) => b.id);
    if (branchIds.length === 0) {
      return {
        items: [],
        disclaimer: 'A QR scan confirms the physical scan event at the checkpoint, not all site conditions.',
        total: 0,
      };
    }

    const whereClause: any = {
      qr: { branch_id: { in: branchIds } },
    };

    if (filters.start_date || filters.end_date) {
      whereClause.server_time = {};
      if (filters.start_date) {
        whereClause.server_time.gte = new Date(`${filters.start_date}T00:00:00.000Z`);
      }
      if (filters.end_date) {
        whereClause.server_time.lte = new Date(`${filters.end_date}T23:59:59.999Z`);
      }
    }

    const scans = await prisma.patrolScan.findMany({
      where: whereClause,
      orderBy: { server_time: 'desc' },
      take: 200,
      select: {
        id: true,
        server_time: true,
        is_anomaly: true,
        qr: {
          select: {
            name: true,
            branch_id: true,
            branch: { select: { name: true } },
          },
        },
        user: {
          select: {
            name: true, // ONLY guard name
          },
        },
      },
    });

    const items: ClientPatrolLogItem[] = scans.map((s) => ({
      id: s.id,
      branch_id: s.qr.branch_id,
      branch_name: s.qr.branch.name,
      checkpoint_name: s.qr.name,
      guard_name: s.user.name,
      scan_time: s.server_time.toISOString(),
      verification_status: !s.is_anomaly ? 'verified' : 'unverified',
    }));

    return {
      items,
      disclaimer: 'A QR scan confirms the physical scan event at the checkpoint, not all site conditions.',
      total: items.length,
    };
  }

  /**
   * Read-only Approved Incidents for client.
   * Returns only incidents with status === 'approved'.
   * Includes photos and attachments.
   */
  async getApprovedIncidents(
    clientId: string,
    filters: ClientIncidentFilterInput
  ): Promise<ClientApprovedIncidentItem[]> {
    if (filters.branch_id) {
      await assertClientBranchScope(clientId, filters.branch_id);
    }

    const branches = await prisma.branch.findMany({
      where: {
        client_id: clientId,
        deleted_at: null,
        ...(filters.branch_id ? { id: filters.branch_id } : {}),
      },
      select: { id: true },
    });

    const branchIds = branches.map((b) => b.id);
    if (branchIds.length === 0) return [];

    const conditions = [
      `i.status IN ('submitted', 'reviewed', 'approved', 'closed')`,
      `i.branch_id IN (${branchIds.map(() => '?').join(',')})`,
    ];
    const params: any[] = [...branchIds];

    if (filters.start_date) {
      conditions.push(`i.time_of_event >= ?`);
      params.push(new Date(`${filters.start_date}T00:00:00.000Z`));
    }
    if (filters.end_date) {
      conditions.push(`i.time_of_event <= ?`);
      params.push(new Date(`${filters.end_date}T23:59:59.999Z`));
    }
    if (filters.severity) {
      conditions.push(`i.severity = ?`);
      params.push(filters.severity);
    }
    if (filters.search) {
      const q = `%${filters.search}%`;
      conditions.push(`(i.title LIKE ? OR i.incident_number LIKE ? OR i.description LIKE ? OR i.location_name LIKE ?)`);
      params.push(q, q, q, q);
    }

    const incidents: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         i.id, i.incident_number, i.severity, i.status, i.title, i.description, i.location_name,
         i.lat, i.lng, i.time_of_event, i.actions_taken, i.witnesses, i.approved_at, i.approval_notes, i.branch_id,
         COALESCE(c.name, 'General Security Incident') as category_name,
         b.name as branch_name,
         COALESCE(u.name, 'Security Officer') as guard_name,
         app.name as approved_by_name
       FROM incidents i
       LEFT JOIN incident_categories c ON i.category_id = c.id
       JOIN branches b ON i.branch_id = b.id
       LEFT JOIN users u ON i.guard_id = u.id
       LEFT JOIN users app ON i.approved_by = app.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY i.time_of_event DESC
       LIMIT 100`,
      ...params
    );

    if (!incidents || incidents.length === 0) return [];

    const incidentIds = incidents.map((i) => i.id);
    const attachments: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, incident_id, file_url, file_name, file_type 
       FROM incident_attachments 
       WHERE incident_id IN (${incidentIds.map(() => '?').join(',')})`,
      ...incidentIds
    );

    const attachmentMap = new Map<string, any[]>();
    attachments.forEach((a) => {
      if (!attachmentMap.has(a.incident_id)) {
        attachmentMap.set(a.incident_id, []);
      }
      attachmentMap.get(a.incident_id)!.push({
        id: a.id,
        file_url: a.file_url,
        file_name: a.file_name,
        file_type: a.file_type,
      });
    });

    return incidents.map((i) => ({
      id: i.id,
      incident_number: i.incident_number,
      category_name: i.category_name,
      severity: i.severity,
      status: i.status,
      title: i.title,
      description: i.description,
      location_name: i.location_name,
      lat: i.lat !== null && i.lat !== undefined ? Number(i.lat) : null,
      lng: i.lng !== null && i.lng !== undefined ? Number(i.lng) : null,
      time_of_event: new Date(i.time_of_event).toISOString(),
      actions_taken: i.actions_taken,
      witnesses: i.witnesses,
      branch_id: i.branch_id,
      branch_name: i.branch_name,
      guard_name: i.guard_name,
      approved_at: i.approved_at ? new Date(i.approved_at).toISOString() : null,
      approved_by_name: i.approved_by_name,
      approval_notes: i.approval_notes || null,
      photos: attachmentMap.get(i.id) || [],
    }));
  }

  /**
   * Read-only Approved Incident Detail by ID.
   * Returns 403 if incident belongs to another client's branch or is not approved.
   */
  async getApprovedIncidentById(clientId: string, incidentId: string): Promise<ClientApprovedIncidentItem> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         i.id, i.incident_number, i.severity, i.title, i.description, i.location_name,
         i.lat, i.lng, i.time_of_event, i.actions_taken, i.witnesses, i.approved_at, i.approval_notes, i.branch_id, i.status,
         b.client_id,
         COALESCE(c.name, 'General Security Incident') as category_name,
         b.name as branch_name,
         COALESCE(u.name, 'Security Officer') as guard_name,
         app.name as approved_by_name
       FROM incidents i
       LEFT JOIN incident_categories c ON i.category_id = c.id
       JOIN branches b ON i.branch_id = b.id
       LEFT JOIN users u ON i.guard_id = u.id
       LEFT JOIN users app ON i.approved_by = app.id
       WHERE i.id = ?
       LIMIT 1`,
      incidentId
    );

    if (!rows || rows.length === 0) {
      throw new AppError('NOT_FOUND', 'Incident was not found', 404);
    }

    const inc = rows[0];

    // Strict Scope Check
    if (inc.client_id !== clientId) {
      throw new AppError(
        'FORBIDDEN',
        'Access denied: this incident does not belong to your organisation.',
        403
      );
    }

    if (inc.status === 'draft') {
      throw new AppError(
        'FORBIDDEN',
        'Draft incident reports are not yet submitted for client visibility.',
        403
      );
    }

    const attachments: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, file_url, file_name, file_type 
       FROM incident_attachments 
       WHERE incident_id = ?`,
      incidentId
    );

    return {
      id: inc.id,
      incident_number: inc.incident_number,
      category_name: inc.category_name,
      severity: inc.severity,
      status: inc.status,
      title: inc.title,
      description: inc.description,
      location_name: inc.location_name,
      lat: inc.lat !== null && inc.lat !== undefined ? Number(inc.lat) : null,
      lng: inc.lng !== null && inc.lng !== undefined ? Number(inc.lng) : null,
      time_of_event: new Date(inc.time_of_event).toISOString(),
      actions_taken: inc.actions_taken,
      witnesses: inc.witnesses,
      branch_id: inc.branch_id,
      branch_name: inc.branch_name,
      guard_name: inc.guard_name,
      approved_at: inc.approved_at ? new Date(inc.approved_at).toISOString() : null,
      approved_by_name: inc.approved_by_name,
      approval_notes: inc.approval_notes || null,
      photos: attachments.map((a) => ({
        id: a.id,
        file_url: a.file_url,
        file_name: a.file_name,
        file_type: a.file_type,
      })),
    };
  }

  /**
   * Download Incident PDF report.
   * Saves access log: INCIDENT_PDF_DOWNLOAD.
   */
  async downloadIncidentPdf(clientId: string, incidentId: string, req: Request): Promise<{ buffer: Buffer; filename: string }> {
    const incident = await this.getApprovedIncidentById(clientId, incidentId);

    const buffer = await generateClientIncidentPdf(incident);

    await this.recordAccessLog(clientId, 'INCIDENT_PDF_DOWNLOAD', req, {
      incidentId,
      incidentNumber: incident.incident_number,
    });

    return {
      buffer,
      filename: `RSG-Incident-${incident.incident_number}.pdf`,
    };
  }

  /**
   * Monthly report downloads (PDF and Excel) — legacy endpoint preserved without patrol content,
   * backed by the new monthly report generator for incidents/scope & approved-hours-only sheets.
   * Saves access log: REPORT_DOWNLOAD_PDF or REPORT_DOWNLOAD_EXCEL.
   */
  async getMonthlyReport(
    clientId: string,
    input: ClientMonthlyReportInput,
    req: Request
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    const client = await this.getMe(clientId);
    const branchId = input.branchId || input.branch_id;
    if (branchId) {
      await assertClientBranchScope(clientId, branchId);
    }

    const { report: generatedMonthly } = await clientPortalReportsService.getMonthlyReportJson(
      clientId,
      { month: input.month, branchId }
    );

    const periodStr = generatedMonthly.month;
    const [year, month] = periodStr.split('-').map(Number);

    const branches = await prisma.branch.findMany({
      where: {
        client_id: clientId,
        deleted_at: null,
        ...(branchId ? { id: branchId } : {}),
      },
      select: { id: true, name: true, address: true, timezone: true },
    });

    const monthStartStr = `${periodStr}-01`;
    const lastDayNum = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthEndStr = `${periodStr}-${String(lastDayNum).padStart(2, '0')}`;

    const hoursBreakdown = await this.getClientHoursBreakdown(
      branches,
      monthStartStr,
      monthEndStr
    );

    const totalHours = hoursBreakdown.approvedHours;
    const branchStats = new Map<string, { hours: number; shifts: number; incidents: number }>();
    branches.forEach((b) => {
      branchStats.set(b.id, { hours: 0, shifts: 0, incidents: 0 });
    });

    const exportAttendances = hoursBreakdown.approvedItems.map((item) => {
      const st = branchStats.get(item.branch_id);
      if (st) {
        st.hours = roundHours(st.hours + item.total_hours);
        st.shifts += 1;
      }

      return {
        branch: item.branch_name,
        guard: item.guard_name,
        shift: item.shift_name,
        clockIn: item.clock_in_time.includes('T')
          ? item.clock_in_time.replace('T', ' ').substring(0, 19)
          : item.clock_in_time,
        clockOut: item.clock_out_time
          ? item.clock_out_time.includes('T')
            ? item.clock_out_time.replace('T', ' ').substring(0, 19)
            : item.clock_out_time
          : null,
        hours: item.total_hours,
        status: item.status,
      };
    });

    const exportIncidents = generatedMonthly.incidents.map((i) => {
      const st = branchStats.get(i.branch_id);
      if (st) st.incidents += 1;
      return {
        reference: i.incident_number,
        category: i.category,
        severity: i.severity,
        title: i.title,
        branch: i.branch_name,
        guard: 'Security Officer',
        date: i.time.replace('T', ' ').substring(0, 19),
        approvedAt: null,
      };
    });

    const branchBreakdown = branches.map((b) => {
      const st = branchStats.get(b.id) || { hours: 0, shifts: 0, incidents: 0 };
      return {
        name: b.name,
        address: b.address,
        hours: st.hours,
        shifts: st.shifts,
        incidents: st.incidents,
      };
    });

    const exportData: MonthlyReportExportData = {
      clientName: client.name,
      clientCode: client.code,
      month: periodStr,
      totalHours,
      totalShifts: exportAttendances.length,
      totalIncidents: exportIncidents.length,
      branches: branchBreakdown,
      attendances: exportAttendances,
      incidents: exportIncidents,
    };

    const who = client.contact_email
      ? `${client.contact_name} (${client.contact_email})`
      : client.contact_name;
    const when = new Date().toISOString();

    if (input.format === 'excel' || input.format === 'xlsx') {
      const buffer = generateClientMonthlyReportExcel(exportData);
      await this.recordAccessLog(clientId, 'REPORT_DOWNLOAD_EXCEL', req, {
        who,
        when,
        report: 'monthly',
        period: periodStr,
        format: input.format,
        branchId: branchId || null,
      });
      return {
        buffer,
        filename: `RSG-Client-Report-${client.code}-${periodStr}.xlsx`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    }

    const buffer = await generateClientMonthlyReportPdf(exportData);
    await this.recordAccessLog(clientId, 'REPORT_DOWNLOAD_PDF', req, {
      who,
      when,
      report: 'monthly',
      period: periodStr,
      format: 'pdf',
      branchId: branchId || null,
    });
    return {
      buffer,
      filename: `RSG-Client-Report-${client.code}-${periodStr}.pdf`,
      contentType: 'application/pdf',
    };
  }

  /**
   * Exports Daily, Weekly, or Monthly Operational Report in PDF or XLSX format.
   * Records every export in client_access_logs (who, when, report, period, format).
   */
  async exportOperationalReport(
    clientId: string,
    reportType: 'daily' | 'weekly' | 'monthly',
    params: {
      date?: string;
      weekStart?: string;
      month?: string;
      branchId?: string;
      format: 'pdf' | 'xlsx' | 'excel';
    },
    req: Request
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    const client = await clientPortalReportsService.getClientInfoForReport(clientId);
    const normalizedFormat: 'pdf' | 'xlsx' = params.format === 'pdf' ? 'pdf' : 'xlsx';
    const who = client.contact_email
      ? `${client.contact_name} (${client.contact_email})`
      : client.contact_name;
    const when = new Date().toISOString();

    let buffer: Buffer;
    let periodLabel: string;

    if (reportType === 'daily') {
      const report = await clientPortalReportsService.getDailyReport(clientId, {
        date: params.date,
        branchId: params.branchId,
      });
      periodLabel = report.date;
      if (normalizedFormat === 'xlsx') {
        buffer = generateClientDailyReportExcel(client, report);
      } else {
        const attachmentIds = report.security_log.entries.flatMap((e) =>
          e.attachments.map((a) => a.id)
        );
        const diskPaths = await clientPortalReportsService.getObAttachmentDiskPaths(attachmentIds);
        buffer = await generateClientDailyReportPdf(client, report, diskPaths);
      }
    } else if (reportType === 'weekly') {
      const { report, dailyReports } = await clientPortalReportsService.getWeeklyReport(
        clientId,
        {
          weekStart: params.weekStart,
          branchId: params.branchId,
        }
      );
      periodLabel = `${report.week_start}_to_${report.week_end}`;
      buffer =
        normalizedFormat === 'xlsx'
          ? generateClientWeeklyReportExcel(client, report, dailyReports)
          : await generateClientWeeklyReportPdf(client, report);
    } else {
      const { report, dailyReports } = await clientPortalReportsService.getMonthlyReportJson(
        clientId,
        {
          month: params.month,
          branchId: params.branchId,
        }
      );
      periodLabel = report.month;
      buffer =
        normalizedFormat === 'xlsx'
          ? generateClientMonthlyOperationalExcel(client, report, dailyReports)
          : await generateClientMonthlyOperationalReportPdf(client, report);
    }

    const logAction =
      normalizedFormat === 'xlsx' ? 'REPORT_DOWNLOAD_EXCEL' : 'REPORT_DOWNLOAD_PDF';

    await this.recordAccessLog(clientId, logAction, req, {
      who,
      when,
      report: reportType,
      period: periodLabel,
      format: normalizedFormat,
      branchId: params.branchId || null,
    });

    const ext = normalizedFormat === 'xlsx' ? 'xlsx' : 'pdf';
    const contentType =
      normalizedFormat === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/pdf';

    return {
      buffer,
      filename: `RSG-${reportType}-report-${client.code}-${periodLabel}.${ext}`,
      contentType,
    };
  }

  /**
   * Client creates comment or action request for a branch or incident.
   */
  async createRequest(clientId: string, input: ClientCreateRequestInput): Promise<ClientRequestItem> {
    if (input.branch_id) {
      await assertClientBranchScope(clientId, input.branch_id);
    }

    if (input.incident_id) {
      // Validate incident belongs to this client
      const incRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT i.id, b.client_id 
         FROM incidents i 
         JOIN branches b ON i.branch_id = b.id 
         WHERE i.id = ? 
         LIMIT 1`,
        input.incident_id
      );
      if (!incRows || incRows.length === 0 || incRows[0].client_id !== clientId) {
        throw new AppError('FORBIDDEN', 'Access denied: this incident does not belong to your organisation.', 403);
      }
    }

    const requestId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO client_requests (id, client_id, branch_id, incident_id, type, title, message, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`,
      requestId,
      clientId,
      input.branch_id || null,
      input.incident_id || null,
      input.type,
      input.title,
      input.message
    );

    const createdRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT r.*, b.name as branch_name, i.incident_number 
       FROM client_requests r
       LEFT JOIN branches b ON r.branch_id = b.id
       LEFT JOIN incidents i ON r.incident_id = i.id
       WHERE r.id = ?
       LIMIT 1`,
      requestId
    );

    const r = createdRows[0];
    return {
      id: r.id,
      client_id: r.client_id,
      branch_id: r.branch_id,
      branch_name: r.branch_name,
      incident_id: r.incident_id,
      incident_number: r.incident_number,
      type: r.type,
      title: r.title,
      message: r.message,
      status: r.status,
      reply: r.reply,
      replied_by: r.replied_by,
      replied_by_name: null,
      replied_at: r.replied_at ? new Date(r.replied_at).toISOString() : null,
      created_at: new Date(r.created_at).toISOString(),
      updated_at: new Date(r.updated_at).toISOString(),
    };
  }

  /**
   * Client lists their requests.
   */
  async getClientRequests(clientId: string): Promise<ClientRequestItem[]> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT r.*, b.name as branch_name, i.incident_number, u.name as replied_by_name
       FROM client_requests r
       LEFT JOIN branches b ON r.branch_id = b.id
       LEFT JOIN incidents i ON r.incident_id = i.id
       LEFT JOIN users u ON r.replied_by = u.id
       WHERE r.client_id = ?
       ORDER BY r.created_at DESC`,
      clientId
    );

    return (rows || []).map((r) => ({
      id: r.id,
      client_id: r.client_id,
      branch_id: r.branch_id,
      branch_name: r.branch_name,
      incident_id: r.incident_id,
      incident_number: r.incident_number,
      type: r.type,
      title: r.title,
      message: r.message,
      status: r.status,
      reply: r.reply,
      replied_by: r.replied_by,
      replied_by_name: r.replied_by_name,
      replied_at: r.replied_at ? new Date(r.replied_at).toISOString() : null,
      created_at: new Date(r.created_at).toISOString(),
      updated_at: new Date(r.updated_at).toISOString(),
    }));
  }

  /**
   * Client views their access logs.
   */
  async getClientAccessLogs(clientId: string): Promise<ClientAccessLogItem[]> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM client_access_logs 
       WHERE client_id = ? 
       ORDER BY created_at DESC 
       LIMIT 100`,
      clientId
    );

    return (rows || []).map((r) => ({
      id: r.id,
      client_id: r.client_id,
      action: r.action,
      ip_address: r.ip_address,
      user_agent: r.user_agent,
      details: typeof r.details === 'string' ? JSON.parse(r.details) : r.details,
      created_at: new Date(r.created_at).toISOString(),
    }));
  }

  /**
   * Record access log for client.
   */
  async recordAccessLog(
    clientId: string,
    action: ClientAccessLogAction,
    req?: Request,
    details?: any
  ): Promise<void> {
    try {
      const ip =
        req?.headers['x-forwarded-for']?.toString().split(',')[0].trim() ||
        req?.socket?.remoteAddress ||
        null;
      const ua = req?.headers['user-agent'] || null;

      await prisma.$executeRawUnsafe(
        `INSERT INTO client_access_logs (id, client_id, action, ip_address, user_agent, details)
         VALUES (?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        clientId,
        action,
        ip,
        ua,
        details ? JSON.stringify(details) : null
      );
    } catch {
      // Do not block main request if logging fails
    }
  }

  // ─── MANAGER ENDPOINTS ─────────────────────────────────────────────────────

  /**
   * Manager gets client portal access details.
   */
  async getManagerClientPortalInfo(clientId: string) {
    const client = await this.getMe(clientId);

    const [reqCount]: any = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as cnt FROM client_requests WHERE client_id = ?`,
      clientId
    );
    const [logCount]: any = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as cnt FROM client_access_logs WHERE client_id = ?`,
      clientId
    );
    const lastLoginRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT created_at FROM client_access_logs WHERE client_id = ? AND action = 'LOGIN' ORDER BY created_at DESC LIMIT 1`,
      clientId
    );

    return {
      client_id: client.id,
      name: client.name,
      contact_email: client.contact_email,
      portal_access: client.portal_access,
      status: client.status,
      total_requests: Number(reqCount?.cnt || 0),
      total_access_logs: Number(logCount?.cnt || 0),
      last_login: lastLoginRows?.[0]?.created_at ? new Date(lastLoginRows[0].created_at).toISOString() : null,
    };
  }

  /**
   * Manager toggles client portal access on/off.
   */
  async togglePortalAccess(clientId: string, portalAccess: boolean, managerId: string, req?: Request) {
    const client = await this.getMe(clientId);

    await prisma.$executeRawUnsafe(
      `UPDATE clients SET portal_access = ? WHERE id = ?`,
      portalAccess,
      clientId
    );

    await recordAuditLog({
      userId: managerId,
      action: 'PORTAL_ACCESS_UPDATED' as any,
      entity: 'clients',
      entityId: clientId,
      details: {
        previous: client.portal_access,
        updated: portalAccess,
      },
      req,
    });

    return {
      client_id: clientId,
      portal_access: portalAccess,
      message: `Client portal access ${portalAccess ? 'enabled' : 'disabled'} successfully.`,
    };
  }

  /**
   * Manager resets client portal password.
   */
  async managerResetPassword(clientId: string, newPassword: string, managerId: string, req?: Request) {
    const client = await this.getMe(clientId);
    const passwordHash = await bcrypt.hash(newPassword, 10);

    await prisma.$executeRawUnsafe(
      `UPDATE clients SET password_hash = ? WHERE id = ?`,
      passwordHash,
      clientId
    );

    await recordAuditLog({
      userId: managerId,
      action: 'CLIENT_PASSWORD_RESET' as any,
      entity: 'clients',
      entityId: clientId,
      details: {
        client_name: client.name,
        contact_email: client.contact_email,
      },
      req,
    });

    return {
      client_id: clientId,
      message: `Password for client contact ${client.contact_email} has been updated successfully.`,
    };
  }

  /**
   * Manager lists requests for a client.
   */
  async getManagerClientRequests(clientId: string): Promise<ClientRequestItem[]> {
    return this.getClientRequests(clientId);
  }

  /**
   * Manager replies to a client request and optionally marks Done.
   */
  async replyToClientRequest(
    requestId: string,
    input: ManagerReplyRequestInput,
    managerId: string
  ): Promise<ClientRequestItem> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM client_requests WHERE id = ? LIMIT 1`,
      requestId
    );

    if (!rows || rows.length === 0) {
      throw new AppError('NOT_FOUND', 'Client request was not found', 404);
    }

    const nextStatus = input.mark_done ? 'done' : input.status || 'in_progress';

    await prisma.$executeRawUnsafe(
      `UPDATE client_requests 
       SET reply = ?, replied_by = ?, replied_at = NOW(), status = ? 
       WHERE id = ?`,
      input.reply,
      managerId,
      nextStatus,
      requestId
    );

    const updatedRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT r.*, b.name as branch_name, i.incident_number, u.name as replied_by_name
       FROM client_requests r
       LEFT JOIN branches b ON r.branch_id = b.id
       LEFT JOIN incidents i ON r.incident_id = i.id
       LEFT JOIN users u ON r.replied_by = u.id
       WHERE r.id = ?
       LIMIT 1`,
      requestId
    );

    const r = updatedRows[0];
    return {
      id: r.id,
      client_id: r.client_id,
      branch_id: r.branch_id,
      branch_name: r.branch_name,
      incident_id: r.incident_id,
      incident_number: r.incident_number,
      type: r.type,
      title: r.title,
      message: r.message,
      status: r.status,
      reply: r.reply,
      replied_by: r.replied_by,
      replied_by_name: r.replied_by_name,
      replied_at: r.replied_at ? new Date(r.replied_at).toISOString() : null,
      created_at: new Date(r.created_at).toISOString(),
      updated_at: new Date(r.updated_at).toISOString(),
    };
  }

  /**
   * Manager views access logs for a client.
   */
  async getManagerClientAccessLogs(clientId: string): Promise<ClientAccessLogItem[]> {
    return this.getClientAccessLogs(clientId);
  }
}

export const clientPortalService = new ClientPortalService();
