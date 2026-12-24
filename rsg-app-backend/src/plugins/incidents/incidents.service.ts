import crypto from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { initIncidentsDb } from './incidents.db';
import { getDayBoundsUtc, resolveTimeZone } from '../../utils/timezone';
import { generateIncidentPdf } from './incidents.pdf';
import {
  CreateCategoryInput,
  UpdateCategoryInput,
  CreateIncidentInput,
  UpdateIncidentInput,
  ReviewIncidentInput,
  ApproveIncidentInput,
  CloseIncidentInput,
  ListIncidentsQuery,
} from './incidents.validation';
import { Incident, IncidentCategory, IncidentStats, IncidentAttachment, IncidentHistoryItem } from './types';

export class IncidentsService {
  private async ensureDb(): Promise<void> {
    await initIncidentsDb();
  }

  // ─── INCIDENT CATEGORIES ───────────────────────────────────────────────────

  async listCategories(): Promise<IncidentCategory[]> {
    await this.ensureDb();
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM incident_categories ORDER BY is_active DESC, name ASC`
    );
    return rows.map((r: any) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      default_severity: r.default_severity,
      is_active: Boolean(r.is_active),
      created_at: new Date(r.created_at),
      updated_at: new Date(r.updated_at),
    }));
  }

  async createCategory(
    input: CreateCategoryInput,
    userId: string,
    req?: Request
  ): Promise<IncidentCategory> {
    await this.ensureDb();

    // Check duplicate name
    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM incident_categories WHERE LOWER(name) = LOWER(?) LIMIT 1`,
      input.name.trim()
    );
    if (existing && existing.length > 0) {
      throw new AppError('DUPLICATE_CATEGORY', `Category '${input.name}' already exists`, 400);
    }

    const id = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO incident_categories (id, name, description, default_severity, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      id,
      input.name.trim(),
      input.description?.trim() || null,
      input.default_severity,
      input.is_active ? 1 : 0
    );

    await recordAuditLog({
      userId,
      action: 'INCIDENT_CATEGORY_CREATED',
      entity: 'incident_categories',
      entityId: id,
      details: { name: input.name, default_severity: input.default_severity },
      req,
    });

