import crypto from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { notifyPushEvent } from '../index';
import { initWelfareCheckDb } from './welfare-check.db';
import { getDayBoundsUtc, resolveTimeZone } from '../../utils/timezone';
import {
  ListChecksQuery,
  RespondCheckInput,
  UpdateShiftSettingsInput,
} from './welfare-check.validation';
import { ShiftWelfareSettings, WelfareCheck } from './types';

export class WelfareCheckService {
  /**
   * Retrieves welfare check settings for a specific shift.
   */
  async getShiftSettings(shiftId: string): Promise<ShiftWelfareSettings> {
    await initWelfareCheckDb();

    // Verify shift exists
    const shift = await prisma.shift.findUnique({
      where: { id: shiftId },
      select: { id: true, branch_id: true, name: true },
    });
    if (!shift) {
      throw new AppError('SHIFT_NOT_FOUND', `Shift '${shiftId}' was not found`, 404);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT shift_id, enabled, interval_minutes, created_at, updated_at
       FROM shift_welfare_settings
       WHERE shift_id = ?
       LIMIT 1`,
      shiftId
    );

    if (rows && rows.length > 0) {
      const row = rows[0];
      return {
        shift_id: row.shift_id,
        enabled: Boolean(row.enabled),
        interval_minutes: Number(row.interval_minutes),
        created_at: new Date(row.created_at),
        updated_at: new Date(row.updated_at),
      };
    }

    // Default settings if none configured yet
    return {
      shift_id: shiftId,
      enabled: false,
      interval_minutes: 60,
      created_at: new Date(),
      updated_at: new Date(),
    };
  }

  /**
   * Updates or creates welfare check settings for a specific shift.
   */
  async updateShiftSettings(
    shiftId: string,
    input: UpdateShiftSettingsInput,
    managerId: string,
    req?: Request
  ): Promise<ShiftWelfareSettings> {
    await initWelfareCheckDb();

    const shift = await prisma.shift.findUnique({
      where: { id: shiftId },
      select: { id: true, branch_id: true, name: true },
    });
    if (!shift) {
      throw new AppError('SHIFT_NOT_FOUND', `Shift '${shiftId}' was not found`, 404);
    }

    await prisma.$executeRawUnsafe(
      `INSERT INTO shift_welfare_settings (shift_id, enabled, interval_minutes, created_at, updated_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE
         enabled = VALUES(enabled),
         interval_minutes = VALUES(interval_minutes),
         updated_at = UTC_TIMESTAMP()`,
      shiftId,
      input.enabled ? 1 : 0,
      input.interval_minutes
    );

    await recordAuditLog({
      userId: managerId,
      action: 'WELFARE_SETTINGS_UPDATED',
      entity: 'shifts',
      entityId: shiftId,
      details: {
        shift_name: shift.name,
        enabled: input.enabled,
        interval_minutes: input.interval_minutes,
      },
      req,
    });

    return this.getShiftSettings(shiftId);
  }

  /**
   * Retrieves the currently active pending welfare check for the given guard.
   */
  async getActiveCheckForUser(userId: string): Promise<any | null> {
    await initWelfareCheckDb();

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT wc.*, s.name as shift_name, b.name as branch_name, b.timezone as branch_timezone
       FROM welfare_checks wc
       JOIN shifts s ON wc.shift_id = s.id
       JOIN branches b ON wc.branch_id = b.id
       WHERE wc.user_id = ? AND wc.status = 'pending'
       ORDER BY wc.scheduled_time DESC
       LIMIT 1`,
      userId
    );

    if (!rows || rows.length === 0) {
      return null;
    }

    const check = rows[0];
    const scheduledTime = new Date(check.scheduled_time).getTime();
    const elapsedSeconds = Math.floor((Date.now() - scheduledTime) / 1000);
    const remainingSeconds = Math.max(0, 600 - elapsedSeconds); // 10 minutes window

    // If past 10 minutes, mark as missed immediately
    if (elapsedSeconds >= 600) {
      await this.markCheckMissed(check);
      return null;
    }

    return {
      id: check.id,
      attendance_id: check.attendance_id,
      shift_id: check.shift_id,
      shift_name: check.shift_name,
      branch_id: check.branch_id,
      branch_name: check.branch_name,
      branchTimeZone: check.branch_timezone ? resolveTimeZone(check.branch_timezone, 'Europe/London') : null,
      scheduled_time: check.scheduled_time,
      remaining_seconds: remainingSeconds,
      status: check.status,
    };
  }

  /**
   * Internal helper to mark a check as missed and raise a high-priority alert.
   */
  private async markCheckMissed(check: any): Promise<void> {
    const alertId = crypto.randomUUID();

    // Fetch user and shift info for the alert message
    const [user, shift, branch] = await Promise.all([
      prisma.user.findUnique({ where: { id: check.user_id }, select: { name: true } }),
      prisma.shift.findUnique({ where: { id: check.shift_id }, select: { name: true } }),
      prisma.branch.findUnique({ where: { id: check.branch_id }, select: { name: true } }),
    ]);

    const userName = user?.name || 'Security Officer';
    const shiftName = shift?.name || 'Shift';
    const branchName = branch?.name || 'Branch';

    // 1. Create alert in core alerts table
    await prisma.alert.create({
      data: {
        id: alertId,
        branch_id: check.branch_id,
        owner_id: check.user_id,
        type: 'welfare_check',
        severity: 'high',
        status: 'open',
        message: `Missed welfare check: ${userName} on '${shiftName}' (${branchName}). Requires follow-up.`,
      },
    });

    // 2. Mark check missed in welfare_checks
    await prisma.$executeRawUnsafe(
      `UPDATE welfare_checks
       SET status = 'missed',
           alert_id = ?,
           updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      alertId,
      check.id
    );

    // 3. Notify manager/guard
    await prisma.notification.create({
      data: {
        user_id: check.user_id,
        title: 'Welfare Check Missed',
        message: `Welfare check response window expired. Operational alert raised for manager verification.`,
        type: 'welfare_check_missed',
      },
    });
  }

  /**
   * Guard answers "I AM SAFE" for an active welfare check.
   */
  async respondToCheck(
    checkId: string | undefined,
    input: RespondCheckInput,
    userId: string,
    req?: Request
  ): Promise<any> {
    await initWelfareCheckDb();

    // Idempotency check: if request_id already processed, return existing
    const existingRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM welfare_checks WHERE request_id = ? LIMIT 1`,
      input.request_id
    );
    if (existingRows && existingRows.length > 0) {
      return {
        success: true,
        message: 'Welfare check response recorded (idempotent)',
        check: existingRows[0],
      };
    }

    // Resolve check: use check_id or find latest pending for this user
    let targetId = checkId || input.check_id;
    if (!targetId) {
      const active = await this.getActiveCheckForUser(userId);
      if (!active) {
        throw new AppError('NO_ACTIVE_CHECK', 'No active welfare check found to respond to', 404);
      }
      targetId = active.id;
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM welfare_checks WHERE id = ? LIMIT 1`,
      targetId
    );

    if (!rows || rows.length === 0) {
      throw new AppError('CHECK_NOT_FOUND', `Welfare check '${targetId}' was not found`, 404);
    }

    const check = rows[0];

    // Security check: verify this check belongs to the requesting user
    if (check.user_id !== userId) {
      throw new AppError('FORBIDDEN', 'This welfare check does not belong to you', 403);
    }

    if (check.status === 'answered') {
      return {
        success: true,
        message: 'Welfare check already confirmed safe',
        check,
      };
    }

    // Verify 10-minute window
    const scheduledTime = new Date(check.scheduled_time).getTime();
    const elapsedSeconds = Math.floor((Date.now() - scheduledTime) / 1000);
    if (elapsedSeconds >= 600 || check.status === 'missed') {
      if (check.status !== 'missed') {
        await this.markCheckMissed(check);
      }
      throw new AppError(
        'CHECK_EXPIRED',
        'Response window (10 minutes) for this welfare check has expired',
        400
      );
    }

    // Save response details with device and server time
    const deviceTime = input.device_time ? new Date(input.device_time) : new Date();

    await prisma.$executeRawUnsafe(
      `UPDATE welfare_checks
       SET status = 'answered',
           answered_at = UTC_TIMESTAMP(),
           lat = ?,
           lng = ?,
           accuracy_m = ?,
           device_time = ?,
           request_id = ?,
           updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      input.lat ?? null,
      input.lng ?? null,
      input.accuracy_m ?? null,
      deviceTime,
      input.request_id,
      targetId
    );

    await recordAuditLog({
      userId,
      action: 'WELFARE_CHECK_ANSWERED',
      entity: 'welfare_checks',
      entityId: targetId,
      details: {
        status: 'I AM SAFE',
        lat: input.lat,
        lng: input.lng,
        accuracy_m: input.accuracy_m,
        device_time: deviceTime.toISOString(),
      },
      req,
    });

    const updatedRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM welfare_checks WHERE id = ? LIMIT 1`,
      targetId
    );

    return {
      success: true,
      message: 'Safety confirmed successfully. Thank you!',
      check: updatedRows[0],
    };
  }

  /**
   * Lists welfare checks with filtering, search, and pagination.
   */
  async listChecks(query: ListChecksQuery): Promise<{
    items: WelfareCheck[];
    pagination: { page: number; limit: number; totalItems: number; totalPages: number };
  }> {
    await initWelfareCheckDb();

    const conditions: string[] = ['1=1'];
    const params: any[] = [];

    if (query.branch_id) {
      conditions.push('wc.branch_id = ?');
      params.push(query.branch_id);
    }
    if (query.shift_id) {
      conditions.push('wc.shift_id = ?');
      params.push(query.shift_id);
    }
    if (query.user_id) {
      conditions.push('wc.user_id = ?');
      params.push(query.user_id);
    }
    if (query.attendance_id) {
      conditions.push('wc.attendance_id = ?');
      params.push(query.attendance_id);
    }
    if (query.status) {
      conditions.push('wc.status = ?');
      params.push(query.status);
    }
    let filterBranchTz: string | null = null;
    if (query.branch_id && (query.start_date || query.end_date)) {
      const bRow = await prisma.branch.findUnique({
        where: { id: query.branch_id },
        select: { timezone: true },
      });
      if (bRow?.timezone) {
        filterBranchTz = resolveTimeZone(bRow.timezone, 'Europe/London');
      }
    }
    if (query.start_date) {
      const start = /^\d{4}-\d{2}-\d{2}$/.test(query.start_date)
        ? filterBranchTz
          ? getDayBoundsUtc(query.start_date, filterBranchTz).startUtc
          : new Date(`${query.start_date}T00:00:00.000Z`)
        : new Date(query.start_date);
      conditions.push('wc.scheduled_time >= ?');
      params.push(start);
    }
    if (query.end_date) {
      const end = /^\d{4}-\d{2}-\d{2}$/.test(query.end_date)
        ? filterBranchTz
          ? getDayBoundsUtc(query.end_date, filterBranchTz).endUtc
          : new Date(`${query.end_date}T23:59:59.999Z`)
        : new Date(query.end_date);
      conditions.push('wc.scheduled_time <= ?');
      params.push(end);
    }

    const whereClause = conditions.join(' AND ');

    // Count total matching
    const countRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as total FROM welfare_checks wc WHERE ${whereClause}`,
      ...params
    );
    const totalItems = Number(countRows[0]?.total || 0);

    const offset = (query.page - 1) * query.limit;

    // Fetch items with joined user, shift, branch, and alert resolution details
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         wc.*,
         u.name as user_name,
         u.email as user_email,
         s.name as shift_name,
         b.name as branch_name,
         b.timezone as branch_timezone,
         a.status as alert_status,
         war.resolution_note,
         war.resolved_at,
         resolver.name as resolved_by_name
       FROM welfare_checks wc
       JOIN users u ON wc.user_id = u.id
       JOIN shifts s ON wc.shift_id = s.id
       JOIN branches b ON wc.branch_id = b.id
       LEFT JOIN alerts a ON wc.alert_id = a.id
       LEFT JOIN welfare_alert_resolutions war ON wc.alert_id = war.alert_id
       LEFT JOIN users resolver ON war.resolved_by = resolver.id
       WHERE ${whereClause}
       ORDER BY wc.scheduled_time DESC
       LIMIT ? OFFSET ?`,
      ...params,
      query.limit,
      offset
    );

    const items: WelfareCheck[] = rows.map((r: any) => ({
      id: r.id,
      attendance_id: r.attendance_id,
      user_id: r.user_id,
      shift_id: r.shift_id,
      branch_id: r.branch_id,
      scheduled_time: new Date(r.scheduled_time),
      status: r.status,
      answered_at: r.answered_at ? new Date(r.answered_at) : null,
      lat: r.lat != null ? Number(r.lat) : null,
      lng: r.lng != null ? Number(r.lng) : null,
      accuracy_m: r.accuracy_m != null ? Number(r.accuracy_m) : null,
      device_time: r.device_time ? new Date(r.device_time) : null,
      server_time: new Date(r.server_time),
      reminder_sent: Boolean(r.reminder_sent),
      alert_id: r.alert_id,
      request_id: r.request_id,
      created_at: new Date(r.created_at),
      updated_at: new Date(r.updated_at),
      user_name: r.user_name,
      user_email: r.user_email,
      shift_name: r.shift_name,
      branch_name: r.branch_name,
      branchTimeZone: r.branch_timezone ? resolveTimeZone(r.branch_timezone, 'Europe/London') : null,
      alert_status: r.alert_status,
      resolution_note: r.resolution_note,
      resolved_at: r.resolved_at ? new Date(r.resolved_at) : undefined,
      resolved_by_name: r.resolved_by_name,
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
   * Retrieves welfare checks for a specific attendance session.
   */
  async getChecksForAttendance(attendanceId: string): Promise<WelfareCheck[]> {
    await initWelfareCheckDb();

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         wc.*,
         u.name as user_name,
         s.name as shift_name,
         b.name as branch_name,
         b.timezone as branch_timezone,
         a.status as alert_status,
         war.resolution_note,
         resolver.name as resolved_by_name
       FROM welfare_checks wc
       JOIN users u ON wc.user_id = u.id
       JOIN shifts s ON wc.shift_id = s.id
       JOIN branches b ON wc.branch_id = b.id
       LEFT JOIN alerts a ON wc.alert_id = a.id
       LEFT JOIN welfare_alert_resolutions war ON wc.alert_id = war.alert_id
       LEFT JOIN users resolver ON war.resolved_by = resolver.id
       WHERE wc.attendance_id = ?
       ORDER BY wc.scheduled_time ASC`,
      attendanceId
    );

