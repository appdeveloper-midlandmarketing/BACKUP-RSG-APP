import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { notifyPushEvent } from '../index';
import {
  OccurrenceEntry,
  OccurrenceVersion,
  OccurrenceAttachment,
  OccurrenceHandover,
  OccurrenceEntryType,
  OccurrenceHandoverTemplate,
  OccurrenceConfig,
} from './types';
import {
  CreateEntryInput,
  CorrectionEntryInput,
  ListEntriesQuery,
  CreateHandoverInput,
  AcknowledgeHandoverInput,
  ListHandoversQuery,
  CreateEntryTypeInput,
  UpdateEntryTypeInput,
  CreateHandoverTemplateInput,
  UpdateHandoverTemplateInput,
} from './occurrence-book.validation';
import { generateDailyOccurrenceReportPdf } from './occurrence-book.pdf';
import {
  addDaysPlainDate,
  getDayBoundsUtc,
  getTodayInTimeZone,
  resolveTimeZone,
} from '../../utils/timezone';

export class OccurrenceBookService {
  /**
   * Helper to verify user access to a specific branch.
   */
  private async verifyBranchAccess(user: { id: string; role: string; branch_id?: string | null }, branchId: string): Promise<any> {
    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch || !branch.is_active || branch.deleted_at) {
      throw new AppError('BRANCH_NOT_FOUND', 'Branch does not exist or has been deactivated', 404);
    }

    if (user.role === 'employee' && user.branch_id && user.branch_id !== branchId) {
      throw new AppError('FORBIDDEN_BRANCH_ACCESS', 'You are not assigned to this branch', 403);
    }

    return branch;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 1. OCCURRENCE ENTRIES
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Create a new site occurrence log entry.
   */
  async createEntry(
    user: { id: string; name: string; role: string; branch_id?: string | null },
    input: CreateEntryInput,
    files?: Express.Multer.File[]
  ): Promise<OccurrenceEntry> {
    const branch = await this.verifyBranchAccess(user, input.branch_id);

    // Idempotency check
    if (input.request_id) {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM occurrence_entries WHERE request_id = ?`,
        input.request_id
      );
      if (existing.length > 0) {
        return this.getEntryById(user, existing[0].id);
      }
    }

    const entryId = crypto.randomUUID();
    const dateStr = new Date().toISOString().substring(0, 10).replace(/-/g, '');
    const randSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const entryNumber = `OB-${dateStr}-${randSuffix}`;

    const eventTime = new Date(input.time_of_event);

    // 1. Insert entry record
    await prisma.$executeRawUnsafe(
      `INSERT INTO occurrence_entries (
        id, entry_number, branch_id, shift_id, author_id, type, narrative,
        time_of_event, version, is_hidden_from_report, request_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, FALSE, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      entryId,
      entryNumber,
      branch.id,
      input.shift_id || null,
      user.id,
      input.type,
      input.narrative,
      eventTime,
      input.request_id || null
    );

    // 2. Insert initial version (version 1)
    const versionId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO occurrence_entry_versions (
        id, entry_id, version_number, type, narrative, time_of_event,
        correction_reason, author_id, author_name, created_at
      ) VALUES (?, ?, 1, ?, ?, ?, 'Initial entry', ?, ?, UTC_TIMESTAMP())`,
      versionId,
      entryId,
      input.type,
      input.narrative,
      eventTime,
      user.id,
      user.name
    );

    // 3. Attachments
    if (files && files.length > 0) {
      for (const file of files) {
        const fileId = crypto.randomUUID();
        const fileUrl = `/uploads/occurrence-book/${file.filename}`;
        await prisma.$executeRawUnsafe(
          `INSERT INTO occurrence_entry_attachments (
            id, entry_id, version_number, file_url, file_name, original_name, file_type, file_size, created_at
          ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
          fileId,
          entryId,
          fileUrl,
          file.filename,
          file.originalname,
          file.mimetype,
          file.size
        );
      }
    }