    const categories = await this.listCategories();
    return categories.find((c) => c.id === id)!;
  }

  async updateCategory(
    id: string,
    input: UpdateCategoryInput,
    userId: string,
    req?: Request
  ): Promise<IncidentCategory> {
    await this.ensureDb();

    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM incident_categories WHERE id = ? LIMIT 1`,
      id
    );
    if (!existing || existing.length === 0) {
      throw new AppError('CATEGORY_NOT_FOUND', `Category '${id}' was not found`, 404);
    }

    const current = existing[0];
    const name = input.name !== undefined ? input.name.trim() : current.name;
    const description = input.description !== undefined ? (input.description ? input.description.trim() : null) : current.description;
    const defaultSeverity = input.default_severity !== undefined ? input.default_severity : current.default_severity;
    const isActive = input.is_active !== undefined ? (input.is_active ? 1 : 0) : current.is_active;

    await prisma.$executeRawUnsafe(
      `UPDATE incident_categories 
       SET name = ?, description = ?, default_severity = ?, is_active = ?, updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      name,
      description,
      defaultSeverity,
      isActive,
      id
    );

    await recordAuditLog({
      userId,
      action: 'INCIDENT_CATEGORY_UPDATED',
      entity: 'incident_categories',
      entityId: id,
      details: { name, defaultSeverity, isActive: Boolean(isActive) },
      req,
    });

    const categories = await this.listCategories();
    return categories.find((c) => c.id === id)!;
  }

  // ─── INCIDENT OPERATIONS ───────────────────────────────────────────────────

  /**
   * Creates an incident (Draft or Submitted) with attachments and audit history.
   */
  async createIncident(
    input: CreateIncidentInput,
    files: Express.Multer.File[] = [],
    user: { id: string; role: string; branch_id?: string | null; name?: string },
    req?: Request
  ): Promise<Incident> {
    await this.ensureDb();

    // Idempotency check
    if (input.request_id) {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM incidents WHERE request_id = ? LIMIT 1`,
        input.request_id
      );
      if (existing && existing.length > 0) {
        return (await this.getIncidentById(existing[0].id))!;
      }
    }

    // Verify category exists
    const categoryRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name FROM incident_categories WHERE id = ? LIMIT 1`,
      input.category_id
    );
    if (!categoryRows || categoryRows.length === 0) {
      throw new AppError('CATEGORY_NOT_FOUND', `Category '${input.category_id}' was not found`, 404);
    }

    // Determine branch: prefer explicit branch_id, then shift's branch, then user's branch,
    // then guard's currently active attendance/shift assignment branch, and finally fallback.
    let branchId = input.branch_id || null;
    if (!branchId && input.shift_id) {
      const shiftRow = await prisma.shift.findUnique({
        where: { id: input.shift_id },
        select: { branch_id: true },
      });
      branchId = shiftRow?.branch_id || null;
    }
    if (!branchId && user.branch_id) {
      branchId = user.branch_id;
    }
    if (!branchId) {
      const activeAtt = await prisma.attendance.findFirst({
        where: { user_id: user.id, check_out_at: null, shift_id: { not: null } },
        orderBy: { check_in_at: 'desc' },
        select: { shift: { select: { branch_id: true } } },
      });
      branchId = activeAtt?.shift?.branch_id || null;
    }
    if (!branchId) {
      const latestAssignment = await prisma.shiftAssignment.findFirst({
        where: {
          user_id: user.id,
          shift: { is_active: true, deleted_at: null },
        },
        orderBy: { start_date: 'desc' },
        select: { shift: { select: { branch_id: true } } },
      });
      branchId = latestAssignment?.shift?.branch_id || null;
    }
    if (!branchId) {
      const firstBranch = await prisma.branch.findFirst({
        where: { is_active: true, deleted_at: null },
        select: { id: true },
      });
      branchId = firstBranch?.id || null;
    }
    if (!branchId) {
      throw new AppError('BRANCH_REQUIRED', 'Branch assignment is required to log an incident', 400);
    }

    // Generate readable incident reference (e.g. INC-20261120-XXXX)
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const incidentNumber = `INC-${today}-${randomSuffix}`;

    const incidentId = crypto.randomUUID();
    const eventTime = new Date(input.time_of_event);

    // Insert incident
    await prisma.$executeRawUnsafe(
      `INSERT INTO incidents (
        id, incident_number, category_id, severity, status,
        title, description, location_name, lat, lng,
        time_of_event, actions_taken, witnesses,
        guard_id, shift_id, branch_id, request_id,
        created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        UTC_TIMESTAMP(), UTC_TIMESTAMP()
      )`,
      incidentId,
      incidentNumber,
      input.category_id,
      input.severity,
      input.status || 'submitted',
      input.title.trim(),
      input.description.trim(),
      input.location_name.trim(),
      input.lat ?? null,
      input.lng ?? null,
      eventTime,
      input.actions_taken.trim(),
      input.witnesses?.trim() || null,
      user.id,
      input.shift_id || null,
      branchId,
      input.request_id || null
    );

    // Insert attachments
    for (const file of files) {
      const attId = crypto.randomUUID();
      const fileUrl = `/uploads/incidents/${file.filename}`;
      await prisma.$executeRawUnsafe(
        `INSERT INTO incident_attachments (
          id, incident_id, file_url, file_name, original_name, file_type, file_size, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
        attId,
        incidentId,
        fileUrl,
        file.filename,
        file.originalname,
        file.mimetype,
        file.size
      );
    }

    // Record initial history step
    const initialAction = input.status === 'draft' ? 'CREATED_DRAFT' : 'SUBMITTED';
    const historyId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO incident_history (
        id, incident_id, action, performed_by, role, note, diff, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, UTC_TIMESTAMP())`,
      historyId,
      incidentId,
      initialAction,
      user.id,
      user.role,
      `Incident report ${initialAction.toLowerCase()} by ${user.name || 'user'}`
    );

    // Audit log
    await recordAuditLog({
      userId: user.id,
      action: `INCIDENT_${initialAction}`,
      entity: 'incidents',
      entityId: incidentId,
      details: {
        incident_number: incidentNumber,
        category: categoryRows[0].name,
        severity: input.severity,
        files_count: files.length,
      },
      req,
    });

    return (await this.getIncidentById(incidentId))!;
  }

  /**
   * Retrieves single incident with full relations, attachments, and audit history.
   */
  async getIncidentById(id: string, branchScope?: string): Promise<Incident | null> {
    await this.ensureDb();

    const conditions: string[] = ['i.id = ?'];
    const params: any[] = [id];

    if (branchScope) {
      conditions.push('i.branch_id = ?');
      params.push(branchScope);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         i.*,
         c.name as category_name,
         u.name as guard_name,
         u.email as guard_email,
         u.phone as guard_phone,
         sh.name as shift_name,
         b.name as branch_name,
         b.address as branch_address,
         b.timezone as branch_timezone,
         rev.name as reviewed_by_name,
         app.name as approved_by_name,
         cls.name as closed_by_name
       FROM incidents i
       JOIN incident_categories c ON i.category_id = c.id
       JOIN users u ON i.guard_id = u.id
       JOIN branches b ON i.branch_id = b.id
       LEFT JOIN shifts sh ON i.shift_id = sh.id
       LEFT JOIN users rev ON i.reviewed_by = rev.id
       LEFT JOIN users app ON i.approved_by = app.id
       LEFT JOIN users cls ON i.closed_by = cls.id
       WHERE ${conditions.join(' AND ')}
       LIMIT 1`,
      ...params
    );

    if (!rows || rows.length === 0) {
      return null;
    }

    const r = rows[0];

    // Fetch attachments
    const attRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM incident_attachments WHERE incident_id = ? ORDER BY created_at ASC`,
      id
    );
    const attachments: IncidentAttachment[] = attRows.map((a: any) => ({
      id: a.id,
      incident_id: a.incident_id,
      file_url: a.file_url,
      file_name: a.file_name,
      original_name: a.original_name,
      file_type: a.file_type,
      file_size: Number(a.file_size),
      created_at: new Date(a.created_at),
    }));

    // Fetch history
    const histRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT h.*, u.name as performed_by_name
       FROM incident_history h
       JOIN users u ON h.performed_by = u.id
       WHERE h.incident_id = ?
       ORDER BY h.created_at ASC`,
      id
    );
    const history: IncidentHistoryItem[] = histRows.map((h: any) => ({
      id: h.id,
      incident_id: h.incident_id,
      action: h.action,
      performed_by: h.performed_by,
      performed_by_name: h.performed_by_name,
      role: h.role,
      note: h.note,
      diff: typeof h.diff === 'string' ? JSON.parse(h.diff) : h.diff,
      created_at: new Date(h.created_at),
    }));

    return {
      id: r.id,
      incident_number: r.incident_number,
      category_id: r.category_id,
      severity: r.severity,
      status: r.status,
      title: r.title,
      description: r.description,
      location_name: r.location_name,
      lat: r.lat ? Number(r.lat) : null,
      lng: r.lng ? Number(r.lng) : null,
      time_of_event: new Date(r.time_of_event),
      actions_taken: r.actions_taken,
      witnesses: r.witnesses,
      guard_id: r.guard_id,
      shift_id: r.shift_id,
      branch_id: r.branch_id,
      reviewed_by: r.reviewed_by,
      reviewed_at: r.reviewed_at ? new Date(r.reviewed_at) : null,
      review_notes: r.review_notes,
      approved_by: r.approved_by,
      approved_at: r.approved_at ? new Date(r.approved_at) : null,
      approval_notes: r.approval_notes,
      closed_by: r.closed_by,
      closed_at: r.closed_at ? new Date(r.closed_at) : null,
      closing_notes: r.closing_notes,
      request_id: r.request_id,
      created_at: new Date(r.created_at),
      updated_at: new Date(r.updated_at),
      category_name: r.category_name,
      guard_name: r.guard_name,
      guard_email: r.guard_email,
      guard_phone: r.guard_phone,
      shift_name: r.shift_name,
      branch_name: r.branch_name,
      branch_address: r.branch_address,
      branchTimeZone: r.branch_timezone ? resolveTimeZone(r.branch_timezone, 'Europe/London') : null,
      reviewed_by_name: r.reviewed_by_name,
      approved_by_name: r.approved_by_name,
      closed_by_name: r.closed_by_name,
      attachments,
      history,
    };
  }

  /**
   * Lists incidents with filters and pagination.
   */
  async listIncidents(
    query: ListIncidentsQuery,
    branchScope?: string
  ): Promise<{
    items: Incident[];
    pagination: { page: number; limit: number; totalItems: number; totalPages: number };
  }> {
    await this.ensureDb();

    const conditions: string[] = ['1=1'];
    const params: any[] = [];

    const effectiveBranchId = branchScope || query.branch_id;
    if (effectiveBranchId) {
      conditions.push('i.branch_id = ?');
      params.push(effectiveBranchId);
    }

    if (query.category_id) {
      conditions.push('i.category_id = ?');
      params.push(query.category_id);
    }

    if (query.severity && query.severity !== 'all') {
      conditions.push('i.severity = ?');
      params.push(query.severity);
    }

    if (query.status && query.status !== 'all') {
      conditions.push('i.status = ?');
      params.push(query.status);
    }

    let filterBranchTz: string | null = null;
    if (effectiveBranchId && (query.start_date || query.end_date)) {
      const br = await prisma.branch.findUnique({
        where: { id: effectiveBranchId },
        select: { timezone: true },
      });
      if (br?.timezone) {
        filterBranchTz = resolveTimeZone(br.timezone, 'Europe/London');
      }
    }

    if (query.start_date) {
      const start = /^\d{4}-\d{2}-\d{2}$/.test(query.start_date) && filterBranchTz
        ? getDayBoundsUtc(query.start_date, filterBranchTz).startUtc
        : new Date(query.start_date);
      conditions.push('i.time_of_event >= ?');
      params.push(start);
    }

    if (query.end_date) {
      const end = /^\d{4}-\d{2}-\d{2}$/.test(query.end_date) && filterBranchTz
        ? getDayBoundsUtc(query.end_date, filterBranchTz).endUtc
        : new Date(query.end_date);
      conditions.push('i.time_of_event <= ?');
      params.push(end);
    }

    if (query.search && query.search.trim()) {
      const s = `%${query.search.trim()}%`;
      conditions.push(
        '(i.title LIKE ? OR i.description LIKE ? OR i.incident_number LIKE ? OR i.location_name LIKE ?)'
      );
      params.push(s, s, s, s);
    }

    const whereClause = conditions.join(' AND ');

    // Total count
    const countRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as total FROM incidents i WHERE ${whereClause}`,
      ...params
    );
    const totalItems = Number(countRows[0]?.total || 0);

    const offset = (query.page - 1) * query.limit;

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         i.*,
         c.name as category_name,
         u.name as guard_name,
         b.name as branch_name,
         b.timezone as branch_timezone,
         (SELECT COUNT(*) FROM incident_attachments WHERE incident_id = i.id) as attachments_count
       FROM incidents i
       JOIN incident_categories c ON i.category_id = c.id
       JOIN users u ON i.guard_id = u.id
       JOIN branches b ON i.branch_id = b.id
       WHERE ${whereClause}
       ORDER BY i.time_of_event DESC
       LIMIT ? OFFSET ?`,
      ...params,
      query.limit,
      offset
    );

    const items: Incident[] = rows.map((r: any) => ({
      id: r.id,
      incident_number: r.incident_number,
      category_id: r.category_id,
      severity: r.severity,
      status: r.status,
      title: r.title,
      description: r.description,
      location_name: r.location_name,
      lat: r.lat ? Number(r.lat) : null,
      lng: r.lng ? Number(r.lng) : null,
      time_of_event: new Date(r.time_of_event),
      actions_taken: r.actions_taken,
      witnesses: r.witnesses,
      guard_id: r.guard_id,
      shift_id: r.shift_id,
      branch_id: r.branch_id,
      reviewed_by: r.reviewed_by,
      reviewed_at: r.reviewed_at ? new Date(r.reviewed_at) : null,
      review_notes: r.review_notes,
      approved_by: r.approved_by,
      approved_at: r.approved_at ? new Date(r.approved_at) : null,
      approval_notes: r.approval_notes,
      closed_by: r.closed_by,
      closed_at: r.closed_at ? new Date(r.closed_at) : null,
      closing_notes: r.closing_notes,
      request_id: r.request_id,
      created_at: new Date(r.created_at),
      updated_at: new Date(r.updated_at),
      category_name: r.category_name,
      guard_name: r.guard_name,
      branch_name: r.branch_name,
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
   * Retrieves summary statistics for incidents.
   */
  async getStats(branchScope?: string): Promise<IncidentStats> {
    await this.ensureDb();

    const conditions: string[] = ['1=1'];
    const params: any[] = [];
    if (branchScope) {
      conditions.push('branch_id = ?');
      params.push(branchScope);
    }
    const where = conditions.join(' AND ');

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT 
         COUNT(*) as total,
         SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) as draft,
         SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) as submitted,
         SUM(CASE WHEN status = 'reviewed' THEN 1 ELSE 0 END) as reviewed,
         SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved,
         SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) as closed
       FROM incidents
       WHERE ${where}`,
      ...params
    );

    const r = rows[0] || {};
    return {
      total: Number(r.total || 0),
      draft: Number(r.draft || 0),
      submitted: Number(r.submitted || 0),
      reviewed: Number(r.reviewed || 0),
      approved: Number(r.approved || 0),
      closed: Number(r.closed || 0),
    };
  }

  /**
   * Updates an existing incident and records change diff in history.
   */
  async updateIncident(
    id: string,
    input: UpdateIncidentInput,
    files: Express.Multer.File[] = [],
    userId: string,
    userRole: string,
    req?: Request
  ): Promise<Incident> {
    await this.ensureDb();

    const current = await this.getIncidentById(id);
    if (!current) {
      throw new AppError('INCIDENT_NOT_FOUND', `Incident '${id}' was not found`, 404);
    }

    if (current.status === 'closed') {
      throw new AppError('INCIDENT_CLOSED', 'Closed incidents are locked and cannot be edited', 400);
    }

    // Capture diff
    const diff: Record<string, { old: any; new: any }> = {};

    const title = input.title !== undefined ? input.title.trim() : current.title;
    if (title !== current.title) diff.title = { old: current.title, new: title };

    const categoryId = input.category_id !== undefined ? input.category_id : current.category_id;
    if (categoryId !== current.category_id) diff.category_id = { old: current.category_id, new: categoryId };

    const severity = input.severity !== undefined ? input.severity : current.severity;
    if (severity !== current.severity) diff.severity = { old: current.severity, new: severity };

    const description = input.description !== undefined ? input.description.trim() : current.description;
    if (description !== current.description) diff.description = { old: current.description, new: description };

    const locationName = input.location_name !== undefined ? input.location_name.trim() : current.location_name;
    if (locationName !== current.location_name) diff.location_name = { old: current.location_name, new: locationName };

    const actionsTaken = input.actions_taken !== undefined ? input.actions_taken.trim() : current.actions_taken;
    if (actionsTaken !== current.actions_taken) diff.actions_taken = { old: current.actions_taken, new: actionsTaken };

    const witnesses = input.witnesses !== undefined ? (input.witnesses ? input.witnesses.trim() : null) : current.witnesses;
    if (witnesses !== current.witnesses) diff.witnesses = { old: current.witnesses, new: witnesses };

    const status = input.status !== undefined ? input.status : current.status;
    if (status !== current.status) diff.status = { old: current.status, new: status };

    const lat = input.lat !== undefined ? input.lat : current.lat;
    const lng = input.lng !== undefined ? input.lng : current.lng;
    const timeOfEvent = input.time_of_event ? new Date(input.time_of_event) : current.time_of_event;

    await prisma.$executeRawUnsafe(
      `UPDATE incidents SET
         title = ?, category_id = ?, severity = ?, description = ?,
         location_name = ?, lat = ?, lng = ?, time_of_event = ?,
         actions_taken = ?, witnesses = ?, status = ?, updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      title,
      categoryId,
      severity,
      description,
      locationName,
      lat ?? null,
      lng ?? null,
      timeOfEvent,
      actionsTaken,
      witnesses,
      status,
      id
    );

    // Save newly uploaded attachments
    for (const file of files) {
      const attId = crypto.randomUUID();
      const fileUrl = `/uploads/incidents/${file.filename}`;
      await prisma.$executeRawUnsafe(
        `INSERT INTO incident_attachments (
          id, incident_id, file_url, file_name, original_name, file_type, file_size, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
        attId,
        id,
        fileUrl,
        file.filename,
        file.originalname,
        file.mimetype,
        file.size
      );
    }

    // Log in history
    const historyId = crypto.randomUUID();
    const action = input.status === 'submitted' && current.status === 'draft' ? 'SUBMITTED' : 'UPDATED';
    await prisma.$executeRawUnsafe(
      `INSERT INTO incident_history (
        id, incident_id, action, performed_by, role, note, diff, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      historyId,
      id,
      action,
      userId,
      userRole,
      files.length > 0 ? `Updated details and added ${files.length} ${files.length === 1 ? 'attachment' : 'attachments'}` : 'Incident details updated',
      JSON.stringify(diff)
    );

    await recordAuditLog({
      userId,
      action: `INCIDENT_${action}`,
      entity: 'incidents',
      entityId: id,
      details: { changed_fields: Object.keys(diff) },
      req,
    });

    return (await this.getIncidentById(id))!;
  }

  /**
   * Manager reviews incident.
   */
  async reviewIncident(
    id: string,
    input: ReviewIncidentInput,
    managerId: string,
    req?: Request
  ): Promise<Incident> {
    await this.ensureDb();

    const current = await this.getIncidentById(id);
    if (!current) {
      throw new AppError('INCIDENT_NOT_FOUND', `Incident '${id}' was not found`, 404);
    }

    if (current.status === 'closed') {
      throw new AppError('INCIDENT_CLOSED', 'Closed incidents cannot be modified', 400);
    }

    await prisma.$executeRawUnsafe(
      `UPDATE incidents SET
         status = 'reviewed',
         reviewed_by = ?,
         reviewed_at = UTC_TIMESTAMP(),
         review_notes = ?,
         updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      managerId,
      input.notes?.trim() || null,
      id
    );

    const historyId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO incident_history (
        id, incident_id, action, performed_by, role, note, diff, created_at
      ) VALUES (?, ?, 'REVIEWED', ?, 'manager', ?, NULL, UTC_TIMESTAMP())`,
      historyId,
      id,
      managerId,
      input.notes?.trim() || 'Incident reviewed by operations manager'
    );

    await recordAuditLog({
      userId: managerId,
      action: 'INCIDENT_REVIEWED',
      entity: 'incidents',
      entityId: id,
      details: { review_notes: input.notes },
      req,
    });

    return (await this.getIncidentById(id))!;
  }

  /**
   * Manager approves incident (sign-off).
   */
  async approveIncident(
    id: string,
    input: ApproveIncidentInput,
    managerId: string,
    req?: Request
  ): Promise<Incident> {
    await this.ensureDb();

    const current = await this.getIncidentById(id);
    if (!current) {
      throw new AppError('INCIDENT_NOT_FOUND', `Incident '${id}' was not found`, 404);
    }

    if (current.status === 'closed') {
      throw new AppError('INCIDENT_CLOSED', 'Closed incidents cannot be modified', 400);
    }

    await prisma.$executeRawUnsafe(
      `UPDATE incidents SET
         status = 'approved',
         approved_by = ?,
         approved_at = UTC_TIMESTAMP(),
         approval_notes = ?,
         updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      managerId,
      input.notes?.trim() || null,
      id
    );

    const historyId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO incident_history (
        id, incident_id, action, performed_by, role, note, diff, created_at
      ) VALUES (?, ?, 'APPROVED', ?, 'manager', ?, NULL, UTC_TIMESTAMP())`,
      historyId,
      id,
      managerId,
      input.notes?.trim() || 'Official managerial sign-off and approval granted'
    );

    await recordAuditLog({
      userId: managerId,
      action: 'INCIDENT_APPROVED',
      entity: 'incidents',
      entityId: id,
      details: { approval_notes: input.notes },
      req,
    });

    return (await this.getIncidentById(id))!;
  }

  /**
   * Manager closes incident with mandatory closing note.
   */
  async closeIncident(
    id: string,
    input: CloseIncidentInput,
    managerId: string,
    req?: Request
  ): Promise<Incident> {
    await this.ensureDb();

    const current = await this.getIncidentById(id);
    if (!current) {
      throw new AppError('INCIDENT_NOT_FOUND', `Incident '${id}' was not found`, 404);
    }

    if (current.status === 'closed') {
      throw new AppError('ALREADY_CLOSED', 'This incident is already closed', 400);
    }

    await prisma.$executeRawUnsafe(
      `UPDATE incidents SET
         status = 'closed',
         closed_by = ?,
         closed_at = UTC_TIMESTAMP(),
         closing_notes = ?,
         updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      managerId,
      input.notes.trim(),
      id
    );

    const historyId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO incident_history (
        id, incident_id, action, performed_by, role, note, diff, created_at
      ) VALUES (?, ?, 'CLOSED', ?, 'manager', ?, NULL, UTC_TIMESTAMP())`,
      historyId,
      id,
      managerId,
      input.notes.trim()
    );

    await recordAuditLog({
      userId: managerId,
      action: 'INCIDENT_CLOSED',
      entity: 'incidents',
      entityId: id,
      details: { closing_notes: input.notes },
      req,
    });

    return (await this.getIncidentById(id))!;
  }

  /**
   * Generates official PDF report for an approved incident.
   * Requirement 5: "Generate a PDF report for an approved incident with the company name, all details, photos, times, the manager's sign-off and the history."
   */
  async generatePdf(id: string, branchScope?: string): Promise<{ buffer: Buffer; filename: string }> {
    await this.ensureDb();

    const incident = await this.getIncidentById(id, branchScope);
    if (!incident) {
      throw new AppError('INCIDENT_NOT_FOUND', `Incident '${id}' was not found`, 404);
    }

    if (incident.status !== 'approved' && incident.status !== 'closed') {
      throw new AppError(
        'INCIDENT_NOT_APPROVED',
        `PDF reports can only be generated for approved incidents. Current status is '${incident.status}'.`,
        400
      );
    }

    const buffer = await generateIncidentPdf(incident);
    const filename = `Incident-Report-${incident.incident_number}.pdf`;

    return { buffer, filename };
  }
}

export const incidentsService = new IncidentsService();
