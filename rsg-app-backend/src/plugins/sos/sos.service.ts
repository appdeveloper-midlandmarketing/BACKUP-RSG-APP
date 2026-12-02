import crypto from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { initSosDb } from './sos.db';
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

    // Determine branch_id
    let branchId = input.branch_id;
    let shiftId = input.shift_id;

    // Check active attendance to auto-detect shift & branch if not provided
    const activeAttendance = await prisma.attendance.findFirst({
      where: {
        user_id: user.id,
        status: 'checked_in',
        check_out_at: null,
      },
      include: {
        shift: { select: { id: true, branch_id: true, name: true } },
      },
      orderBy: { check_in_at: 'desc' },
    });

    if (activeAttendance) {
      if (!shiftId && activeAttendance.shift_id) {
        shiftId = activeAttendance.shift_id;
      }
      if (!branchId && activeAttendance.shift?.branch_id) {
        branchId = activeAttendance.shift.branch_id;
      }
    }

    if (!branchId) {
      branchId = guardUser.branch_id || undefined;
    }

    if (!branchId) {
      // Fallback to first available active branch
      const firstBranch = await prisma.branch.findFirst({
        where: { is_active: true },
        select: { id: true },
      });
      if (!firstBranch) {
        throw new AppError('BRANCH_NOT_FOUND', 'No valid branch found to register SOS alert', 400);
      }
      branchId = firstBranch.id;
    }

    // Verify branch exists
    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
      select: { id: true, name: true },
    });
    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', `Branch '${branchId}' does not exist`, 404);
    }

    // Parse device time or fallback to now
    let deviceTime = new Date();
    if (input.device_time) {
      const parsed = new Date(input.device_time);
      if (!isNaN(parsed.getTime())) {
        deviceTime = parsed;
      }
    }

    const sosId = crypto.randomUUID();
    const alertId = crypto.randomUUID();
    const historyId = crypto.randomUUID();

    // Map location link for response teams
    const mapUrl = `https://maps.google.com/?q=${input.lat},${input.lng}`;
    const alertMessage = `🚨 CRITICAL SOS ALERT: Security Guard ${guardUser.name} triggered panic alert at ${branch.name}. Map Location: ${mapUrl} (Lat: ${Number(input.lat).toFixed(6)}, Lng: ${Number(input.lng).toFixed(6)})${input.note ? ` - Note: "${input.note}"` : ''}`;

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
         b.address as branch_address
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
         b.name as branch_name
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
