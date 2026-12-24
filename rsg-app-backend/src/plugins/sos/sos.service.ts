import crypto from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { initSosDb } from './sos.db';
import { resolveTimeZone } from '../../utils/timezone';
import {
  TriggerSosInput,
  AcknowledgeSosInput,
  ResolveSosInput,
  GuardUpdateInput,
  AddNoteInput,
  ListSosQuery,
} from './sos.validation';
import { SosAlert, SosHistoryItem, SosActiveSummary } from './types';

export class SosService {
  /**
   * Helper to ensure database tables are initialized.
   */
  private async ensureDb(): Promise<void> {
    await initSosDb();
  }

  /**
   * Convert HH:mm time string to minutes from midnight.
   */
  private parseTimeToMinutes(timeStr: string): number {
    const [h, m] = timeStr.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return 0;
    return h * 60 + m;
  }

  /**
   * Resolve local wall-clock date string (YYYY-MM-DD), minutes from midnight,
   * and day of week (0-6, Sun-Sat) for a branch's IANA timezone.
   */
  private getBranchWallClock(
    date: Date,
    timeZone?: string | null
  ): { dateStr: string; minutesFromMidnight: number; dayOfWeek: number } {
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
        dateStr: date.toISOString().slice(0, 10),
        minutesFromMidnight: date.getUTCHours() * 60 + date.getUTCMinutes(),
        dayOfWeek: date.getUTCDay(),
      };
    }
  }

  /**
   * Fetch approved leave dates (YYYY-MM-DD) for a guard around the target date.
   * Gracefully returns an empty set if the leave plugin table does not exist.
   */
  private async getApprovedLeaveDates(userId: string, referenceDate: Date): Promise<Set<string>> {
    const leaveDates = new Set<string>();
    try {
      const from = new Date(referenceDate.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const to = new Date(referenceDate.getTime() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const rows = await prisma.$queryRawUnsafe<{ start_date: string; end_date: string }[]>(
        `SELECT start_date, end_date FROM leave_requests
         WHERE status = 'approved' AND user_id = ? AND end_date >= ? AND start_date <= ?`,
        userId,
        from,
        to
      );

      for (const row of rows) {
        const startStr = String(row.start_date).slice(0, 10);
        const endStr = String(row.end_date).slice(0, 10);
        const effStart = startStr > from ? startStr : from;
        const effEnd = endStr < to ? endStr : to;
        if (!effStart || !effEnd || effStart > effEnd) continue;

        const [sy, sm, sd] = effStart.split('-').map(Number);
        const [ey, em, ed] = effEnd.split('-').map(Number);
        const cur = new Date(Date.UTC(sy, sm - 1, sd));
        const end = new Date(Date.UTC(ey, em - 1, ed));
        while (cur <= end) {
          leaveDates.add(cur.toISOString().slice(0, 10));
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
      }
    } catch {
      // Leave plugin table may not be initialized
    }
    return leaveDates;
  }

  /**
   * Check whether a shift assignment is active on a given calendar date (YYYY-MM-DD).
   */
  private isAssignmentActiveOnDate(
    assignment: {
      start_date: Date;
      end_date: Date | null;
      days_of_week: unknown;
      excluded_dates: unknown;
    },
    targetDateStr: string,
    targetDow: number,
    approvedLeaveDates: Set<string>
  ): boolean {
    const startStr = assignment.start_date.toISOString().slice(0, 10);
    const endStr = assignment.end_date ? assignment.end_date.toISOString().slice(0, 10) : null;

    if (endStr && endStr < startStr) return false;
    if (targetDateStr < startStr) return false;
    if (endStr && targetDateStr > endStr) return false;

    if (Array.isArray(assignment.days_of_week) && assignment.days_of_week.length > 0) {
      if (!(assignment.days_of_week as number[]).includes(targetDow)) {
        return false;
      }
    }

    const excluded = Array.isArray(assignment.excluded_dates)
      ? (assignment.excluded_dates as string[])
      : [];
    if (excluded.includes(targetDateStr)) return false;
    if (approvedLeaveDates.has(targetDateStr)) return false;

    return true;
  }

  /**
   * Resolves the guard's shift and branch for an SOS alert or config lookup.
   * Priority:
   * 1. Explicit shift_id (deriving branch_id from that shift if not explicitly given)
   * 2. Active checked-in attendance record
   * 3. Active / today's shift assignment (in branch timezone, handling overnight shifts)
   * 4. Guard profile branch_id
   * 5. Guard's nearest upcoming non-voided shift assignment branch (branch only)
   * 6. First active branch fallback (ensures SOS never fails due to missing branch)
   */
  async resolveGuardShiftAndBranch(
    userId: string,
    options?: {
      inputShiftId?: string | null;
      inputBranchId?: string | null;
      userBranchId?: string | null;
      referenceDate?: Date;
      allowAnyBranchFallback?: boolean;
    }
  ): Promise<{ shiftId?: string; branchId?: string }> {
    const explicitBranchId = options?.inputBranchId || undefined;
    let branchId = explicitBranchId;
    let shiftId = options?.inputShiftId || undefined;
    const referenceDate = options?.referenceDate || new Date();

    // 1. If shift_id was explicitly provided, derive branch_id from it if needed
    if (shiftId && !branchId) {
      const explicitShift = await prisma.shift.findUnique({
        where: { id: shiftId },
        select: { id: true, branch_id: true },
      });
      if (explicitShift?.branch_id) {
        branchId = explicitShift.branch_id;
      }
    }

    // 2. Check active checked-in attendance to auto-detect shift & branch
    if (!shiftId || !branchId) {
      const activeAttendance = await prisma.attendance.findFirst({
        where: {
          user_id: userId,
          status: 'checked_in',
          check_out_at: null,
        },
        include: {
          shift: { select: { id: true, branch_id: true, name: true } },
        },
        orderBy: { check_in_at: 'desc' },
      });

      if (activeAttendance) {
        const attendanceBranchId = activeAttendance.shift?.branch_id;
        if (!branchId && attendanceBranchId) {
          branchId = attendanceBranchId;
        }
        if (
          !shiftId &&
          activeAttendance.shift_id &&
          (!explicitBranchId || attendanceBranchId === explicitBranchId)
        ) {
          shiftId = activeAttendance.shift_id;
        }
      }
    }

    // 3. Check the guard's shift assignments (active now or scheduled for today)
    let validAssignments: Array<{
      id: string;
      shift_id: string;
      start_date: Date;
      end_date: Date | null;
      days_of_week: unknown;
      excluded_dates: unknown;
      shift: {
        id: string;
        branch_id: string;
        name: string;
        start_time: string;
        end_time: string;
        branch: { id: string; name: string; timezone: string; is_active: boolean; deleted_at: Date | null };
      };
    }> = [];

    if (!shiftId || !branchId) {
      const rawAssignments = await prisma.shiftAssignment.findMany({
        where: {
          user_id: userId,
          shift: {
            deleted_at: null,
            is_active: true,
          },
        },
        include: {
          shift: {
            select: {
              id: true,
              branch_id: true,
              name: true,
              start_time: true,
              end_time: true,
              branch: {
                select: {
                  id: true,
                  name: true,
                  timezone: true,
                  is_active: true,
                  deleted_at: true,
                },
              },
            },
          },
        },
        orderBy: { start_date: 'asc' },
      });

      // Filter out voided assignments (end_date < start_date) and inactive/deleted branches
      validAssignments = rawAssignments.filter((a) => {
        if (!a.shift?.branch || !a.shift.branch.is_active || a.shift.branch.deleted_at) {
          return false;
        }
        if (a.end_date && a.end_date.getTime() < a.start_date.getTime()) {
          return false;
        }
        if (explicitBranchId && a.shift.branch_id !== explicitBranchId) {
          return false;
        }
        return true;
      });

      if (validAssignments.length > 0) {
        const approvedLeaveDates = await this.getApprovedLeaveDates(userId, referenceDate);

        let bestMatch: { shiftId: string; branchId: string; score: number } | null = null;

        for (const a of validAssignments) {
          const wall = this.getBranchWallClock(referenceDate, a.shift.branch.timezone);
          const todayMidnight = new Date(`${wall.dateStr}T00:00:00.000Z`);
          const yesterdayMidnight = new Date(todayMidnight.getTime() - 24 * 60 * 60 * 1000);
          const yesterdayStr = yesterdayMidnight.toISOString().slice(0, 10);
          const yesterdayDow = yesterdayMidnight.getUTCDay();

          const assignedToday = this.isAssignmentActiveOnDate(
            a,
            wall.dateStr,
            wall.dayOfWeek,
            approvedLeaveDates
          );
          const assignedYesterday = this.isAssignmentActiveOnDate(
            a,
            yesterdayStr,
            yesterdayDow,
            approvedLeaveDates
          );

          const startMin = this.parseTimeToMinutes(a.shift.start_time);
          const endMin = this.parseTimeToMinutes(a.shift.end_time);
          const isOvernight = endMin < startMin;

          const isInProgress = isOvernight
            ? (assignedToday && wall.minutesFromMidnight >= startMin) ||
              (assignedYesterday && wall.minutesFromMidnight < endMin)
            : assignedToday &&
              wall.minutesFromMidnight >= startMin &&
              wall.minutesFromMidnight < endMin;

          let score: number | null = null;
          if (isInProgress) {
            score = 0;
          } else if (assignedToday) {
            if (wall.minutesFromMidnight < startMin) {
              // Upcoming shift later today — prefer the earliest upcoming shift
              score = 10000 + (startMin - wall.minutesFromMidnight);
            } else {
              // Shift already finished earlier today — prefer the most recently ended shift
              score = 20000 + Math.max(0, wall.minutesFromMidnight - endMin);
            }
          }

          if (score !== null && (!bestMatch || score < bestMatch.score)) {
            bestMatch = {
              shiftId: a.shift.id,
              branchId: a.shift.branch_id,
              score,
            };
          }
        }

        if (bestMatch) {
          if (!shiftId) shiftId = bestMatch.shiftId;
          if (!branchId) branchId = bestMatch.branchId;
        }
      }
    }

    // 4. Fallback to guard's profile branch_id
    if (!branchId && options?.userBranchId) {
      branchId = options.userBranchId;
    }

    // 5. Fallback to guard's nearest upcoming (or most recent) non-voided shift assignment's branch
    if (!branchId && validAssignments.length > 0) {
      const todayUtcStr = referenceDate.toISOString().slice(0, 10);
      const upcoming = validAssignments.find((a) => {
        const endStr = a.end_date ? a.end_date.toISOString().slice(0, 10) : null;
        return !endStr || endStr >= todayUtcStr;
      });
      const fallbackAssignment = upcoming || validAssignments[validAssignments.length - 1];
      branchId = fallbackAssignment.shift.branch_id;
    }

    // 6. Absolute last resort: first active branch (so SOS never fails)
    if (!branchId && options?.allowAnyBranchFallback !== false) {
      const firstBranch = await prisma.branch.findFirst({
        where: { is_active: true, deleted_at: null },
        select: { id: true },
      });
      if (firstBranch) {
        branchId = firstBranch.id;
      }
    }

    return { shiftId, branchId };
  }

  /**
   * Triggers an SOS emergency alert from a guard or manager.
   * Saves: guard, shift, branch, time (device & server in UTC), GPS location, status (active).
   * Creates a critical alert in the Alerts queue with map location.
   * Creates initial step in sos_history.
   */
  async triggerSos(
    input: TriggerSosInput,
    user: { id: string; role: string; branch_id?: string | null; name?: string },
    req?: Request
  ): Promise<SosAlert> {
    await this.ensureDb();

    // Idempotency check: if request_id provided and already exists, return existing
    if (input.request_id) {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM sos_alerts WHERE request_id = ? LIMIT 1`,
        input.request_id
      );
      if (existing && existing.length > 0) {
        return (await this.getSosById(existing[0].id))!;
      }
    }

    // Determine guard user details
    const guardUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, name: true, phone: true, email: true, branch_id: true, status: true },
    });

    if (!guardUser) {
      throw new AppError('USER_NOT_FOUND', 'User profile not found', 404);
    }
    if (guardUser.status === 'suspended') {
      throw new AppError('USER_SUSPENDED', 'Suspended guards cannot access system resources', 403);
    }

    // Parse device time or fallback to now (used for accurate shift/branch resolution too)
    let deviceTime = new Date();
    if (input.device_time) {
      const parsed = new Date(input.device_time);
      if (!isNaN(parsed.getTime())) {
        deviceTime = parsed;
      }
    }

    // Resolve shift_id and branch_id (explicit -> active attendance -> assigned shift -> user branch -> fallback)
    const resolved = await this.resolveGuardShiftAndBranch(user.id, {
      inputShiftId: input.shift_id,
      inputBranchId: input.branch_id,
      userBranchId: guardUser.branch_id,
      referenceDate: deviceTime,
      allowAnyBranchFallback: true,
    });

    const branchId = resolved.branchId;
    const shiftId = resolved.shiftId;

    if (!branchId) {
      throw new AppError('BRANCH_NOT_FOUND', 'No valid branch found to register SOS alert', 400);
    }

    // Verify branch exists
    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
      select: { id: true, name: true },
    });
    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', `Branch '${branchId}' does not exist`, 404);
    }

    const sosId = crypto.randomUUID();
    const alertId = crypto.randomUUID();
    const historyId = crypto.randomUUID();

    // Map location link for response teams
    const mapUrl = `https://maps.google.com/?q=${input.lat},${input.lng}`;
    const alertMessage = `🚨 CRITICAL SOS: ${guardUser.name} triggered a panic alert at ${branch.name}. Map: ${mapUrl} (${Number(input.lat).toFixed(6)}, ${Number(input.lng).toFixed(6)})${input.note ? ` — Note: "${input.note}"` : ''}`;

    // 1. Create Critical Alert in core alerts table
    await prisma.alert.create({
      data: {
        id: alertId,
        branch_id: branch.id,
        owner_id: guardUser.id,
        type: 'panic',
        severity: 'critical',
        status: 'open',
        message: alertMessage,
      },
    });

    // 2. Insert into sos_alerts table
    await prisma.$executeRawUnsafe(
      `INSERT INTO sos_alerts (
        id, user_id, shift_id, branch_id, alert_id,
        device_time, server_time, lat, lng, accuracy_m,
        status, guard_note, request_id, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, UTC_TIMESTAMP(), ?, ?, ?,
        'active', ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP()
      )`,
      sosId,
      guardUser.id,
      shiftId || null,
      branch.id,
      alertId,
      deviceTime,
      input.lat,
      input.lng,
      input.accuracy_m ?? null,
      input.note || null,
      input.request_id || null
    );

    // 3. Create initial history step
    const initialDetails = JSON.stringify({
      lat: input.lat,
      lng: input.lng,
      accuracy_m: input.accuracy_m ?? null,
      device_time: deviceTime.toISOString(),
      map_url: mapUrl,
      shift_id: shiftId || null,
    });

    await prisma.$executeRawUnsafe(
      `INSERT INTO sos_history (
        id, sos_id, action, performed_by, role, note, details, created_at
      ) VALUES (?, ?, 'TRIGGERED', ?, ?, ?, ?, UTC_TIMESTAMP())`,
      historyId,
      sosId,
      guardUser.id,
      user.role || 'employee',
      input.note || 'SOS Panic button pressed by security guard',
      initialDetails
    );

    // 4. Audit Log
    await recordAuditLog({
      userId: user.id,
      action: 'SOS_TRIGGERED',
      entity: 'sos_alerts',
      entityId: sosId,
      details: {
        guard_name: guardUser.name,
        branch_name: branch.name,
        lat: input.lat,
        lng: input.lng,
        alert_id: alertId,
      },
      req,
    });

    const fullAlert = await this.getSosById(sosId);
    return fullAlert!;
  }

  /**
   * Retrieves single SOS alert with full details and step-by-step history.
   */
  async getSosById(id: string): Promise<SosAlert | null> {
    await this.ensureDb();

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         s.*,
         u.name as user_name,
         u.email as user_email,
         u.phone as user_phone,
         u.photo_url as user_photo_url,
         sh.name as shift_name,
         b.name as branch_name,
         b.address as branch_address,
         b.timezone as branch_timezone,
         b.lat as branch_lat,
         b.lng as branch_lng
       FROM sos_alerts s
       JOIN users u ON s.user_id = u.id
       JOIN branches b ON s.branch_id = b.id
       LEFT JOIN shifts sh ON s.shift_id = sh.id
       WHERE s.id = ?
       LIMIT 1`,
      id
    );

    if (!rows || rows.length === 0) {
      return null;
    }

    const row = rows[0];

    // Fetch history ordered chronologically
    const historyRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         h.id,
         h.sos_id,
         h.action,
         h.performed_by,
         u.name as performed_by_name,
         h.role,
         h.note,
         h.details,
         h.created_at
       FROM sos_history h
       JOIN users u ON h.performed_by = u.id
       WHERE h.sos_id = ?
       ORDER BY h.created_at ASC`,
      id
    );

    const history: SosHistoryItem[] = historyRows.map((h: any) => ({
      id: h.id,
      sos_id: h.sos_id,
      action: h.action,
      performed_by: h.performed_by,
      performed_by_name: h.performed_by_name,
      role: h.role,
      note: h.note,
      details: typeof h.details === 'string' ? JSON.parse(h.details) : h.details,
      created_at: new Date(h.created_at),
    }));

    return {
      id: row.id,
      user_id: row.user_id,
      shift_id: row.shift_id,
      branch_id: row.branch_id,
      alert_id: row.alert_id,
      device_time: new Date(row.device_time),
      server_time: new Date(row.server_time),
      lat: Number(row.lat),
      lng: Number(row.lng),
      accuracy_m: row.accuracy_m ? Number(row.accuracy_m) : null,
      status: row.status,
      guard_note: row.guard_note,
      guard_status_updated_at: row.guard_status_updated_at ? new Date(row.guard_status_updated_at) : null,
      request_id: row.request_id,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
      user_name: row.user_name,
      user_email: row.user_email,
      user_phone: row.user_phone,
      user_photo_url: row.user_photo_url,
      shift_name: row.shift_name,
      branch_name: row.branch_name,
      branch_address: row.branch_address,
      branchTimeZone: row.branch_timezone ? resolveTimeZone(row.branch_timezone, 'Europe/London') : null,
      branch_lat: row.branch_lat ? Number(row.branch_lat) : undefined,
      branch_lng: row.branch_lng ? Number(row.branch_lng) : undefined,
      history,
    };
  }

  /**
   * Lists SOS alerts with filters (branch, status, date) and pagination.
   */
  async listSos(
    query: ListSosQuery,
    branchScope?: string
  ): Promise<{
    items: SosAlert[];
    pagination: { page: number; limit: number; totalItems: number; totalPages: number };
  }> {
    await this.ensureDb();

    const conditions: string[] = ['1=1'];
    const params: any[] = [];

    // Branch scoping
    const effectiveBranchId = branchScope || query.branch_id;
    if (effectiveBranchId) {
      conditions.push('s.branch_id = ?');
      params.push(effectiveBranchId);
    }

    if (query.status && query.status !== 'all') {
      conditions.push('s.status = ?');
      params.push(query.status);
    }

    if (query.start_date) {
      conditions.push('s.created_at >= ?');
      params.push(new Date(query.start_date));
    }

    if (query.end_date) {
      conditions.push('s.created_at <= ?');
      params.push(new Date(query.end_date));
    }

    const whereClause = conditions.join(' AND ');

    // Total count
    const countRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as total FROM sos_alerts s WHERE ${whereClause}`,
      ...params
    );
    const totalItems = Number(countRows[0]?.total || 0);

    const offset = (query.page - 1) * query.limit;

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         s.*,
         u.name as user_name,
         u.email as user_email,
         u.phone as user_phone,
         u.photo_url as user_photo_url,
         sh.name as shift_name,
         b.name as branch_name,
         b.address as branch_address,
         b.timezone as branch_timezone
       FROM sos_alerts s
       JOIN users u ON s.user_id = u.id
       JOIN branches b ON s.branch_id = b.id
       LEFT JOIN shifts sh ON s.shift_id = sh.id
       WHERE ${whereClause}
       ORDER BY 
         CASE s.status 
           WHEN 'active' THEN 1 
           WHEN 'acknowledged' THEN 2 
           ELSE 3 
         END ASC,
         s.created_at DESC
       LIMIT ? OFFSET ?`,
      ...params,
      query.limit,
      offset
    );

    const items: SosAlert[] = rows.map((r: any) => ({
      id: r.id,
      user_id: r.user_id,
      shift_id: r.shift_id,
      branch_id: r.branch_id,
      alert_id: r.alert_id,
      device_time: new Date(r.device_time),
      server_time: new Date(r.server_time),
      lat: Number(r.lat),
      lng: Number(r.lng),
      accuracy_m: r.accuracy_m ? Number(r.accuracy_m) : null,
      status: r.status,
      guard_note: r.guard_note,
      guard_status_updated_at: r.guard_status_updated_at ? new Date(r.guard_status_updated_at) : null,
      request_id: r.request_id,
      created_at: new Date(r.created_at),
      updated_at: new Date(r.updated_at),
      user_name: r.user_name,
      user_email: r.user_email,
      user_phone: r.user_phone,
      user_photo_url: r.user_photo_url,
      shift_name: r.shift_name,
      branch_name: r.branch_name,
      branch_address: r.branch_address,
      branchTimeZone: r.branch_timezone ? resolveTimeZone(r.branch_timezone, 'Europe/London') : null,
    }));

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.ceil(totalItems / query.limit) || 1,
      },
    };
  }

  /**
   * Retrieves active SOS count and active alerts for fast polling and dashboard live count.
   */
  async getActiveSummary(branchScope?: string): Promise<SosActiveSummary> {
    await this.ensureDb();

    const conditions: string[] = ["s.status IN ('active', 'acknowledged')"];
    const params: any[] = [];

    if (branchScope) {
      conditions.push('s.branch_id = ?');
      params.push(branchScope);
    }

    const whereClause = conditions.join(' AND ');

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         s.*,
         u.name as user_name,
         u.email as user_email,
         u.phone as user_phone,
         sh.name as shift_name,
         b.name as branch_name,
         b.timezone as branch_timezone
       FROM sos_alerts s
       JOIN users u ON s.user_id = u.id
       JOIN branches b ON s.branch_id = b.id
       LEFT JOIN shifts sh ON s.shift_id = sh.id
       WHERE ${whereClause}
       ORDER BY s.created_at DESC`,
      ...params
    );

    const activeAlerts: SosAlert[] = rows.map((r: any) => ({
      id: r.id,
      user_id: r.user_id,
      shift_id: r.shift_id,
      branch_id: r.branch_id,
      alert_id: r.alert_id,
      device_time: new Date(r.device_time),
      server_time: new Date(r.server_time),
      lat: Number(r.lat),
      lng: Number(r.lng),
      accuracy_m: r.accuracy_m ? Number(r.accuracy_m) : null,
      status: r.status,
      guard_note: r.guard_note,
      guard_status_updated_at: r.guard_status_updated_at ? new Date(r.guard_status_updated_at) : null,
      request_id: r.request_id,
      created_at: new Date(r.created_at),
      updated_at: new Date(r.updated_at),
      user_name: r.user_name,
      user_email: r.user_email,
      user_phone: r.user_phone,
      shift_name: r.shift_name,
      branch_name: r.branch_name,
      branchTimeZone: r.branch_timezone ? resolveTimeZone(r.branch_timezone, 'Europe/London') : null,
    }));

    const unacknowledgedCount = activeAlerts.filter((a) => a.status === 'active').length;

    return {
      activeCount: activeAlerts.length,
      unacknowledgedCount,
      activeAlerts,
    };
  }

  /**
   * Manager acknowledges an active SOS alert.
   * Updates status to acknowledged and logs history step.
   * Updates linked core Alert.
   */
  async acknowledgeSos(
    id: string,
    input: AcknowledgeSosInput,
    managerId: string,
    req?: Request
  ): Promise<SosAlert> {
    await this.ensureDb();

    const sos = await this.getSosById(id);
    if (!sos) {
      throw new AppError('SOS_NOT_FOUND', `SOS Alert '${id}' was not found`, 404);
    }

    if (sos.status === 'resolved') {
      throw new AppError('SOS_ALREADY_RESOLVED', 'This SOS alert has already been resolved', 400);
    }

    // Update sos_alerts
    await prisma.$executeRawUnsafe(
      `UPDATE sos_alerts SET status = 'acknowledged', updated_at = UTC_TIMESTAMP() WHERE id = ?`,
      id
    );

    // Update linked alert if present
    if (sos.alert_id) {
      await prisma.alert.update({
        where: { id: sos.alert_id },
        data: { status: 'acknowledged' },
      });
    }

    // Insert history step
    const historyId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO sos_history (
        id, sos_id, action, performed_by, role, note, details, created_at
      ) VALUES (?, ?, 'ACKNOWLEDGED', ?, 'manager', ?, NULL, UTC_TIMESTAMP())`,
      historyId,
      id,
      managerId,
      input.note || 'SOS alert acknowledged by Operations Manager'
    );

    // Audit log
    await recordAuditLog({
      userId: managerId,
      action: 'SOS_ACKNOWLEDGED',
      entity: 'sos_alerts',
      entityId: id,
      details: {
        note: input.note || null,
        previous_status: sos.status,
      },
      req,
    });

    const updated = await this.getSosById(id);
    return updated!;
  }

  /**
   * Manager resolves an SOS alert.
   * Mandatory note explaining what action was taken (requirement 2: "Resolve it with a note").
   * Updates status to resolved, updates linked Alert, and logs resolution step.
   */
  async resolveSos(
    id: string,
    input: ResolveSosInput,
    managerId: string,
    req?: Request
  ): Promise<SosAlert> {
    await this.ensureDb();

    const sos = await this.getSosById(id);
    if (!sos) {
      throw new AppError('SOS_NOT_FOUND', `SOS Alert '${id}' was not found`, 404);
    }

    if (sos.status === 'resolved') {
      throw new AppError('SOS_ALREADY_RESOLVED', 'This SOS alert is already resolved', 400);
    }

    // Update sos_alerts
    await prisma.$executeRawUnsafe(
      `UPDATE sos_alerts SET status = 'resolved', updated_at = UTC_TIMESTAMP() WHERE id = ?`,
      id
    );

    // Update linked alert
    if (sos.alert_id) {
      const alert = await prisma.alert.findUnique({ where: { id: sos.alert_id } });
      if (alert) {
        const resolutionAppend = `\n\n[Resolved by Manager - Action Taken: "${input.note}"]`;
        await prisma.alert.update({
          where: { id: sos.alert_id },
          data: {
            status: 'resolved',
            message: alert.message.includes('[Resolved')
              ? alert.message
              : `${alert.message}${resolutionAppend}`,
          },
        });
      }
    }

    // Insert history step
    const historyId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO sos_history (
        id, sos_id, action, performed_by, role, note, details, created_at
      ) VALUES (?, ?, 'RESOLVED', ?, 'manager', ?, NULL, UTC_TIMESTAMP())`,
      historyId,
      id,
      managerId,
      input.note
    );

    // Audit log
    await recordAuditLog({
      userId: managerId,
      action: 'SOS_RESOLVED',
      entity: 'sos_alerts',
      entityId: id,
      details: {
        action_taken_note: input.note,
        resolved_by: managerId,
      },
      req,
    });

    const updated = await this.getSosById(id);
    return updated!;
  }

  /**
   * Guard safety update: Guard adds "I'm safe now / False alarm".
   * Requirement 4: "A guard can add 'I'm safe now / False alarm', but a manager must still close it."
   * Saves guard note, timestamp, logs history step, appends to linked Alert.
   * Does NOT resolve the alert.
   */
  async guardUpdate(
    id: string,
    input: GuardUpdateInput,
    userId: string,
    req?: Request
  ): Promise<SosAlert> {
    await this.ensureDb();

    const sos = await this.getSosById(id);
    if (!sos) {
      throw new AppError('SOS_NOT_FOUND', `SOS Alert '${id}' was not found`, 404);
    }

    if (sos.status === 'resolved') {
      throw new AppError('SOS_ALREADY_RESOLVED', 'Cannot update safety status on an already resolved alert', 400);
    }

    const actionText =
      input.status_type === 'safe' ? "Guard: I'm safe now" : 'Guard: False alarm';
    const noteContent = input.note ? `${actionText} - ${input.note}` : actionText;

    // Update sos_alerts guard_note (does NOT change status to resolved)
    await prisma.$executeRawUnsafe(
      `UPDATE sos_alerts 
       SET guard_note = ?, guard_status_updated_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP() 
       WHERE id = ?`,
      noteContent,
      id
    );

    // Append update to linked Alert message so managers see it in real-time
    if (sos.alert_id) {
      const alert = await prisma.alert.findUnique({ where: { id: sos.alert_id } });
      if (alert) {
        const updateText = `\n\n[Guard Safety Update (${new Date().toUTCString()}): ${noteContent}] (Manager resolution still required)`;
        await prisma.alert.update({
          where: { id: sos.alert_id },
          data: {
            message: `${alert.message}${updateText}`,
          },
        });
      }
    }

    // Insert history step
    const historyAction =
      input.status_type === 'safe' ? 'GUARD_MARKED_SAFE' : 'GUARD_MARKED_FALSE_ALARM';
    const historyId = crypto.randomUUID();

    await prisma.$executeRawUnsafe(
      `INSERT INTO sos_history (
        id, sos_id, action, performed_by, role, note, details, created_at
      ) VALUES (?, ?, ?, ?, 'guard', ?, NULL, UTC_TIMESTAMP())`,
      historyId,
      id,
      historyAction,
      userId,
      input.note || actionText
    );

    // Audit log
    await recordAuditLog({
      userId,
      action: `SOS_${historyAction}`,
      entity: 'sos_alerts',
      entityId: id,
      details: {
        safety_status: input.status_type,
        guard_note: input.note || null,
      },
      req,
    });

    const updated = await this.getSosById(id);
    return updated!;
  }

  /**
   * Adds an operational note / update to the SOS timeline without changing status.
   */
  async addNote(
    id: string,
    input: AddNoteInput,
    userId: string,
    userRole: string,
    req?: Request
  ): Promise<SosAlert> {
    await this.ensureDb();

    const sos = await this.getSosById(id);
    if (!sos) {
      throw new AppError('SOS_NOT_FOUND', `SOS Alert '${id}' was not found`, 404);
    }

    const historyId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO sos_history (
        id, sos_id, action, performed_by, role, note, details, created_at
      ) VALUES (?, ?, 'NOTE_ADDED', ?, ?, ?, NULL, UTC_TIMESTAMP())`,
      historyId,
      id,
      userId,
      userRole,
      input.note
    );

    await recordAuditLog({
      userId,
      action: 'SOS_NOTE_ADDED',
      entity: 'sos_alerts',
      entityId: id,
      details: { note: input.note },
      req,
    });

    const updated = await this.getSosById(id);
    return updated!;
  }
}

export const sosService = new SosService();