    return rows.map((r: any) => ({
      id: r.id,
      attendance_id: r.attendance_id,
      user_id: r.user_id,
      shift_id: r.shift_id,
      branch_id: r.branch_id,
      scheduled_time: new Date(r.scheduled_time),
      status: r.status,
      answered_at: r.answered_at ? new Date(r.answered_at) : null,
      lat: r.lat != null ? Number(r.lat) : null,
      lng: r.lng != null ? Number(r.lng) : null,
      accuracy_m: r.accuracy_m != null ? Number(r.accuracy_m) : null,
      device_time: r.device_time ? new Date(r.device_time) : null,
      server_time: new Date(r.server_time),
      reminder_sent: Boolean(r.reminder_sent),
      alert_id: r.alert_id,
      request_id: r.request_id,
      created_at: new Date(r.created_at),
      updated_at: new Date(r.updated_at),
      user_name: r.user_name,
      shift_name: r.shift_name,
      branch_name: r.branch_name,
      branchTimeZone: r.branch_timezone ? resolveTimeZone(r.branch_timezone, 'Europe/London') : null,
      alert_status: r.alert_status,
      resolution_note: r.resolution_note,
      resolved_by_name: r.resolved_by_name,
    }));
  }

  /**
   * Resolves a welfare check alert with an audited manager note.
   */
  async resolveWelfareAlert(
    alertId: string,
    resolutionNote: string,
    managerId: string,
    req?: Request
  ): Promise<any> {
    await initWelfareCheckDb();

    const alert = await prisma.alert.findUnique({
      where: { id: alertId },
      include: { branch: true },
    });

    if (!alert) {
      throw new AppError('ALERT_NOT_FOUND', `Alert '${alertId}' was not found`, 404);
    }

    if (alert.status === 'resolved') {
      throw new AppError('ALERT_ALREADY_RESOLVED', 'This alert is already marked as resolved', 400);
    }

    const resolutionId = crypto.randomUUID();

    // Insert into welfare_alert_resolutions
    await prisma.$executeRawUnsafe(
      `INSERT INTO welfare_alert_resolutions (id, alert_id, resolved_by, resolution_note, resolved_at)
       VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE
         resolution_note = VALUES(resolution_note),
         resolved_by = VALUES(resolved_by),
         resolved_at = UTC_TIMESTAMP()`,
      resolutionId,
      alertId,
      managerId,
      resolutionNote
    );

    // Update alert status and append resolution note to message
    const updatedMessage = alert.message.includes('[Resolved:')
      ? alert.message
      : `${alert.message}\n\n[Resolved: "${resolutionNote}"]`;

    const updatedAlert = await prisma.alert.update({
      where: { id: alertId },
      data: {
        status: 'resolved',
        owner_id: managerId,
        message: updatedMessage,
      },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'WELFARE_ALERT_RESOLVED',
      entity: 'alerts',
      entityId: alertId,
      details: {
        resolution_note: resolutionNote,
        previous_status: alert.status,
        new_status: 'resolved',
      },
      req,
    });

    return {
      success: true,
      alert: updatedAlert,
      resolution_note: resolutionNote,
    };
  }

  /**
   * Summary metrics for dashboard and monitoring.
   */
  async getStats(branchId?: string): Promise<{
    total: number;
    answered: number;
    missed: number;
    pending: number;
    complianceRate: number;
  }> {
    await initWelfareCheckDb();

    const conditions: string[] = ['1=1'];
    const params: any[] = [];
    if (branchId) {
      conditions.push('branch_id = ?');
      params.push(branchId);
    }
    const where = conditions.join(' AND ');

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         COUNT(*) as total,
         SUM(CASE WHEN status = 'answered' THEN 1 ELSE 0 END) as answered,
         SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) as missed,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending
       FROM welfare_checks
       WHERE ${where}`,
      ...params
    );

    const r = rows[0] || {};
    const total = Number(r.total || 0);
    const answered = Number(r.answered || 0);
    const missed = Number(r.missed || 0);
    const pending = Number(r.pending || 0);

    const completed = answered + missed;
    const complianceRate = completed > 0 ? Math.round((answered / completed) * 100) : 100;

    return {
      total,
      answered,
      missed,
      pending,
      complianceRate,
    };
  }

  /**
   * Background cycle:
   * 1. Generates checks at defined intervals for currently checked-in guards.
   * 2. Checks pending checks: sends 5-min reminder and raises 10-min missed alerts.
   * 3. Stops when the guard checks out (only checked-in guards are processed).
   */
  async runWelfareCheckCycle(): Promise<{
    checksCreated: number;
    remindersSent: number;
    missedAlertsCreated: number;
  }> {
    await initWelfareCheckDb();

    let checksCreated = 0;
    let remindersSent = 0;
    let missedAlertsCreated = 0;
    const now = new Date();

    // ── STEP 1: Generate checks for active check-ins ──────────────────────────
    // Only guards who are currently checked in (check_out_at IS NULL) on shifts with welfare checks enabled
    const activeSessions: any[] = await prisma.$queryRawUnsafe(`
      SELECT 
        a.id as attendance_id,
        a.user_id,
        a.shift_id,
        a.check_in_at,
        s.branch_id,
        s.name as shift_name,
        b.name as branch_name,
        u.name as user_name,
        sws.interval_minutes
      FROM attendance a
      JOIN shifts s ON a.shift_id = s.id
      JOIN branches b ON s.branch_id = b.id
      JOIN users u ON a.user_id = u.id
      JOIN shift_welfare_settings sws ON s.id = sws.shift_id
      WHERE a.check_out_at IS NULL
        AND a.status = 'checked_in'
        AND sws.enabled = 1
    `);

    for (const session of activeSessions) {
      const intervalMinutes = session.interval_minutes || 60;
      const checkInTime = new Date(session.check_in_at).getTime();

      // Find the latest check for this attendance session
      const latestChecks: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM welfare_checks 
         WHERE attendance_id = ? 
         ORDER BY scheduled_time DESC 
         LIMIT 1`,
        session.attendance_id
      );

      let targetScheduledTime: Date;

      if (!latestChecks || latestChecks.length === 0) {
        // First check is due at: check_in_at + intervalMinutes
        targetScheduledTime = new Date(checkInTime + intervalMinutes * 60 * 1000);
      } else {
        // Next check is due at: previous scheduled_time + intervalMinutes
        const prevScheduledTime = new Date(latestChecks[0].scheduled_time).getTime();
        targetScheduledTime = new Date(prevScheduledTime + intervalMinutes * 60 * 1000);
      }

      // If scheduled time has arrived and no pending check exists
      if (now.getTime() >= targetScheduledTime.getTime()) {
        const hasPending: any[] = await prisma.$queryRawUnsafe(
          `SELECT id FROM welfare_checks WHERE attendance_id = ? AND status = 'pending' LIMIT 1`,
          session.attendance_id
        );

        if (!hasPending || hasPending.length === 0) {
          // If the target time is already >= 60s in the past (e.g. enabled mid-shift,
          // server downtime, or <10m interval after a late response), anchor to `now`
          // so the guard gets the full 10-minute response window instead of an
          // immediate missed-check escalation.
          const effectiveScheduledTime =
            now.getTime() - targetScheduledTime.getTime() >= 60_000 ? now : targetScheduledTime;

          const newCheckId = crypto.randomUUID();

          await prisma.$executeRawUnsafe(
            `INSERT INTO welfare_checks 
               (id, attendance_id, user_id, shift_id, branch_id, scheduled_time, status, server_time, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 'pending', UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
            newCheckId,
            session.attendance_id,
            session.user_id,
            session.shift_id,
            session.branch_id,
            effectiveScheduledTime
          );

          // Push in-app notification to the guard
          await prisma.notification.create({
            data: {
              user_id: session.user_id,
              title: 'Welfare Safety Check',
              message: `Welfare check for '${session.shift_name}'. Confirm 'I AM SAFE' within 10 mins.`,
              type: 'welfare_check_due',
            },
          });

          await notifyPushEvent({
            userIds: [session.user_id],
            category: 'welfare',
            title: 'Welfare Safety Check Alert',
            body: `Please confirm your safety for ${session.shift_name || 'your active shift'}${session.branch_name ? ` at ${session.branch_name}` : ''}.`,
            channelId: 'rsg-welfare-urgent',
            priority: 'high',
            data: {
              notificationId: `welfare_${newCheckId}`,
              category: 'welfare',
              targetScreen: 'Home',
              entityId: newCheckId,
            },
          });

          checksCreated++;
        }
      }
    }

    // ── STEP 2: Process pending checks (5-min reminder, 10-min missed alert) ──
    const pendingChecks: any[] = await prisma.$queryRawUnsafe(`
      SELECT 
        wc.*,
        u.name as user_name,
        s.name as shift_name,
        b.name as branch_name
      FROM welfare_checks wc
      JOIN users u ON wc.user_id = u.id
      JOIN shifts s ON wc.shift_id = s.id
      JOIN branches b ON wc.branch_id = b.id
      WHERE wc.status = 'pending'
    `);

    for (const check of pendingChecks) {
      const scheduledTime = new Date(check.scheduled_time).getTime();
      const elapsedMinutes = (now.getTime() - scheduledTime) / (60 * 1000);

      // 1. Send reminder after 5 minutes
      if (elapsedMinutes >= 5 && !check.reminder_sent) {
        await prisma.$executeRawUnsafe(
          `UPDATE welfare_checks SET reminder_sent = 1, updated_at = UTC_TIMESTAMP() WHERE id = ?`,
          check.id
        );

        await prisma.notification.create({
          data: {
            user_id: check.user_id,
            title: 'Welfare Check Reminder (5 Minutes Left)',
            message: `URGENT: Confirm 'I AM SAFE' now. Alert escalates in 5 mins.`,
            type: 'welfare_check_reminder',
          },
        });

        remindersSent++;
      }

      // 2. No answer after 10 minutes: create high priority alert
      if (elapsedMinutes >= 10) {
        await this.markCheckMissed(check);
        missedAlertsCreated++;
      }
    }

    return {
      checksCreated,
      remindersSent,
      missedAlertsCreated,
    };
  }
}

export const welfareCheckService = new WelfareCheckService();