    return this.getEntryById(user, entryId);
  }

  /**
   * Correction: creates a new immutable version with reason and user's name.
   * Entries can NEVER be deleted.
   */
  async createCorrection(
    user: { id: string; name: string; role: string; branch_id?: string | null },
    entryId: string,
    input: CorrectionEntryInput,
    files?: Express.Multer.File[]
  ): Promise<OccurrenceEntry> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_entries WHERE id = ?`,
      entryId
    );
    if (rows.length === 0) {
      throw new AppError('ENTRY_NOT_FOUND', 'Occurrence entry not found', 404);
    }
    const currentEntry = rows[0];

    await this.verifyBranchAccess(user, currentEntry.branch_id);

    // Idempotency check
    if (input.request_id) {
      const existingVer: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM occurrence_entry_versions WHERE entry_id = ? AND correction_reason = ?`,
        entryId,
        input.correction_reason
      );
      if (existingVer.length > 0) {
        return this.getEntryById(user, entryId);
      }
    }

    const newVersion = currentEntry.version + 1;
    const updatedType = input.type || currentEntry.type;
    const updatedNarrative = input.narrative || currentEntry.narrative;
    const updatedTimeOfEvent = input.time_of_event ? new Date(input.time_of_event) : new Date(currentEntry.time_of_event);

    // 1. Update root entry record
    await prisma.$executeRawUnsafe(
      `UPDATE occurrence_entries
       SET type = ?, narrative = ?, time_of_event = ?, version = ?, updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      updatedType,
      updatedNarrative,
      updatedTimeOfEvent,
      newVersion,
      entryId
    );

    // 2. Insert new version record
    const versionId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO occurrence_entry_versions (
        id, entry_id, version_number, type, narrative, time_of_event,
        correction_reason, author_id, author_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      versionId,
      entryId,
      newVersion,
      updatedType,
      updatedNarrative,
      updatedTimeOfEvent,
      input.correction_reason,
      user.id,
      user.name
    );

    // 3. Attachments for this new version
    if (files && files.length > 0) {
      for (const file of files) {
        const fileId = crypto.randomUUID();
        const fileUrl = `/uploads/occurrence-book/${file.filename}`;
        await prisma.$executeRawUnsafe(
          `INSERT INTO occurrence_entry_attachments (
            id, entry_id, version_number, file_url, file_name, original_name, file_type, file_size, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
          fileId,
          entryId,
          newVersion,
          fileUrl,
          file.filename,
          file.originalname,
          file.mimetype,
          file.size
        );
      }
    }

    return this.getEntryById(user, entryId);
  }

  /**
   * Manager toggle to hide/show entry in Daily PDF Report.
   */
  async toggleReportVisibility(
    user: { id: string; role: string; branch_id?: string | null },
    entryId: string,
    isHidden: boolean
  ): Promise<OccurrenceEntry> {
    if (user.role !== 'admin' && user.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can configure report visibility', 403);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_entries WHERE id = ?`,
      entryId
    );
    if (rows.length === 0) {
      throw new AppError('ENTRY_NOT_FOUND', 'Occurrence entry not found', 404);
    }
    const currentEntry = rows[0];
    await this.verifyBranchAccess(user, currentEntry.branch_id);

    await prisma.$executeRawUnsafe(
      `UPDATE occurrence_entries
       SET is_hidden_from_report = ?, updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      isHidden,
      entryId
    );

    return this.getEntryById(user, entryId);
  }

  /**
   * Get single entry with full history and attachments.
   */
  async getEntryById(
    user: { id: string; role: string; branch_id?: string | null },
    entryId: string
  ): Promise<OccurrenceEntry> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT e.*, b.name AS branch_name, b.timezone AS branch_timezone, u.name AS author_name, s.name AS shift_name
       FROM occurrence_entries e
       JOIN branches b ON b.id = e.branch_id
       JOIN users u ON u.id = e.author_id
       LEFT JOIN shifts s ON s.id = e.shift_id
       WHERE e.id = ?`,
      entryId
    );

    if (rows.length === 0) {
      throw new AppError('ENTRY_NOT_FOUND', 'Occurrence entry not found', 404);
    }
    const row = rows[0];
    await this.verifyBranchAccess(user, row.branch_id);

    // Fetch attachments
    const attachments: OccurrenceAttachment[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_entry_attachments WHERE entry_id = ? ORDER BY version_number ASC, created_at ASC`,
      entryId
    );

    // Fetch versions
    const versions: OccurrenceVersion[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_entry_versions WHERE entry_id = ? ORDER BY version_number ASC`,
      entryId
    );

    return {
      id: row.id,
      entry_number: row.entry_number,
      branch_id: row.branch_id,
      branch_name: row.branch_name,
      branchTimeZone: row.branch_timezone ? resolveTimeZone(row.branch_timezone, 'Europe/London') : null,
      shift_id: row.shift_id,
      shift_name: row.shift_name,
      author_id: row.author_id,
      author_name: row.author_name,
      type: row.type,
      narrative: row.narrative,
      time_of_event: new Date(row.time_of_event).toISOString(),
      version: Number(row.version),
      is_hidden_from_report: Boolean(row.is_hidden_from_report),
      request_id: row.request_id,
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
      attachments,
      versions,
    };
  }

  /**
   * List occurrence entries with filters and search.
   */
  async listEntries(
    user: { id: string; role: string; branch_id?: string | null },
    query: ListEntriesQuery
  ): Promise<{ entries: OccurrenceEntry[]; total: number; page: number; limit: number }> {
    const params: any[] = [];
    let whereClause = 'WHERE 1=1';

    // Role check / Branch constraint
    const effectiveBranchId =
      user.role === 'employee' && user.branch_id ? user.branch_id : query.branch_id;
    if (effectiveBranchId) {
      whereClause += ' AND e.branch_id = ?';
      params.push(effectiveBranchId);
    }

    let filterBranchTz: string | null = null;
    if (effectiveBranchId && (query.date || query.start_date || query.end_date)) {
      const br = await prisma.branch.findUnique({
        where: { id: effectiveBranchId },
        select: { timezone: true },
      });
      if (br?.timezone) {
        filterBranchTz = resolveTimeZone(br.timezone, 'Europe/London');
      }
    }

    // Date filter (branch-timezone aware when branch is known)
    if (query.date) {
      if (filterBranchTz) {
        const { startUtc, endUtc } = getDayBoundsUtc(query.date, filterBranchTz);
        whereClause += ' AND e.time_of_event >= ? AND e.time_of_event <= ?';
        params.push(startUtc, endUtc);
      } else {
        whereClause += ' AND DATE(e.time_of_event) = ?';
        params.push(query.date);
      }
    } else {
      if (query.start_date) {
        const start =
          /^\d{4}-\d{2}-\d{2}$/.test(query.start_date) && filterBranchTz
            ? getDayBoundsUtc(query.start_date, filterBranchTz).startUtc
            : new Date(query.start_date);
        whereClause += ' AND e.time_of_event >= ?';
        params.push(start);
      }
      if (query.end_date) {
        const end =
          /^\d{4}-\d{2}-\d{2}$/.test(query.end_date) && filterBranchTz
            ? getDayBoundsUtc(query.end_date, filterBranchTz).endUtc
            : new Date(query.end_date);
        whereClause += ' AND e.time_of_event <= ?';
        params.push(end);
      }
    }

    if (query.type) {
      whereClause += ' AND e.type = ?';
      params.push(query.type);
    }

    if (query.author_id) {
      whereClause += ' AND e.author_id = ?';
      params.push(query.author_id);
    }

    if (!query.include_hidden) {
      whereClause += ' AND e.is_hidden_from_report = FALSE';
    }

    if (query.search) {
      whereClause += ' AND (e.narrative LIKE ? OR e.entry_number LIKE ?)';
      params.push(`%${query.search}%`, `%${query.search}%`);
    }

    const countRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as count FROM occurrence_entries e ${whereClause}`,
      ...params
    );
    const total = Number(countRows[0]?.count || 0);

    const page = query.page || 1;
    const limit = query.limit || 50;
    const offset = (page - 1) * limit;

    const dataRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT e.*, b.name AS branch_name, b.timezone AS branch_timezone, u.name AS author_name, s.name AS shift_name
       FROM occurrence_entries e
       JOIN branches b ON b.id = e.branch_id
       JOIN users u ON u.id = e.author_id
       LEFT JOIN shifts s ON s.id = e.shift_id
       ${whereClause}
       ORDER BY e.time_of_event DESC
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset
    );

    const entryIds = dataRows.map((r) => r.id);
    let attachmentsMap: Record<string, OccurrenceAttachment[]> = {};

    if (entryIds.length > 0) {
      const placeholders = entryIds.map(() => '?').join(',');
      const attRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM occurrence_entry_attachments WHERE entry_id IN (${placeholders}) ORDER BY created_at ASC`,
        ...entryIds
      );
      for (const att of attRows) {
        if (!attachmentsMap[att.entry_id]) attachmentsMap[att.entry_id] = [];
        attachmentsMap[att.entry_id].push(att);
      }
    }

    const entries: OccurrenceEntry[] = dataRows.map((row) => ({
      id: row.id,
      entry_number: row.entry_number,
      branch_id: row.branch_id,
      branch_name: row.branch_name,
      branchTimeZone: row.branch_timezone ? resolveTimeZone(row.branch_timezone, 'Europe/London') : null,
      shift_id: row.shift_id,
      shift_name: row.shift_name,
      author_id: row.author_id,
      author_name: row.author_name,
      type: row.type,
      narrative: row.narrative,
      time_of_event: new Date(row.time_of_event).toISOString(),
      version: Number(row.version),
      is_hidden_from_report: Boolean(row.is_hidden_from_report),
      request_id: row.request_id,
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
      attachments: attachmentsMap[row.id] || [],
    }));

    return { entries, total, page, limit };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. SHIFT HANDOVERS
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Create a new shift handover.
   */
  async createHandover(
    user: { id: string; name: string; role: string; branch_id?: string | null },
    input: CreateHandoverInput
  ): Promise<OccurrenceHandover> {
    const branch = await this.verifyBranchAccess(user, input.branch_id);

    // Idempotency check
    if (input.request_id) {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM occurrence_handovers WHERE request_id = ?`,
        input.request_id
      );
      if (existing.length > 0) {
        return this.getHandoverById(user, existing[0].id);
      }
    }

    const handoverId = crypto.randomUUID();
    const dateStr = new Date().toISOString().substring(0, 10).replace(/-/g, '');
    const randSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const handoverNumber = `HO-${dateStr}-${randSuffix}`;

    // Get deadline minutes from input or system config
    let timeoutMinutes = input.ack_deadline_minutes;
    if (!timeoutMinutes) {
      const config = await this.getOccurrenceConfig();
      timeoutMinutes = config.handover_ack_timeout_minutes || 60;
    }

    const deadlineAt = new Date(Date.now() + timeoutMinutes * 60 * 1000);

    // Resolve shift_id from input or offgoing guard's most recent attendance at this branch
    let resolvedShiftId: string | null = input.shift_id || null;
    if (!resolvedShiftId) {
      const recentAtt: any[] = await prisma.$queryRawUnsafe(
        `SELECT a.shift_id
         FROM attendance a
         JOIN shifts s ON s.id = a.shift_id
         WHERE a.user_id = ? AND s.branch_id = ?
         ORDER BY a.check_in_at DESC
         LIMIT 1`,
        user.id,
        branch.id
      );
      if (recentAtt.length > 0 && recentAtt[0].shift_id) {
        resolvedShiftId = recentAtt[0].shift_id;
      }
    }

    const checklistData = (input.checklist || []).map((item: any, idx: number) => ({
      id: item.id || `chk-${idx + 1}`,
      title: item.title,
      completed: Boolean(item.completed),
      notes: item.notes || null,
    }));

    const outstandingData = (input.outstanding_actions || []).map((act: any, idx: number) => ({
      id: act.id || `act-${idx + 1}`,
      description: act.description,
      priority: act.priority || 'medium',
      status: act.status || 'open',
      notes: act.notes || null,
    }));

    await prisma.$executeRawUnsafe(
      `INSERT INTO occurrence_handovers (
        id, handover_number, branch_id, shift_id, offgoing_guard_id, incoming_guard_id,
        status, notes, checklist, outstanding_actions, ack_deadline_minutes, ack_deadline_at,
        alert_created, request_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, FALSE, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      handoverId,
      handoverNumber,
      branch.id,
      resolvedShiftId,
      user.id,
      input.incoming_guard_id || null,
      input.notes || null,
      JSON.stringify(checklistData),
      JSON.stringify(outstandingData),
      timeoutMinutes,
      deadlineAt,
      input.request_id || null
    );

    await notifyPushEvent({
      ...(input.incoming_guard_id
        ? { userIds: [input.incoming_guard_id] }
        : { branchId: branch.id }),
      excludeUserId: user.id,
      category: 'handover',
      title: 'Shift Handover Available',
      body: `${user.name || 'Shift staff'} submitted handover ${handoverNumber} at ${branch.name}. Tap to review and acknowledge.`,
      data: {
        notificationId: `handover_${handoverId}`,
        category: 'handover',
        targetScreen: 'OccurrenceBook',
        entityId: handoverId,
      },
    });

    return this.getHandoverById(user, handoverId);
  }

  /**
   * Get the employee's currently active check-in (status = 'checked_in', check_out_at IS NULL).
   */
  private async getEmployeeActiveCheckIn(userId: string): Promise<{
    branchId: string | null;
    shiftId: string | null;
  } | null> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT a.shift_id, s.branch_id
       FROM attendance a
       LEFT JOIN shifts s ON s.id = a.shift_id
       WHERE a.user_id = ? AND a.status = 'checked_in' AND a.check_out_at IS NULL
       ORDER BY a.check_in_at DESC
       LIMIT 1`,
      userId
    );
    if (rows.length === 0) return null;
    return {
      branchId: rows[0].branch_id || null,
      shiftId: rows[0].shift_id || null,
    };
  }

  /**
   * Determine the preceding shift ID(s) in the same branch based on shift schedule
   * (e.g., Night -> Morning -> Afternoon -> Night).
   */
  private async getPreviousShiftIds(branchId: string, currentShiftId: string): Promise<string[]> {
    const shifts: Array<{ id: string; start_time: string; end_time: string }> =
      await prisma.$queryRawUnsafe(
        `SELECT id, start_time, end_time
         FROM shifts
         WHERE branch_id = ? AND is_active = TRUE AND deleted_at IS NULL
         ORDER BY start_time ASC, id ASC`,
        branchId
      );
    if (shifts.length === 0) return [];
    const currentIndex = shifts.findIndex((s) => s.id === currentShiftId);
    if (currentIndex === -1) return [];
    if (shifts.length === 1) return [shifts[0].id];

    const currentShift = shifts[currentIndex];
    const exactMatches = shifts.filter(
      (s) => s.id !== currentShift.id && s.end_time === currentShift.start_time
    );
    if (exactMatches.length > 0) {
      return exactMatches.map((s) => s.id);
    }

    const prevIndex = (currentIndex - 1 + shifts.length) % shifts.length;
    return [shifts[prevIndex].id];
  }

  /**
   * Ensure an employee can only view/acknowledge a handover when checked in at the same branch
   * on the shift immediately following the handover's shift.
   */
  private async verifyEmployeeHandoverAccess(
    user: { id: string; role: string; branch_id?: string | null },
    handover: { branch_id: string; shift_id?: string | null; offgoing_guard_id: string },
    forAcknowledge: boolean
  ): Promise<void> {
    if (user.role !== 'employee') return;

    if (!forAcknowledge && handover.offgoing_guard_id === user.id) {
      return;
    }

    if (forAcknowledge && handover.offgoing_guard_id === user.id) {
      throw new AppError('FORBIDDEN', 'You cannot acknowledge your own shift handover', 403);
    }

    const activeCheckIn = await this.getEmployeeActiveCheckIn(user.id);
    const checkedInBranchId = activeCheckIn?.branchId || user.branch_id;
    if (!activeCheckIn || checkedInBranchId !== handover.branch_id || !activeCheckIn.shiftId) {
      throw new AppError(
        'FORBIDDEN',
        'You must be checked in at this branch to access shift handovers',
        403
      );
    }

    const prevShiftIds = await this.getPreviousShiftIds(handover.branch_id, activeCheckIn.shiftId);
    if (!handover.shift_id || !prevShiftIds.includes(handover.shift_id)) {
      throw new AppError(
        'FORBIDDEN',
        'You can only access handovers from the shift immediately preceding yours',
        403
      );
    }
  }

  /**
   * Next guard acknowledges the shift handover.
   */
  async acknowledgeHandover(
    user: { id: string; name: string; role: string; branch_id?: string | null },
    handoverId: string,
    input: AcknowledgeHandoverInput
  ): Promise<OccurrenceHandover> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_handovers WHERE id = ?`,
      handoverId
    );
    if (rows.length === 0) {
      throw new AppError('HANDOVER_NOT_FOUND', 'Shift handover not found', 404);
    }
    const handover = rows[0];
    await this.verifyBranchAccess(user, handover.branch_id);
    await this.verifyEmployeeHandoverAccess(user, handover, true);

    if (handover.status === 'acknowledged') {
      return this.getHandoverById(user, handoverId);
    }

    await prisma.$executeRawUnsafe(
      `UPDATE occurrence_handovers
       SET status = 'acknowledged',
           acknowledged_at = UTC_TIMESTAMP(),
           acknowledged_by = ?,
           acknowledgment_notes = ?,
           updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      user.id,
      input.acknowledgment_notes || null,
      handoverId
    );

    return this.getHandoverById(user, handoverId);
  }

  /**
   * Get single handover by ID.
   */
  async getHandoverById(
    user: { id: string; role: string; branch_id?: string | null },
    handoverId: string
  ): Promise<OccurrenceHandover> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT ho.*,
              b.name AS branch_name,
              b.timezone AS branch_timezone,
              u1.name AS offgoing_guard_name,
              u2.name AS incoming_guard_name,
              u3.name AS acknowledged_by_name,
              s.name AS shift_name
       FROM occurrence_handovers ho
       JOIN branches b ON b.id = ho.branch_id
       JOIN users u1 ON u1.id = ho.offgoing_guard_id
       LEFT JOIN users u2 ON u2.id = ho.incoming_guard_id
       LEFT JOIN users u3 ON u3.id = ho.acknowledged_by
       LEFT JOIN shifts s ON s.id = ho.shift_id
       WHERE ho.id = ?`,
      handoverId
    );

    if (rows.length === 0) {
      throw new AppError('HANDOVER_NOT_FOUND', 'Shift handover not found', 404);
    }
    const row = rows[0];
    await this.verifyBranchAccess(user, row.branch_id);
    await this.verifyEmployeeHandoverAccess(user, row, false);

    return this.mapHandoverRow(row);
  }

  /**
   * List handovers for branch/date.
   * Employees only see handovers from the preceding shift when checked in at the same branch
   * (plus their own created handovers). Managers see all branch handovers.
   */
  async listHandovers(
    user: { id: string; role: string; branch_id?: string | null },
    query: ListHandoversQuery
  ): Promise<{ handovers: OccurrenceHandover[]; total: number; page: number; limit: number }> {
    const params: any[] = [];
    let whereClause = 'WHERE 1=1';

    if (user.role === 'employee') {
      const activeCheckIn = await this.getEmployeeActiveCheckIn(user.id);
      if (!activeCheckIn) {
        if (user.branch_id) {
          whereClause +=
            ' AND (ho.offgoing_guard_id = ? OR ho.incoming_guard_id = ? OR (ho.branch_id = ? AND ho.incoming_guard_id IS NULL))';
          params.push(user.id, user.id, user.branch_id);
        } else {
          whereClause += ' AND (ho.offgoing_guard_id = ? OR ho.incoming_guard_id = ?)';
          params.push(user.id, user.id);
        }
      } else {
        const checkedInBranchId = activeCheckIn.branchId || user.branch_id || null;
        if (checkedInBranchId) {
          whereClause += ' AND ho.branch_id = ?';
          params.push(checkedInBranchId);
        }

        if (checkedInBranchId && activeCheckIn.shiftId) {
          const prevShiftIds = await this.getPreviousShiftIds(checkedInBranchId, activeCheckIn.shiftId);
          if (prevShiftIds.length > 0) {
            const placeholders = prevShiftIds.map(() => '?').join(', ');
            whereClause += ` AND (ho.shift_id IN (${placeholders}) OR ho.offgoing_guard_id = ? OR ho.incoming_guard_id = ?)`;
            params.push(...prevShiftIds, user.id, user.id);
          } else {
            whereClause += ' AND (ho.offgoing_guard_id = ? OR ho.incoming_guard_id = ?)';
            params.push(user.id, user.id);
          }
        } else {
          whereClause += ' AND (ho.offgoing_guard_id = ? OR ho.incoming_guard_id = ?)';
          params.push(user.id, user.id);
        }
      }
    } else if (query.branch_id) {
      whereClause += ' AND ho.branch_id = ?';
      params.push(query.branch_id);
    }

    if (query.date) {
      if (query.branch_id) {
        const br = await prisma.branch.findUnique({
          where: { id: query.branch_id },
          select: { timezone: true },
        });
        if (br?.timezone) {
          const { startUtc, endUtc } = getDayBoundsUtc(
            query.date,
            resolveTimeZone(br.timezone, 'Europe/London')
          );
          whereClause += ' AND ho.created_at >= ? AND ho.created_at <= ?';
          params.push(startUtc, endUtc);
        } else {
          whereClause += ' AND DATE(ho.created_at) = ?';
          params.push(query.date);
        }
      } else {
        whereClause += ' AND DATE(ho.created_at) = ?';
        params.push(query.date);
      }
    }

    if (query.status && query.status !== 'all') {
      whereClause += ' AND ho.status = ?';
      params.push(query.status);
    }

    const countRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as count FROM occurrence_handovers ho ${whereClause}`,
      ...params
    );
    const total = Number(countRows[0]?.count || 0);

    const page = query.page || 1;
    const limit = query.limit || 20;
    const offset = (page - 1) * limit;

    const dataRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT ho.*,
              b.name AS branch_name,
              b.timezone AS branch_timezone,
              u1.name AS offgoing_guard_name,
              u2.name AS incoming_guard_name,
              u3.name AS acknowledged_by_name,
              s.name AS shift_name
       FROM occurrence_handovers ho
       JOIN branches b ON b.id = ho.branch_id
       JOIN users u1 ON u1.id = ho.offgoing_guard_id
       LEFT JOIN users u2 ON u2.id = ho.incoming_guard_id
       LEFT JOIN users u3 ON u3.id = ho.acknowledged_by
       LEFT JOIN shifts s ON s.id = ho.shift_id
       ${whereClause}
       ORDER BY ho.created_at DESC
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset
    );

    const handovers: OccurrenceHandover[] = dataRows.map((r) => this.mapHandoverRow(r));
    return { handovers, total, page, limit };
  }

  /**
   * Background check: triggers Alert in Alerts Queue when handover is not acknowledged within deadline.
   */
  async checkOverdueHandovers(): Promise<number> {
    const overdueList: any[] = await prisma.$queryRawUnsafe(`
      SELECT ho.*, b.name AS branch_name, u.name AS guard_name
      FROM occurrence_handovers ho
      JOIN branches b ON b.id = ho.branch_id
      JOIN users u ON u.id = ho.offgoing_guard_id
      WHERE ho.status = 'pending'
        AND ho.alert_created = FALSE
        AND ho.ack_deadline_at <= UTC_TIMESTAMP()
    `);

    let createdAlerts = 0;

    for (const ho of overdueList) {
      const alertId = crypto.randomUUID();
      const message = `⚠️ Unacknowledged handover #${ho.handover_number} by ${ho.guard_name} at ${ho.branch_name} (overdue > ${ho.ack_deadline_minutes} min).`;

      // 1. Create alert in core Alerts table
      await prisma.alert.create({
        data: {
          id: alertId,
          branch_id: ho.branch_id,
          owner_id: ho.offgoing_guard_id,
          type: 'shift_handover_unacknowledged',
          severity: 'high',
          status: 'open',
          message,
        },
      });

      // 2. Mark handover status as overdue and alert_created = TRUE
      await prisma.$executeRawUnsafe(
        `UPDATE occurrence_handovers
         SET status = 'overdue', alert_created = TRUE, updated_at = UTC_TIMESTAMP()
         WHERE id = ?`,
        ho.id
      );

      createdAlerts++;
    }

    return createdAlerts;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 3. DAILY OCCURRENCE REPORT (PDF)
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Generates Daily Occurrence Report PDF for a branch on a given date (including overnight shifts).
   */
  async generateDailyReport(
    user: { id: string; role: string; branch_id?: string | null },
    branchId: string,
    dateStr?: string
  ): Promise<{ pdfBuffer: Buffer; filename: string }> {
    const branch = await this.verifyBranchAccess(user, branchId);
    const branchTz = resolveTimeZone(branch.timezone, 'Europe/London');
    const targetDate = dateStr || getTodayInTimeZone(branchTz);
    const { startUtc: dayStartUtc, endUtc: dayEndUtc } = getDayBoundsUtc(targetDate, branchTz);
    const { startUtc: prevDayStartUtc } = getDayBoundsUtc(addDaysPlainDate(targetDate, -1), branchTz);

    // Retrieve non-hidden entries for this branch on targetDate in the branch's IANA time zone
    // plus any overnight shift entries starting the previous local day
    const entriesData: any[] = await prisma.$queryRawUnsafe(
      `SELECT e.*, b.name AS branch_name, b.timezone AS branch_timezone, u.name AS author_name, s.name AS shift_name
       FROM occurrence_entries e
       JOIN branches b ON b.id = e.branch_id
       JOIN users u ON u.id = e.author_id
       LEFT JOIN shifts s ON s.id = e.shift_id
       WHERE e.branch_id = ?
         AND e.is_hidden_from_report = FALSE
         AND (
           (e.time_of_event >= ? AND e.time_of_event <= ?)
           OR (
             s.start_time > s.end_time
             AND e.time_of_event >= ? AND e.time_of_event <= ?
           )
         )
       ORDER BY e.time_of_event ASC`,
      branchId,
      dayStartUtc,
      dayEndUtc,
      prevDayStartUtc,
      dayEndUtc
    );

    const entryIds = entriesData.map((r) => r.id);
    let attachmentsMap: Record<string, OccurrenceAttachment[]> = {};
    if (entryIds.length > 0) {
      const placeholders = entryIds.map(() => '?').join(',');
      const attRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM occurrence_entry_attachments WHERE entry_id IN (${placeholders}) ORDER BY created_at ASC`,
        ...entryIds
      );
      for (const att of attRows) {
        if (!attachmentsMap[att.entry_id]) attachmentsMap[att.entry_id] = [];
        attachmentsMap[att.entry_id].push(att);
      }
    }

    const entries: OccurrenceEntry[] = entriesData.map((row) => ({
      id: row.id,
      entry_number: row.entry_number,
      branch_id: row.branch_id,
      branch_name: row.branch_name,
      branchTimeZone: row.branch_timezone ? resolveTimeZone(row.branch_timezone, 'Europe/London') : null,
      shift_id: row.shift_id,
      shift_name: row.shift_name,
      author_id: row.author_id,
      author_name: row.author_name,
      type: row.type,
      narrative: row.narrative,
      time_of_event: new Date(row.time_of_event).toISOString(),
      version: Number(row.version),
      is_hidden_from_report: Boolean(row.is_hidden_from_report),
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
      attachments: attachmentsMap[row.id] || [],
    }));

    // Handovers on target date
    const handoverData: any[] = await prisma.$queryRawUnsafe(
      `SELECT ho.*,
              b.name AS branch_name,
              b.timezone AS branch_timezone,
              u1.name AS offgoing_guard_name,
              u2.name AS incoming_guard_name,
              u3.name AS acknowledged_by_name,
              s.name AS shift_name
       FROM occurrence_handovers ho
       JOIN branches b ON b.id = ho.branch_id
       JOIN users u1 ON u1.id = ho.offgoing_guard_id
       LEFT JOIN users u2 ON u2.id = ho.incoming_guard_id
       LEFT JOIN users u3 ON u3.id = ho.acknowledged_by
       LEFT JOIN shifts s ON s.id = ho.shift_id
       WHERE ho.branch_id = ? AND DATE(ho.created_at) = ?
       ORDER BY ho.created_at ASC`,
      branchId,
      targetDate
    );

    const handovers: OccurrenceHandover[] = handoverData.map((r) => this.mapHandoverRow(r));

    // Type counts
    const typeCounts: Record<string, number> = {};
    for (const e of entries) {
      typeCounts[e.type] = (typeCounts[e.type] || 0) + 1;
    }

    const pdfBuffer = await generateDailyOccurrenceReportPdf({
      branchName: branch.name,
      branchAddress: branch.address || undefined,
      reportDate: targetDate,
      generatedAt: new Date().toUTCString(),
      entries,
      handovers,
      typeCounts,
    });

    const safeBranchName = branch.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `DOB-Report-${safeBranchName}-${targetDate}.pdf`;

    return { pdfBuffer, filename };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 4. MANAGER SETTINGS: ENTRY TYPES & HANDOVER TEMPLATES
  // ──────────────────────────────────────────────────────────────────────────

  async listEntryTypes(): Promise<OccurrenceEntryType[]> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_entry_types ORDER BY sort_order ASC, label ASC`
    );
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      label: r.label,
      description: r.description,
      is_active: Boolean(r.is_active),
      sort_order: Number(r.sort_order),
      created_at: new Date(r.created_at).toISOString(),
      updated_at: new Date(r.updated_at).toISOString(),
    }));
  }

  async createEntryType(user: { role: string }, input: CreateEntryTypeInput): Promise<OccurrenceEntryType> {
    if (user.role !== 'admin' && user.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can configure entry types', 403);
    }

    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM occurrence_entry_types WHERE \`key\` = ?`,
      input.key
    );
    if (existing.length > 0) {
      throw new AppError('DUPLICATE_KEY', `Entry type with key "${input.key}" already exists`, 409);
    }

    const id = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO occurrence_entry_types (id, \`key\`, label, description, is_active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, TRUE, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      id,
      input.key,
      input.label,
      input.description || null,
      input.sort_order || 0
    );

    const types = await this.listEntryTypes();
    return types.find((t) => t.id === id)!;
  }

  async updateEntryType(user: { role: string }, id: string, input: UpdateEntryTypeInput): Promise<OccurrenceEntryType> {
    if (user.role !== 'admin' && user.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can configure entry types', 403);
    }

    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_entry_types WHERE id = ?`,
      id
    );
    if (existing.length === 0) {
      throw new AppError('NOT_FOUND', 'Entry type not found', 404);
    }

    const current = existing[0];
    const label = input.label !== undefined ? input.label : current.label;
    const description = input.description !== undefined ? input.description : current.description;
    const isActive = input.is_active !== undefined ? input.is_active : current.is_active;
    const sortOrder = input.sort_order !== undefined ? input.sort_order : current.sort_order;

    await prisma.$executeRawUnsafe(
      `UPDATE occurrence_entry_types
       SET label = ?, description = ?, is_active = ?, sort_order = ?, updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      label,
      description,
      isActive,
      sortOrder,
      id
    );

    const types = await this.listEntryTypes();
    return types.find((t) => t.id === id)!;
  }

  async listHandoverTemplates(): Promise<OccurrenceHandoverTemplate[]> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_handover_templates ORDER BY sort_order ASC, title ASC`
    );
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      is_required: Boolean(r.is_required),
      is_active: Boolean(r.is_active),
      sort_order: Number(r.sort_order),
      created_at: new Date(r.created_at).toISOString(),
      updated_at: new Date(r.updated_at).toISOString(),
    }));
  }

  async createHandoverTemplate(user: { role: string }, input: CreateHandoverTemplateInput): Promise<OccurrenceHandoverTemplate> {
    if (user.role !== 'admin' && user.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can configure checklist templates', 403);
    }

    const id = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO occurrence_handover_templates (id, title, description, is_required, is_active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, TRUE, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      id,
      input.title,
      input.description || null,
      input.is_required !== undefined ? input.is_required : true,
      input.sort_order || 0
    );

    const templates = await this.listHandoverTemplates();
    return templates.find((t) => t.id === id)!;
  }

  async updateHandoverTemplate(user: { role: string }, id: string, input: UpdateHandoverTemplateInput): Promise<OccurrenceHandoverTemplate> {
    if (user.role !== 'admin' && user.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can configure checklist templates', 403);
    }

    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM occurrence_handover_templates WHERE id = ?`,
      id
    );
    if (existing.length === 0) {
      throw new AppError('NOT_FOUND', 'Handover template item not found', 404);
    }

    const current = existing[0];
    const title = input.title !== undefined ? input.title : current.title;
    const description = input.description !== undefined ? input.description : current.description;
    const isRequired = input.is_required !== undefined ? input.is_required : current.is_required;
    const isActive = input.is_active !== undefined ? input.is_active : current.is_active;
    const sortOrder = input.sort_order !== undefined ? input.sort_order : current.sort_order;

    await prisma.$executeRawUnsafe(
      `UPDATE occurrence_handover_templates
       SET title = ?, description = ?, is_required = ?, is_active = ?, sort_order = ?, updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      title,
      description,
      isRequired,
      isActive,
      sortOrder,
      id
    );

    const templates = await this.listHandoverTemplates();
    return templates.find((t) => t.id === id)!;
  }

  async deleteHandoverTemplate(user: { role: string }, id: string): Promise<void> {
    if (user.role !== 'admin' && user.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can delete checklist templates', 403);
    }
    await prisma.$executeRawUnsafe(`DELETE FROM occurrence_handover_templates WHERE id = ?`, id);
  }

  async getOccurrenceConfig(): Promise<OccurrenceConfig> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT setting_value FROM occurrence_settings WHERE setting_key = 'handover_ack_timeout_minutes'`
    );
    const timeout = rows.length > 0 ? parseInt(rows[0].setting_value, 10) : 60;
    return {
      handover_ack_timeout_minutes: isNaN(timeout) ? 60 : timeout,
    };
  }

  async updateOccurrenceConfig(user: { role: string }, config: OccurrenceConfig): Promise<OccurrenceConfig> {
    if (user.role !== 'admin' && user.role !== 'manager') {
      throw new AppError('FORBIDDEN', 'Only managers can update occurrence book settings', 403);
    }

    await prisma.$executeRawUnsafe(
      `INSERT INTO occurrence_settings (setting_key, setting_value, description)
       VALUES ('handover_ack_timeout_minutes', ?, 'Default time in minutes for incoming guard to acknowledge shift handover')
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = UTC_TIMESTAMP()`,
      String(config.handover_ack_timeout_minutes)
    );

    return this.getOccurrenceConfig();
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private Helper
  // ──────────────────────────────────────────────────────────────────────────

  private mapHandoverRow(row: any): OccurrenceHandover {
    let checklist = [];
    try {
      checklist = typeof row.checklist === 'string' ? JSON.parse(row.checklist) : row.checklist;
    } catch {
      checklist = [];
    }

    let outstandingActions = [];
    try {
      outstandingActions =
        typeof row.outstanding_actions === 'string'
          ? JSON.parse(row.outstanding_actions)
          : row.outstanding_actions;
    } catch {
      outstandingActions = [];
    }

    return {
      id: row.id,
      handover_number: row.handover_number,
      branch_id: row.branch_id,
      branch_name: row.branch_name,
      branchTimeZone: row.branch_timezone ? resolveTimeZone(row.branch_timezone, 'Europe/London') : null,
      shift_id: row.shift_id,
      shift_name: row.shift_name,
      offgoing_guard_id: row.offgoing_guard_id,
      offgoing_guard_name: row.offgoing_guard_name,
      incoming_guard_id: row.incoming_guard_id,
      incoming_guard_name: row.incoming_guard_name,
      status: row.status,
      notes: row.notes,
      checklist,
      outstanding_actions: outstandingDataParse(outstandingActions),
      ack_deadline_minutes: Number(row.ack_deadline_minutes),
      ack_deadline_at: new Date(row.ack_deadline_at).toISOString(),
      acknowledged_at: row.acknowledged_at ? new Date(row.acknowledged_at).toISOString() : null,
      acknowledged_by: row.acknowledged_by || null,
      acknowledged_by_name: row.acknowledged_by_name || null,
      acknowledgment_notes: row.acknowledgment_notes || null,
      alert_created: Boolean(row.alert_created),
      request_id: row.request_id || null,
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
    };
  }
}

function outstandingDataParse(actions: any[]): any[] {
  return (actions || []).map((a, i) => ({
    id: a.id || `act-${i + 1}`,
    description: a.description || '',
    priority: a.priority || 'medium',
    status: a.status || 'open',
    notes: a.notes || undefined,
  }));
}

export const occurrenceBookService = new OccurrenceBookService();
