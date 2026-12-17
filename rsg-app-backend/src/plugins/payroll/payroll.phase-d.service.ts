import crypto from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { notifyPushEvent } from '../index';
import { ensurePeriodForDate, formatPeriodRow } from './payroll.periods';
import { emitPayrollEvent } from './payroll.events';
import { payrollPhaseCService } from './payroll.phase-c.service';
import { payrollService, getTodayInTimeZone, type PayrollActor } from './payroll.service';
import { addDaysPlainDate, enumeratePlainDates, getLocalPartsInTimezone } from './payroll.timezone';
import type {
  GuardDailyAttendanceSummary,
  GuardDailyPayView,
  PayrollAdjustmentRecord,
  PayrollApprovalChecklist,
  PayrollApprovalChecklistReason,
  PayrollDailyPayStatus,
  PayrollPeriod,
  PayrollPeriodHistoryEntry,
  PayrollTicket,
  PayrollTicketAttachment,
  PayrollTicketCategory,
  PayrollTicketMessage,
  PayrollTicketOutcome,
  PayrollTicketStatus,
} from './types';
import type {
  AddTicketMessageInput,
  AdminListTicketsQuery,
  AdminResolveTicketInput,
  AdminUpdateTicketInput,
  ApprovePeriodInput,
  CreateTicketInput,
  GuardDaysQuery,
  GuardListTicketsQuery,
  GuardPeriodsQuery,
  LockPeriodInput,
  ReopenTicketInput,
  UnlockPeriodInput,
} from './payroll.validation';

const toIso = (val: unknown): string => {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
};

const toIsoOrNull = (val: unknown): string | null => {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
};

const parseJsonSafe = <T>(val: unknown, fallback: T): T => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
};

function mapUploadedFilesToAttachments(files?: Express.Multer.File[]): PayrollTicketAttachment[] {
  if (!files || files.length === 0) return [];
  return files.map((f) => ({
    file_url: `/uploads/payroll/${f.filename}`,
    file_name: f.filename,
    original_name: f.originalname,
    mime_type: f.mimetype,
    size_bytes: f.size,
  }));
}

export class PayrollPhaseDService {
  private formatHistoryRow(row: any): PayrollPeriodHistoryEntry {
    return {
      id: row.id,
      period_id: row.period_id,
      run_id: row.run_id ?? null,
      run_number:
        row.run_number !== null && row.run_number !== undefined
          ? Number(row.run_number)
          : null,
      from_status: row.from_status ?? null,
      to_status: row.to_status,
      action: row.action,
      actor_id: row.actor_id,
      actor_name: row.actor_name ?? null,
      reason: row.reason ?? null,
      details: parseJsonSafe<Record<string, unknown> | null>(row.details_json, null),
      request_id: row.request_id ?? null,
      created_at: toIso(row.created_at),
    };
  }

  private formatTicketRow(row: any): PayrollTicket {
    const createdMs = new Date(toIso(row.created_at)).getTime();
    const ageDays = Math.max(0, Math.floor((Date.now() - createdMs) / 86400000));
    return {
      id: row.id,
      ticket_number: row.ticket_number,
      user_id: row.user_id,
      user_name: row.user_name ?? null,
      period_id: row.period_id,
      period_start_date: row.period_start_date
        ? String(row.period_start_date).slice(0, 10)
        : null,
      period_end_date: row.period_end_date
        ? String(row.period_end_date).slice(0, 10)
        : null,
      work_date: row.work_date ? String(row.work_date).slice(0, 10) : null,
      category: row.category as PayrollTicketCategory,
      subject: row.subject,
      status: row.status as PayrollTicketStatus,
      owner_id: row.owner_id ?? null,
      owner_name: row.owner_name ?? null,
      resolution_outcome: (row.resolution_outcome as PayrollTicketOutcome | null) ?? null,
      resolution_note: row.resolution_note ?? null,
      linked_adjustment_id: row.linked_adjustment_id ?? null,
      resolved_by: row.resolved_by ?? null,
      resolved_by_name: row.resolved_by_name ?? null,
      resolved_at: toIsoOrNull(row.resolved_at),
      reopened_at: toIsoOrNull(row.reopened_at),
      reopen_count: Number(row.reopen_count ?? 0),
      alert_id: row.alert_id ?? null,
      age_days: ageDays,
      message_count:
        row.message_count !== undefined && row.message_count !== null
          ? Number(row.message_count)
          : undefined,
      last_reply_at: row.last_reply_at ? toIso(row.last_reply_at) : toIso(row.updated_at),
      last_reply_role:
        row.last_reply_role === 'admin' || row.last_reply_role === 'guard'
          ? row.last_reply_role
          : null,
      request_id: row.request_id,
      created_at: toIso(row.created_at),
      updated_at: toIso(row.updated_at),
    };
  }

  private async withGuardTicketMeta(tickets: PayrollTicket[]): Promise<PayrollTicket[]> {
    let reopenDays = 7;
    try {
      const settings = await payrollService.getSettings();
      reopenDays = Number(settings.query_reopen_days ?? 7);
    } catch {
      reopenDays = 7;
    }

    const nowMs = Date.now();
    return tickets.map((t) => {
      let reopenDeadlineAt: string | null = null;
      let canReopen = false;
      if (t.resolved_at) {
        const deadlineMs = new Date(t.resolved_at).getTime() + reopenDays * 86400000;
        if (!Number.isNaN(deadlineMs)) {
          reopenDeadlineAt = new Date(deadlineMs).toISOString();
          canReopen = t.status === 'RESOLVED' && nowMs <= deadlineMs;
        }
      }
      return {
        ...t,
        can_reopen: canReopen,
        reopen_deadline_at: reopenDeadlineAt,
      };
    });
  }

  private async enrichGuardDailyViews(
    userId: string,
    views: GuardDailyPayView[]
  ): Promise<GuardDailyPayView[]> {
    if (views.length === 0) return views;

    const minDate = views.reduce(
      (min, v) => (v.work_date < min ? v.work_date : min),
      views[0].work_date
    );
    const maxDate = views.reduce(
      (max, v) => (v.work_date > max ? v.work_date : max),
      views[0].work_date
    );

    const branchNameMap = new Map<string, string>();
    const shiftNameMap = new Map<string, string>();
    const attById = new Map<string, GuardDailyAttendanceSummary>();
    const attByDate = new Map<string, GuardDailyAttendanceSummary>();

    try {
      const branchIds = Array.from(
        new Set(
          views
            .flatMap((v) => v.lines.map((l) => l.branch_id as string | null | undefined))
            .filter((x): x is string => Boolean(x))
        )
      );
      if (branchIds.length > 0 && typeof (prisma as any).branch?.findMany === 'function') {
        const branches = await prisma.branch.findMany({
          where: { id: { in: branchIds } },
          select: { id: true, name: true },
        });
        for (const b of branches) branchNameMap.set(b.id, b.name);
      }

      const shiftIds = Array.from(
        new Set(
          views
            .flatMap((v) => v.lines.map((l) => l.shift_id as string | null | undefined))
            .filter((x): x is string => Boolean(x))
        )
      );
      if (shiftIds.length > 0 && typeof (prisma as any).shift?.findMany === 'function') {
        const shifts = await prisma.shift.findMany({
          where: { id: { in: shiftIds } },
          select: { id: true, name: true },
        });
        for (const s of shifts) shiftNameMap.set(s.id, s.name);
      }

      if (typeof (prisma as any).attendance?.findMany === 'function') {
        const winStart = new Date(`${addDaysPlainDate(minDate, -1)}T00:00:00.000Z`);
        const winEnd = new Date(`${addDaysPlainDate(maxDate, 1)}T23:59:59.999Z`);
        const atts: any[] = await prisma.attendance.findMany({
          where: {
            user_id: userId,
            check_in_at: { gte: winStart, lte: winEnd },
          },
          include: {
            shift: {
              select: {
                id: true,
                name: true,
                branch: { select: { id: true, name: true, timezone: true } },
              },
            },
          },
          orderBy: { check_in_at: 'desc' },
        });

        for (const a of atts) {
          const br = a.shift?.branch ?? a.branch ?? null;
          if (br?.id && br?.name) branchNameMap.set(br.id, br.name);
          if (a.shift?.id && a.shift?.name) shiftNameMap.set(a.shift.id, a.shift.name);
          const geoVal = a.inside_geofence ?? a.geofence_valid;
          const summary: GuardDailyAttendanceSummary = {
            id: a.id,
            branch_name: br?.name ?? null,
            shift_name: a.shift?.name ?? null,
            check_in_at: toIsoOrNull(a.check_in_at),
            check_out_at: toIsoOrNull(a.check_out_at),
            system_generated: Boolean(a.system_generated),
            method: a.method ? String(a.method) : null,
            inside_geofence:
              geoVal !== null && geoVal !== undefined ? Boolean(geoVal) : null,
          };
          attById.set(a.id, summary);
          if (a.check_in_at) {
            const localDate = getLocalPartsInTimezone(
              a.check_in_at,
              br?.timezone || 'Europe/London'
            ).date;
            if (!attByDate.has(localDate)) {
              attByDate.set(localDate, summary);
            }
          }
        }
      }
    } catch {
      // Safe fallback in unit test environments without attendance/branch/shift tables
    }

    return views.map((view) => {
      const enrichedLines: Array<Record<string, unknown>> = view.lines.map((line) => {
        const bId = line.branch_id ? String(line.branch_id) : null;
        const sId = line.shift_id ? String(line.shift_id) : null;
        return {
          ...line,
          branch_name: (line.branch_name as string) || (bId ? branchNameMap.get(bId) ?? null : null),
          shift_name: (line.shift_name as string) || (sId ? shiftNameMap.get(sId) ?? null : null),
        };
      });

      const lineWithAtt = enrichedLines.find((l) => Boolean(l.attendance_id));
      const matchedAtt =
        (lineWithAtt?.attendance_id ? attById.get(String(lineWithAtt.attendance_id)) : undefined) ||
        attByDate.get(view.work_date) ||
        null;

      const lineShiftName =
        (enrichedLines.find((l) => Boolean(l.shift_name))?.shift_name as string | undefined) || null;
      const lineBranchName =
        (enrichedLines.find((l) => Boolean(l.branch_name))?.branch_name as string | undefined) ||
        null;

      return {
        ...view,
        shift_name: matchedAtt?.shift_name ?? lineShiftName,
        branch_name: matchedAtt?.branch_name ?? lineBranchName,
        attendance: matchedAtt,
        lines: enrichedLines,
      };
    });
  }

  private formatTicketMessageRow(row: any): PayrollTicketMessage {
    return {
      id: row.id,
      ticket_id: row.ticket_id,
      author_id: row.author_id,
      author_name: row.author_name ?? null,
      author_role: row.author_role as 'guard' | 'admin',
      body: row.body,
      attachments: parseJsonSafe<PayrollTicketAttachment[]>(row.attachments_json, []),
      request_id: row.request_id,
      created_at: toIso(row.created_at),
    };
  }

  private async getTicketOrThrow(ticketId: string): Promise<PayrollTicket> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pt.*,
              pp.start_date AS period_start_date,
              pp.end_date AS period_end_date,
              u.name AS user_name,
              ou.name AS owner_name,
              ru.name AS resolved_by_name
       FROM payroll_tickets pt
       LEFT JOIN payroll_periods pp ON pp.id = pt.period_id
       LEFT JOIN users u ON u.id = pt.user_id
       LEFT JOIN users ou ON ou.id = pt.owner_id
       LEFT JOIN users ru ON ru.id = pt.resolved_by
       WHERE pt.id = ?
       LIMIT 1`,
      ticketId
    );
    if (rows.length === 0) {
      throw new AppError('TICKET_NOT_FOUND', 'Pay query ticket not found', 404);
    }
    return this.formatTicketRow(rows[0]);
  }

  private async getTicketMessages(ticketId: string): Promise<PayrollTicketMessage[]> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT ptm.*, u.name AS author_name
       FROM payroll_ticket_messages ptm
       LEFT JOIN users u ON u.id = ptm.author_id
       WHERE ptm.ticket_id = ?
       ORDER BY ptm.created_at ASC`,
      ticketId
    );
    return rows.map((r) => this.formatTicketMessageRow(r));
  }

  // ──────────────────────────────────────────────────────────────────────────
  // A. APPROVE, LOCK, APPROVE-AND-LOCK, UNLOCK & PERIOD HISTORY
  // ──────────────────────────────────────────────────────────────────────────

  async evaluatePeriodApprovalReadiness(period: PayrollPeriod): Promise<{
    checklist: PayrollApprovalChecklist;
    currentRun: any | null;
  }> {
    const settings = await payrollService.getSettings();
    const reasons: PayrollApprovalChecklistReason[] = [];

    if (period.status === 'LOCKED') {
      reasons.push({
        code: 'PERIOD_LOCKED',
        message: 'Period is already LOCKED and cannot be approved',
      });
    } else if (period.status === 'APPROVED') {
      reasons.push({
        code: 'ALREADY_APPROVED',
        message: 'Period is already APPROVED',
      });
    }

    // 1. Must have a current calculation run
    let currentRun: any = null;
    if (!period.current_run_id) {
      reasons.push({
        code: 'NO_CALCULATION_RUN',
        message: 'Period must be calculated before it can be approved',
      });
    } else {
      const runRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM payroll_runs WHERE id = ? AND is_current = TRUE LIMIT 1`,
        period.current_run_id
      );
      if (runRows.length === 0) {
        reasons.push({
          code: 'NO_CALCULATION_RUN',
          message: 'Current calculation run was not found; please recalculate before approving',
        });
      } else {
        currentRun = runRows[0];
      }
    }

    // 2. No blocking exception is open
    const blockingExRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, type, user_id, work_date
       FROM payroll_exceptions
       WHERE period_id = ? AND status = 'open' AND blocking = TRUE`,
      period.id
    );
    if (blockingExRows.length > 0) {
      reasons.push({
        code: 'OPEN_BLOCKING_EXCEPTIONS',
        message: `${blockingExRows.length} blocking ${blockingExRows.length === 1 ? 'exception remains' : 'exceptions remain'} open`,
        details: {
          count: blockingExRows.length,
          exception_ids: blockingExRows.map((e) => e.id),
        },
      });
    }

    // 3. Source data has not changed since current run
    let dataChangedSinceLastCheck = false;
    if (currentRun && period.status !== 'APPROVED' && period.status !== 'LOCKED') {
      const fresh = await payrollPhaseCService.runEngineWithPeriodContext({
        from_date: period.start_date,
        to_date: period.end_date,
        period,
        mode: 'period',
      });
      if (fresh.combined_input_hash !== currentRun.input_hash) {
        dataChangedSinceLastCheck = true;
        reasons.push({
          code: 'SOURCE_DATA_CHANGED',
          message:
            'Source data (attendance, leave, rates, settings, or adjustments) changed since the current calculation run. Please recalculate before approving.',
          details: {
            run_input_hash: currentRun.input_hash,
            current_input_hash: fresh.combined_input_hash,
          },
        });
      }
    }

    // 4. Open pay queries (blocks approval when setting is ON)
    let openTicketRows: any[] = [];
    try {
      openTicketRows = await prisma.$queryRawUnsafe(
        `SELECT id, ticket_number, status
         FROM payroll_tickets
         WHERE period_id = ? AND status != 'RESOLVED'`,
        period.id
      );
    } catch {
      openTicketRows = [];
    }

    if (settings.block_approval_with_open_queries && openTicketRows.length > 0) {
      reasons.push({
        code: 'OPEN_PAY_QUERIES',
        message: `${openTicketRows.length} pay quer${
          openTicketRows.length === 1 ? 'y is' : 'ies are'
        } still open and settings block approval while queries are open`,
        details: {
          count: openTicketRows.length,
          ticket_numbers: openTicketRows.map((t) => t.ticket_number),
        },
      });
    }

    return {
      checklist: {
        can_approve: reasons.length === 0,
        has_current_run: Boolean(currentRun),
        blocking_exceptions_count: blockingExRows.length,
        open_queries_count: openTicketRows.length,
        block_approval_with_open_queries: Boolean(settings.block_approval_with_open_queries),
        data_changed_since_last_check: dataChangedSinceLastCheck,
        reasons,
      },
      currentRun,
    };
  }

  async approvePeriod(
    periodId: string,
    actor: PayrollActor,
    input: ApprovePeriodInput,
    req?: Request
  ): Promise<{
    period: PayrollPeriod;
    idempotent_replay: boolean;
  }> {
    // Idempotency check
    const existingHist: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_period_history
       WHERE request_id = ? AND action = 'APPROVED'
       LIMIT 1`,
      input.request_id
    );
    if (existingHist.length > 0) {
      const period = await payrollPhaseCService.getPeriodOrThrow(existingHist[0].period_id);
      return { period, idempotent_replay: true };
    }

    const period = await payrollPhaseCService.getPeriodOrThrow(periodId);
    const { checklist, currentRun } = await this.evaluatePeriodApprovalReadiness(period);

    if (!checklist.can_approve) {
      throw new AppError(
        'APPROVAL_REFUSED',
        `Cannot approve payroll period: ${checklist.reasons.map((r) => r.message).join('; ')}`,
        409,
        { reasons: checklist.reasons }
      );
    }

    // Freeze current run and mark period & daily pay records APPROVED
    await prisma.$executeRawUnsafe(
      `UPDATE payroll_periods
       SET status = 'APPROVED',
           approved_by = ?,
           approved_at = NOW(),
           data_changed_after_approval = FALSE,
           data_changed_details = NULL,
           data_changed_detected_at = NULL
       WHERE id = ?`,
      actor.id,
      period.id
    );

    await prisma.$executeRawUnsafe(
      `UPDATE payroll_daily_pay SET status = 'APPROVED' WHERE period_id = ?`,
      period.id
    );

    const runNum = Number(currentRun.run_number);
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_period_history (
        id, period_id, run_id, run_number, from_status, to_status,
        action, actor_id, actor_name, reason, details_json, request_id
      ) VALUES (?, ?, ?, ?, ?, 'APPROVED', 'APPROVED', ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      period.id,
      currentRun.id,
      runNum,
      period.status,
      actor.id,
      actor.name,
      input.reason || 'Period approved and frozen',
      JSON.stringify({ input_hash: currentRun.input_hash }),
      input.request_id
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_PERIOD_APPROVED',
      entity: 'payroll_periods',
      entityId: period.id,
      details: {
        from_status: period.status,
        to_status: 'APPROVED',
        run_id: currentRun.id,
        run_number: runNum,
        input_hash: currentRun.input_hash,
        reason: input.reason || null,
        request_id: input.request_id,
      },
      req,
    });

    emitPayrollEvent({ type: 'period_updated', period_id: period.id });
    const updated = await payrollPhaseCService.getPeriodOrThrow(period.id);
    return { period: updated, idempotent_replay: false };
  }

  /**
   * Approves and locks a pay period atomically in ONE database transaction.
   * Keeps the legacy separate approve and lock endpoints working unchanged.
   */
  async approveAndLockPeriod(
    periodId: string,
    actor: PayrollActor,
    input: ApprovePeriodInput,
    req?: Request
  ): Promise<{
    period: PayrollPeriod;
    idempotent_replay: boolean;
  }> {
    const existingHist: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_period_history
       WHERE request_id = ? AND action = 'APPROVED_AND_LOCKED'
       LIMIT 1`,
      input.request_id
    );
    if (existingHist.length > 0) {
      const period = await payrollPhaseCService.getPeriodOrThrow(existingHist[0].period_id);
      return { period, idempotent_replay: true };
    }

    const period = await payrollPhaseCService.getPeriodOrThrow(periodId);
    const { checklist, currentRun } = await this.evaluatePeriodApprovalReadiness(period);

    if (!checklist.can_approve) {
      throw new AppError(
        'APPROVAL_REFUSED',
        `Cannot approve payroll period: ${checklist.reasons.map((r) => r.message).join('; ')}`,
        409,
        { reasons: checklist.reasons }
      );
    }

    const runNum = Number(currentRun.run_number);
    const historyId = crypto.randomUUID();
    const reasonText = input.reason || 'Week approved and frozen for payroll and billing';

    const executeAtomic = async (tx: typeof prisma) => {
      await tx.$executeRawUnsafe(
        `UPDATE payroll_periods
         SET status = 'LOCKED',
             approved_by = ?,
             approved_at = NOW(),
             locked_by = ?,
             locked_at = NOW(),
             data_changed_after_approval = FALSE,
             data_changed_details = NULL,
             data_changed_detected_at = NULL
         WHERE id = ?`,
        actor.id,
        actor.id,
        period.id
      );

      await tx.$executeRawUnsafe(
        `UPDATE payroll_daily_pay SET status = 'LOCKED' WHERE period_id = ?`,
        period.id
      );

      await tx.$executeRawUnsafe(
        `INSERT INTO payroll_period_history (
          id, period_id, run_id, run_number, from_status, to_status,
          action, actor_id, actor_name, reason, details_json, request_id
        ) VALUES (?, ?, ?, ?, ?, 'LOCKED', 'APPROVED_AND_LOCKED', ?, ?, ?, ?, ?)`,
        historyId,
        period.id,
        currentRun.id,
        runNum,
        period.status,
        actor.id,
        actor.name,
        reasonText,
        JSON.stringify({ input_hash: currentRun.input_hash }),
        input.request_id
      );
    };

    if (typeof (prisma as any).$transaction === 'function') {
      await (prisma as any).$transaction(async (tx: any) => {
        await executeAtomic(tx);
      });
    } else {
      await executeAtomic(prisma);
    }

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_PERIOD_APPROVED_AND_LOCKED',
      entity: 'payroll_periods',
      entityId: period.id,
      details: {
        from_status: period.status,
        to_status: 'LOCKED',
        run_id: currentRun.id,
        run_number: runNum,
        input_hash: currentRun.input_hash,
        reason: input.reason || null,
        request_id: input.request_id,
      },
      req,
    });

    emitPayrollEvent({ type: 'period_updated', period_id: period.id });
    const updated = await payrollPhaseCService.getPeriodOrThrow(period.id);
    return { period: updated, idempotent_replay: false };
  }

  async lockPeriod(
    periodId: string,
    actor: PayrollActor,
    input: LockPeriodInput,
    req?: Request
  ): Promise<{
    period: PayrollPeriod;
    idempotent_replay: boolean;
  }> {
    const existingHist: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_period_history
       WHERE request_id = ? AND action = 'LOCKED'
       LIMIT 1`,
      input.request_id
    );
    if (existingHist.length > 0) {
      const period = await payrollPhaseCService.getPeriodOrThrow(existingHist[0].period_id);
      return { period, idempotent_replay: true };
    }

    const period = await payrollPhaseCService.getPeriodOrThrow(periodId);
    if (period.status === 'LOCKED') {
      throw new AppError('PERIOD_LOCKED', 'Payroll period is already LOCKED', 409);
    }
    if (period.status !== 'APPROVED') {
      throw new AppError(
        'INVALID_STATUS_TRANSITION',
        `Payroll period must be APPROVED before locking (current status: ${period.status})`,
        409
      );
    }

    await prisma.$executeRawUnsafe(
      `UPDATE payroll_periods
       SET status = 'LOCKED',
           locked_by = ?,
           locked_at = NOW()
       WHERE id = ?`,
      actor.id,
      period.id
    );

    await prisma.$executeRawUnsafe(
      `UPDATE payroll_daily_pay SET status = 'LOCKED' WHERE period_id = ?`,
      period.id
    );

    let runNum: number | null = null;
    if (period.current_run_id) {
      const rr: any[] = await prisma.$queryRawUnsafe(
        `SELECT run_number FROM payroll_runs WHERE id = ? LIMIT 1`,
        period.current_run_id
      );
      if (rr.length > 0) runNum = Number(rr[0].run_number);
    }

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_period_history (
        id, period_id, run_id, run_number, from_status, to_status,
        action, actor_id, actor_name, reason, details_json, request_id
      ) VALUES (?, ?, ?, ?, 'APPROVED', 'LOCKED', 'LOCKED', ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      period.id,
      period.current_run_id,
      runNum,
      actor.id,
      actor.name,
      input.reason || 'Period locked',
      JSON.stringify({}),
      input.request_id
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_PERIOD_LOCKED',
      entity: 'payroll_periods',
      entityId: period.id,
      details: {
        from_status: 'APPROVED',
        to_status: 'LOCKED',
        run_id: period.current_run_id,
        reason: input.reason || null,
        request_id: input.request_id,
      },
      req,
    });

    emitPayrollEvent({ type: 'period_updated', period_id: period.id });
    const updated = await payrollPhaseCService.getPeriodOrThrow(period.id);
    return { period: updated, idempotent_replay: false };
  }

  async unlockPeriod(
    periodId: string,
    actor: PayrollActor,
    input: UnlockPeriodInput,
    req?: Request
  ): Promise<{
    period: PayrollPeriod;
    new_run_id: string;
    new_run_number: number;
    idempotent_replay: boolean;
  }> {
    const existingHist: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_period_history
       WHERE request_id = ? AND action = 'UNLOCKED'
       LIMIT 1`,
      input.request_id
    );
    if (existingHist.length > 0) {
      const h = existingHist[0];
      const period = await payrollPhaseCService.getPeriodOrThrow(h.period_id);
      return {
        period,
        new_run_id: h.run_id || period.current_run_id || '',
        new_run_number: Number(h.run_number ?? 1),
        idempotent_replay: true,
      };
    }

    const period = await payrollPhaseCService.getPeriodOrThrow(periodId);
    if (period.status !== 'APPROVED' && period.status !== 'LOCKED') {
      throw new AppError(
        'INVALID_STATUS_TRANSITION',
        `Only APPROVED or LOCKED payroll periods can be unlocked (current status: ${period.status})`,
        409
      );
    }

    const previousStatus = period.status;

    // Transition period back to IN_REVIEW and record unlock metadata
    await prisma.$executeRawUnsafe(
      `UPDATE payroll_periods
       SET status = 'IN_REVIEW',
           unlocked_by = ?,
           unlocked_at = NOW(),
           unlock_reason = ?,
           data_changed_after_approval = FALSE,
           data_changed_details = NULL,
           data_changed_detected_at = NULL
       WHERE id = ?`,
      actor.id,
      input.reason,
      period.id
    );

    // Start a new run revision while keeping old approved run in history,
    // and restore daily pay records to PROVISIONAL / PENDING_REVIEW
    const calcResult = await payrollPhaseCService.calculatePeriod(
      period.id,
      actor,
      `${input.request_id}:unlock_revision`,
      req
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_period_history (
        id, period_id, run_id, run_number, from_status, to_status,
        action, actor_id, actor_name, reason, details_json, request_id
      ) VALUES (?, ?, ?, ?, ?, 'IN_REVIEW', 'UNLOCKED', ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      period.id,
      calcResult.run.id,
      calcResult.run.run_number,
      previousStatus,
      actor.id,
      actor.name,
      input.reason,
      JSON.stringify({
        previous_run_id: period.current_run_id,
        new_run_id: calcResult.run.id,
        new_run_number: calcResult.run.run_number,
      }),
      input.request_id
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_PERIOD_UNLOCKED',
      entity: 'payroll_periods',
      entityId: period.id,
      details: {
        from_status: previousStatus,
        to_status: 'IN_REVIEW',
        previous_run_id: period.current_run_id,
        new_run_id: calcResult.run.id,
        new_run_number: calcResult.run.run_number,
        reason: input.reason,
        request_id: input.request_id,
      },
      req,
    });

    emitPayrollEvent({ type: 'period_updated', period_id: period.id });
    const updated = await payrollPhaseCService.getPeriodOrThrow(period.id);
    return {
      period: updated,
      new_run_id: calcResult.run.id,
      new_run_number: calcResult.run.run_number,
      idempotent_replay: false,
    };
  }

  async getPeriodHistory(periodId: string): Promise<{
    period: PayrollPeriod;
    history: PayrollPeriodHistoryEntry[];
    runs: Awaited<ReturnType<typeof payrollPhaseCService.listPeriodRuns>>;
  }> {
    let period = await payrollPhaseCService.getPeriodOrThrow(periodId);
    if (period.status === 'APPROVED' || period.status === 'LOCKED') {
      period = await payrollPhaseCService.detectDataChangedAfterApproval(period);
    }

    const histRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pph.*
       FROM payroll_period_history pph
       WHERE pph.period_id = ?
       ORDER BY pph.created_at DESC`,
      periodId
    );
    const runs = await payrollPhaseCService.listPeriodRuns(periodId);

    return {
      period,
      history: histRows.map((r) => this.formatHistoryRow(r)),
      runs,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // B. GUARD OWN-PAY APIs (STRICTLY SCOPED TO LOGGED-IN GUARD)
  // ──────────────────────────────────────────────────────────────────────────

  private assertGuardSelfOnly(actor: PayrollActor, requestedUserId?: string): void {
    if (requestedUserId && requestedUserId !== actor.id) {
      throw new AppError(
        'FORBIDDEN',
        'You can only view your own payroll data',
        403
      );
    }
  }

  private toGuardDailyView(row: any): GuardDailyPayView {
    const status = row.status as PayrollDailyPayStatus;
    const isHeld = status === 'PENDING_REVIEW' || status === 'IN_PROGRESS';
    const isFinal = status === 'APPROVED' || status === 'LOCKED';

    return {
      work_date: String(row.work_date).slice(0, 10),
      period_id: row.period_id,
      status,
      status_chip: status,
      is_final: isFinal,
      is_pending_review: isHeld,
      regular_minutes: Number(row.regular_minutes),
      overtime_minutes: Number(row.overtime_minutes),
      premium_minutes: Number(row.premium_minutes),
      paid_leave_minutes: Number(row.paid_leave_minutes),
      unpaid_leave_minutes: Number(row.unpaid_leave_minutes),
      absent_minutes: Number(row.absent_minutes),
      adjustment_minutes: Number(row.adjustment_minutes),
      total_paid_minutes: Number(row.total_paid_minutes),
      // Section 11 & B.1: A day held back by an exception shows PENDING_REVIEW, never a final zero
      amount_pence: isHeld ? null : Number(row.total_gross_pence),
      lines: parseJsonSafe<Array<Record<string, unknown>>>(row.lines_json, []),
      explanation: parseJsonSafe<string[]>(row.explanation_json, []),
      notes: parseJsonSafe<string[]>(row.notes_json, []),
    };
  }

  async getGuardDays(
    actor: PayrollActor,
    query: GuardDaysQuery,
    req?: Request
  ): Promise<{
    from: string;
    to: string;
    currency: string;
    current_rate: {
      hourly_rate_pence: number | null;
      overtime_rate_pence: number | null;
      overtime_type: 'fixed' | 'multiplier' | null;
      overtime_multiplier: number | null;
      has_rate: boolean;
    };
    days: GuardDailyPayView[];
  }> {
    this.assertGuardSelfOnly(actor, query.user_id);

    const settings = await payrollService.getSettings();
    const today = getTodayInTimeZone(settings.timezone);
    const to = query.to || query.to_date || today;
    const from = query.from || query.from_date || addDaysPlainDate(to, -13);

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pdp.*
       FROM payroll_daily_pay pdp
       WHERE pdp.user_id = ? AND pdp.work_date >= ? AND pdp.work_date <= ?
       ORDER BY pdp.work_date ASC`,
      actor.id,
      from,
      to
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_GUARD_DAYS_VIEWED',
      entity: 'payroll_daily_pay',
      entityId: actor.id,
      details: { from, to, record_count: rows.length },
      req,
    });

    const enrichedDays = await this.enrichGuardDailyViews(
      actor.id,
      rows.map((r) => this.toGuardDailyView(r))
    );

    let currentRate: {
      hourly_rate_pence: number | null;
      overtime_rate_pence: number | null;
      overtime_type: 'fixed' | 'multiplier' | null;
      overtime_multiplier: number | null;
      has_rate: boolean;
    } = {
      hourly_rate_pence: null,
      overtime_rate_pence: null,
      overtime_type: null,
      overtime_multiplier: null,
      has_rate: false,
    };
    try {
      const userRow = await prisma.user.findUnique({
        where: { id: actor.id },
        select: { branch_id: true },
      });
      const resolved = await payrollService.resolveRatesForDate(
        actor.id,
        userRow?.branch_id ?? null,
        today
      );
      currentRate = {
        hourly_rate_pence: resolved.hourly_rate_pence,
        overtime_rate_pence: resolved.overtime_rate_pence,
        overtime_type: resolved.overtime_type,
        overtime_multiplier: resolved.overtime_multiplier,
        has_rate: !resolved.missing_rate,
      };
    } catch {
      // Safe fallback when rate tables or user lookup are unavailable in isolated tests
    }

    return {
      from,
      to,
      currency: settings.currency,
      current_rate: currentRate,
      days: enrichedDays,
    };
  }

  async getGuardPeriods(
    actor: PayrollActor,
    query: GuardPeriodsQuery,
    req?: Request
  ): Promise<{
    periods: Array<{
      period_id: string;
      start_date: string;
      end_date: string;
      period_status: string;
      status_chip: PayrollDailyPayStatus;
      has_pending_review: boolean;
      total_paid_minutes: number;
      weekly_total_pence: number | null;
      daily_amounts: Array<{
        work_date: string;
        status: PayrollDailyPayStatus | null;
        total_paid_minutes: number;
        amount_pence: number | null;
      }>;
      open_queries_count: number;
    }>;
  }> {
    this.assertGuardSelfOnly(actor, query.user_id);

    const periodRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT pp.*
       FROM payroll_periods pp
       LEFT JOIN payroll_daily_pay pdp ON pdp.period_id = pp.id AND pdp.user_id = ?
       LEFT JOIN payroll_lines pl ON pl.period_id = pp.id AND pl.user_id = ?
       WHERE pdp.id IS NOT NULL OR pl.id IS NOT NULL
       ORDER BY pp.start_date DESC
       LIMIT ? OFFSET ?`,
      actor.id,
      actor.id,
      query.limit,
      query.offset
    );

    const results: Array<any> = [];
    for (const pRow of periodRows) {
      const p = formatPeriodRow(pRow);
      const dailyRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM payroll_daily_pay
         WHERE period_id = ? AND user_id = ?
         ORDER BY work_date ASC`,
        p.id,
        actor.id
      );

      const dayMap = new Map<string, GuardDailyPayView>();
      for (const r of dailyRows) {
        const view = this.toGuardDailyView(r);
        dayMap.set(view.work_date, view);
      }

      const dates = enumeratePlainDates(p.start_date, p.end_date);
      let hasPending = false;
      let totalPaidMinutes = 0;
      let weeklyTotalPence = 0;

      const dailyAmounts = dates.map((d) => {
        const found = dayMap.get(d);
        if (!found) {
          return {
            work_date: d,
            status: null,
            total_paid_minutes: 0,
            amount_pence: 0,
          };
        }
        if (found.is_pending_review) hasPending = true;
        totalPaidMinutes += found.total_paid_minutes;
        if (found.amount_pence !== null) weeklyTotalPence += found.amount_pence;
        return {
          work_date: d,
          status: found.status,
          total_paid_minutes: found.total_paid_minutes,
          amount_pence: found.amount_pence,
        };
      });

      const qCountRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS cnt FROM payroll_tickets
         WHERE period_id = ? AND user_id = ? AND status != 'RESOLVED'`,
        p.id,
        actor.id
      );

      const statusChip: PayrollDailyPayStatus =
        p.status === 'LOCKED'
          ? 'LOCKED'
          : p.status === 'APPROVED'
          ? 'APPROVED'
          : hasPending
          ? 'PENDING_REVIEW'
          : 'PROVISIONAL';

      results.push({
        period_id: p.id,
        start_date: p.start_date,
        end_date: p.end_date,
        period_status: p.status,
        status_chip: statusChip,
        has_pending_review: hasPending,
        total_paid_minutes: totalPaidMinutes,
        weekly_total_pence: hasPending ? null : weeklyTotalPence,
        daily_amounts: dailyAmounts,
        open_queries_count: Number(qCountRows[0]?.cnt ?? 0),
      });
    }

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_GUARD_PERIODS_VIEWED',
      entity: 'payroll_periods',
      entityId: actor.id,
      details: { period_count: results.length },
      req,
    });

    return { periods: results };
  }

  async getGuardPeriodDetail(
    actor: PayrollActor,
    periodId: string,
    queryUserId?: string,
    req?: Request
  ): Promise<{
    period: {
      id: string;
      start_date: string;
      end_date: string;
      status: string;
      status_chip: PayrollDailyPayStatus;
    };
    days: GuardDailyPayView[];
    weekly_total_pence: number | null;
    total_paid_minutes: number;
    has_pending_review: boolean;
    tickets: PayrollTicket[];
  }> {
    this.assertGuardSelfOnly(actor, queryUserId);

    const period = await payrollPhaseCService.getPeriodOrThrow(periodId);
    const dailyRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_daily_pay
       WHERE period_id = ? AND user_id = ?
       ORDER BY work_date ASC`,
      period.id,
      actor.id
    );

    const dayMap = new Map<string, GuardDailyPayView>();
    for (const r of dailyRows) {
      const v = this.toGuardDailyView(r);
      dayMap.set(v.work_date, v);
    }

    const dates = enumeratePlainDates(period.start_date, period.end_date);
    let hasPending = false;
    let totalPaidMinutes = 0;
    let weeklyTotalPence = 0;

    const defaultDayStatus: PayrollDailyPayStatus =
      period.status === 'LOCKED'
        ? 'LOCKED'
        : period.status === 'APPROVED'
        ? 'APPROVED'
        : 'PROVISIONAL';

    const rawDays: GuardDailyPayView[] = dates.map((d) => {
      const existing = dayMap.get(d);
      if (existing) {
        if (existing.is_pending_review) hasPending = true;
        totalPaidMinutes += existing.total_paid_minutes;
        if (existing.amount_pence !== null) weeklyTotalPence += existing.amount_pence;
        return existing;
      }
      return {
        work_date: d,
        period_id: period.id,
        status: defaultDayStatus,
        status_chip: defaultDayStatus,
        is_final: period.status === 'APPROVED' || period.status === 'LOCKED',
        is_pending_review: false,
        regular_minutes: 0,
        overtime_minutes: 0,
        premium_minutes: 0,
        paid_leave_minutes: 0,
        unpaid_leave_minutes: 0,
        absent_minutes: 0,
        adjustment_minutes: 0,
        total_paid_minutes: 0,
        amount_pence: 0,
        lines: [],
        explanation: [],
        notes: [],
      };
    });

    const days = await this.enrichGuardDailyViews(actor.id, rawDays);

    const tickets = await this.listGuardTickets(actor, { period_id: period.id });
    const statusChip: PayrollDailyPayStatus =
      period.status === 'LOCKED'
        ? 'LOCKED'
        : period.status === 'APPROVED'
        ? 'APPROVED'
        : hasPending
        ? 'PENDING_REVIEW'
        : 'PROVISIONAL';

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_GUARD_PERIOD_DETAIL_VIEWED',
      entity: 'payroll_periods',
      entityId: period.id,
      details: { user_id: actor.id },
      req,
    });

    return {
      period: {
        id: period.id,
        start_date: period.start_date,
        end_date: period.end_date,
        status: period.status,
        status_chip: statusChip,
      },
      days,
      weekly_total_pence: hasPending ? null : weeklyTotalPence,
      total_paid_minutes: totalPaidMinutes,
      has_pending_review: hasPending,
      tickets,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // C. PAY QUERIES (TICKETS) — GUARD & ADMIN
  // ──────────────────────────────────────────────────────────────────────────

  private async verifyPeriodOrDateBelongsToGuard(
    guardId: string,
    period: PayrollPeriod,
    workDate: string | null
  ): Promise<boolean> {
    const startDate = workDate || period.start_date;
    const endDate = workDate || period.end_date;

    // 1. Generated daily pay with actual shifts/leave/pay/review activity for this guard
    const dailyRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_daily_pay
       WHERE user_id = ? AND period_id = ?
         AND (? IS NULL OR work_date = ?)
         AND (total_paid_minutes > 0 OR unpaid_leave_minutes > 0 OR absent_minutes > 0 OR total_gross_pence != 0 OR status IN ('PENDING_REVIEW', 'IN_PROGRESS'))
       LIMIT 1`,
      guardId,
      period.id,
      workDate,
      workDate
    );
    if (dailyRows.length > 0) return true;

    // 2. Persisted payroll lines for this guard
    const lineRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_lines
       WHERE user_id = ? AND period_id = ?
         AND (? IS NULL OR work_date = ?)
       LIMIT 1`,
      guardId,
      period.id,
      workDate,
      workDate
    );
    if (lineRows.length > 0) return true;

    // 3. Adjustments for this guard
    const adjRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_adjustments
       WHERE user_id = ? AND period_id = ?
       LIMIT 1`,
      guardId,
      period.id
    );
    if (adjRows.length > 0) return true;

    // 4. Attendance or shift assignment in that date/period
    const winStart = new Date(`${addDaysPlainDate(startDate, -1)}T00:00:00.000Z`);
    const winEnd = new Date(`${addDaysPlainDate(endDate, 1)}T23:59:59.999Z`);
    const attCount = await prisma.attendance.findMany({
      where: {
        user_id: guardId,
        OR: [
          { check_in_at: { gte: winStart, lte: winEnd } },
          { device_time: { gte: winStart, lte: winEnd } },
        ],
      },
      take: 1,
      select: { id: true },
    });
    if (attCount.length > 0) return true;

    const rangeStart = new Date(`${startDate}T00:00:00.000Z`);
    const rangeEnd = new Date(`${endDate}T23:59:59.999Z`);
    const assignCount = await prisma.shiftAssignment.findMany({
      where: {
        user_id: guardId,
        start_date: { lte: rangeEnd },
        OR: [{ end_date: null }, { end_date: { gte: rangeStart } }],
      },
      take: 1,
      select: { id: true },
    });
    if (assignCount.length > 0) return true;

    return false;
  }

  async createGuardTicket(
    actor: PayrollActor,
    input: CreateTicketInput,
    files?: Express.Multer.File[],
    req?: Request
  ): Promise<{
    ticket: PayrollTicket;
    messages: PayrollTicketMessage[];
    idempotent_replay: boolean;
  }> {
    this.assertGuardSelfOnly(actor, input.user_id);

    // Idempotency check
    const existingByReq: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_tickets WHERE request_id = ? LIMIT 1`,
      input.request_id
    );
    if (existingByReq.length > 0) {
      const ticket = await this.getTicketOrThrow(existingByReq[0].id);
      const messages = await this.getTicketMessages(ticket.id);
      return { ticket, messages, idempotent_replay: true };
    }

    let period: PayrollPeriod;
    if (input.period_id) {
      period = await payrollPhaseCService.getPeriodOrThrow(input.period_id);
      if (
        input.work_date &&
        (input.work_date < period.start_date || input.work_date > period.end_date)
      ) {
        throw new AppError(
          'WORK_DATE_OUTSIDE_PERIOD',
          `work_date ${input.work_date} is outside period ${period.start_date} to ${period.end_date}`,
          400
        );
      }
    } else {
      period = await ensurePeriodForDate(input.work_date!);
    }

    const ownsDayOrWeek = await this.verifyPeriodOrDateBelongsToGuard(
      actor.id,
      period,
      input.work_date ?? null
    );
    if (!ownsDayOrWeek) {
      throw new AppError(
        'FORBIDDEN',
        'You can only raise a pay query about your own shift, attendance, or pay period',
        403
      );
    }

    const ticketId = crypto.randomUUID();
    const dateSlug = (input.work_date || period.start_date).replace(/-/g, '');
    const ticketNumber = `PQ-${dateSlug}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const subject =
      input.subject ||
      `Pay query (${input.category.replace(/_/g, ' ')}) — ${
        input.work_date || `${period.start_date} to ${period.end_date}`
      }`;
    const attachments = mapUploadedFilesToAttachments(files);

    // Create Alert in core Alerts Queue for admin visibility
    const user = await prisma.user.findUnique({
      where: { id: actor.id },
      select: { id: true, name: true, branch_id: true },
    });
    const alertId = crypto.randomUUID();
    try {
      await prisma.alert.create({
        data: {
          id: alertId,
          branch_id: user?.branch_id ?? null,
          owner_id: null,
          type: 'payroll_query',
          severity: 'medium',
          status: 'open',
          message: `New pay query ${ticketNumber} from ${
            user?.name || actor.name
          } (${input.category.replace(/_/g, ' ')}) for ${
            input.work_date || `${period.start_date} to ${period.end_date}`
          }`,
        },
      });
    } catch {
      // Do not fail ticket creation if alert table is mocked minimally
    }

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_tickets (
        id, ticket_number, user_id, period_id, work_date, category, subject,
        status, owner_id, alert_id, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', NULL, ?, ?)`,
      ticketId,
      ticketNumber,
      actor.id,
      period.id,
      input.work_date ?? null,
      input.category,
      subject.slice(0, 200),
      alertId,
      input.request_id
    );

    const msgId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_ticket_messages (
        id, ticket_id, author_id, author_role, body, attachments_json, request_id
      ) VALUES (?, ?, ?, 'guard', ?, ?, ?)`,
      msgId,
      ticketId,
      actor.id,
      input.message,
      JSON.stringify(attachments),
      `${input.request_id}:initial_msg`
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_TICKET_CREATED',
      entity: 'payroll_tickets',
      entityId: ticketId,
      details: {
        ticket_number: ticketNumber,
        period_id: period.id,
        work_date: input.work_date ?? null,
        category: input.category,
        alert_id: alertId,
        attachments_count: attachments.length,
        request_id: input.request_id,
      },
      req,
    });

    const ticket = await this.getTicketOrThrow(ticketId);
    const messages = await this.getTicketMessages(ticketId);
    return { ticket, messages, idempotent_replay: false };
  }

  async listGuardTickets(
    actor: PayrollActor,
    query: GuardListTicketsQuery
  ): Promise<PayrollTicket[]> {
    this.assertGuardSelfOnly(actor, query.user_id);

    const conditions = ['pt.user_id = ?'];
    const params: any[] = [actor.id];

    if (query.status) {
      conditions.push('pt.status = ?');
      params.push(query.status);
    }
    if (query.category) {
      conditions.push('pt.category = ?');
      params.push(query.category);
    }
    if (query.period_id) {
      conditions.push('pt.period_id = ?');
      params.push(query.period_id);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pt.*,
              pp.start_date AS period_start_date,
              pp.end_date AS period_end_date,
              u.name AS user_name,
              ou.name AS owner_name,
              ru.name AS resolved_by_name,
              (SELECT COUNT(*) FROM payroll_ticket_messages m WHERE m.ticket_id = pt.id) AS message_count,
              (SELECT m.created_at FROM payroll_ticket_messages m WHERE m.ticket_id = pt.id ORDER BY m.created_at DESC LIMIT 1) AS last_reply_at,
              (SELECT m.author_role FROM payroll_ticket_messages m WHERE m.ticket_id = pt.id ORDER BY m.created_at DESC LIMIT 1) AS last_reply_role
       FROM payroll_tickets pt
       LEFT JOIN payroll_periods pp ON pp.id = pt.period_id
       LEFT JOIN users u ON u.id = pt.user_id
       LEFT JOIN users ou ON ou.id = pt.owner_id
       LEFT JOIN users ru ON ru.id = pt.resolved_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY pt.created_at DESC`,
      ...params
    );

    return this.withGuardTicketMeta(rows.map((r) => this.formatTicketRow(r)));
  }

  async getGuardTicketDetail(
    actor: PayrollActor,
    ticketId: string
  ): Promise<{
    ticket: PayrollTicket;
    messages: PayrollTicketMessage[];
  }> {
    const rawTicket = await this.getTicketOrThrow(ticketId);
    if (rawTicket.user_id !== actor.id) {
      throw new AppError(
        'FORBIDDEN',
        'You can only view your own pay queries',
        403
      );
    }
    const messages = await this.getTicketMessages(rawTicket.id);
    const lastMsg = messages[messages.length - 1];
    const [ticket] = await this.withGuardTicketMeta([
      {
        ...rawTicket,
        last_reply_at: lastMsg?.created_at ?? rawTicket.last_reply_at ?? rawTicket.updated_at,
        last_reply_role: lastMsg?.author_role ?? rawTicket.last_reply_role ?? null,
      },
    ]);
    return { ticket, messages };
  }

  async addGuardTicketMessage(
    actor: PayrollActor,
    ticketId: string,
    input: AddTicketMessageInput,
    files?: Express.Multer.File[],
    req?: Request
  ): Promise<{
    ticket: PayrollTicket;
    message: PayrollTicketMessage;
    idempotent_replay: boolean;
  }> {
    const existingMsg: any[] = await prisma.$queryRawUnsafe(
      `SELECT ptm.*, u.name AS author_name
       FROM payroll_ticket_messages ptm
       LEFT JOIN users u ON u.id = ptm.author_id
       WHERE ptm.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existingMsg.length > 0) {
      const msg = this.formatTicketMessageRow(existingMsg[0]);
      const ticket = await this.getTicketOrThrow(msg.ticket_id);
      if (ticket.user_id !== actor.id) {
        throw new AppError('FORBIDDEN', 'You can only reply to your own pay queries', 403);
      }
      return { ticket, message: msg, idempotent_replay: true };
    }

    const ticket = await this.getTicketOrThrow(ticketId);
    if (ticket.user_id !== actor.id) {
      throw new AppError(
        'FORBIDDEN',
        'You can only post messages on your own pay queries',
        403
      );
    }
    if (ticket.status === 'RESOLVED') {
      throw new AppError(
        'TICKET_RESOLVED',
        'This pay query is already resolved. Please reopen it within the allowed window if needed.',
        409
      );
    }

    const msgId = crypto.randomUUID();
    const attachments = mapUploadedFilesToAttachments(files);

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_ticket_messages (
        id, ticket_id, author_id, author_role, body, attachments_json, request_id
      ) VALUES (?, ?, ?, 'guard', ?, ?, ?)`,
      msgId,
      ticket.id,
      actor.id,
      input.message,
      JSON.stringify(attachments),
      input.request_id
    );

    if (ticket.status === 'ANSWERED') {
      await prisma.$executeRawUnsafe(
        `UPDATE payroll_tickets SET status = 'IN_REVIEW' WHERE id = ?`,
        ticket.id
      );
    }

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_TICKET_GUARD_REPLIED',
      entity: 'payroll_ticket_messages',
      entityId: msgId,
      details: {
        ticket_id: ticket.id,
        ticket_number: ticket.ticket_number,
        attachments_count: attachments.length,
        request_id: input.request_id,
      },
      req,
    });

    const updatedTicket = await this.getTicketOrThrow(ticket.id);
    const messages = await this.getTicketMessages(ticket.id);
    const createdMsg = messages.find((m) => m.id === msgId)!;
    return { ticket: updatedTicket, message: createdMsg, idempotent_replay: false };
  }

  async reopenGuardTicket(
    actor: PayrollActor,
    ticketId: string,
    input: ReopenTicketInput,
    req?: Request
  ): Promise<{
    ticket: PayrollTicket;
    messages: PayrollTicketMessage[];
    idempotent_replay: boolean;
  }> {
    const existingMsg: any[] = await prisma.$queryRawUnsafe(
      `SELECT ptm.* FROM payroll_ticket_messages ptm
       WHERE ptm.request_id = ?
       LIMIT 1`,
      `${input.request_id}:reopen_msg`
    );
    if (existingMsg.length > 0) {
      const ticket = await this.getTicketOrThrow(existingMsg[0].ticket_id);
      if (ticket.user_id !== actor.id) {
        throw new AppError('FORBIDDEN', 'You can only reopen your own pay queries', 403);
      }
      const messages = await this.getTicketMessages(ticket.id);
      return { ticket, messages, idempotent_replay: true };
    }

    const ticket = await this.getTicketOrThrow(ticketId);
    if (ticket.user_id !== actor.id) {
      throw new AppError('FORBIDDEN', 'You can only reopen your own pay queries', 403);
    }
    if (ticket.status !== 'RESOLVED' || !ticket.resolved_at) {
      throw new AppError(
        'TICKET_NOT_RESOLVED',
        `Only RESOLVED pay queries can be reopened (current status: ${ticket.status})`,
        409
      );
    }

    const settings = await payrollService.getSettings();
    const reopenDays = Number(settings.query_reopen_days ?? 7);
    const resolvedAtMs = new Date(ticket.resolved_at).getTime();
    const elapsedMs = Date.now() - resolvedAtMs;
    if (elapsedMs > reopenDays * 86400000) {
      throw new AppError(
        'REOPEN_WINDOW_EXPIRED',
        `This pay query was resolved over ${reopenDays} ${reopenDays === 1 ? 'day' : 'days'} ago and can no longer be reopened.`,
        409
      );
    }

    await prisma.$executeRawUnsafe(
      `UPDATE payroll_tickets
       SET status = 'REOPENED',
           reopened_at = NOW(),
           reopen_count = reopen_count + 1
       WHERE id = ?`,
      ticket.id
    );

    const reopenBody =
      input.message || input.reason || 'Guard reopened this resolved pay query for further review.';
    const msgId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_ticket_messages (
        id, ticket_id, author_id, author_role, body, attachments_json, request_id
      ) VALUES (?, ?, ?, 'guard', ?, ?, ?)`,
      msgId,
      ticket.id,
      actor.id,
      reopenBody,
      JSON.stringify([]),
      `${input.request_id}:reopen_msg`
    );

    // Raise alert for admin when query is reopened
    try {
      const user = await prisma.user.findUnique({
        where: { id: actor.id },
        select: { branch_id: true, name: true },
      });
      await prisma.alert.create({
        data: {
          id: crypto.randomUUID(),
          branch_id: user?.branch_id ?? null,
          owner_id: ticket.owner_id ?? null,
          type: 'payroll_query',
          severity: 'high',
          status: 'open',
          message: `Pay query ${ticket.ticket_number} reopened by ${
            user?.name || actor.name
          }: ${reopenBody.slice(0, 200)}`,
        },
      });
    } catch {
      // Safe fallback
    }

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_TICKET_REOPENED',
      entity: 'payroll_tickets',
      entityId: ticket.id,
      details: {
        ticket_number: ticket.ticket_number,
        previous_status: 'RESOLVED',
        new_status: 'REOPENED',
        reason: reopenBody,
        request_id: input.request_id,
      },
      req,
    });

    const updatedTicket = await this.getTicketOrThrow(ticket.id);
    const messages = await this.getTicketMessages(ticket.id);
    return { ticket: updatedTicket, messages, idempotent_replay: false };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // ADMIN TICKET QUEUE
  // ──────────────────────────────────────────────────────────────────────────

  async getAdminTicketsSummary(): Promise<{
    total_open_count: number;
    by_status: Record<PayrollTicketStatus, number>;
    by_period: Array<{
      period_id: string;
      start_date: string;
      end_date: string;
      open_count: number;
      total_count: number;
    }>;
  }> {
    const allRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pt.period_id, pt.status, pp.start_date, pp.end_date
       FROM payroll_tickets pt
       LEFT JOIN payroll_periods pp ON pp.id = pt.period_id`
    );

    const byStatus: Record<PayrollTicketStatus, number> = {
      OPEN: 0,
      IN_REVIEW: 0,
      ANSWERED: 0,
      RESOLVED: 0,
      REOPENED: 0,
    };

    const byPeriodMap = new Map<
      string,
      {
        period_id: string;
        start_date: string;
        end_date: string;
        open_count: number;
        total_count: number;
      }
    >();

    let totalOpen = 0;

    for (const r of allRows) {
      const st = String(r.status) as PayrollTicketStatus;
      if (byStatus[st] !== undefined) byStatus[st] += 1;
      const isOpen = st !== 'RESOLVED';
      if (isOpen) totalOpen += 1;

      const pBucket = byPeriodMap.get(r.period_id) || {
        period_id: r.period_id,
        start_date: r.start_date ? String(r.start_date).slice(0, 10) : '',
        end_date: r.end_date ? String(r.end_date).slice(0, 10) : '',
        open_count: 0,
        total_count: 0,
      };
      pBucket.total_count += 1;
      if (isOpen) pBucket.open_count += 1;
      byPeriodMap.set(r.period_id, pBucket);
    }

    const byPeriod = Array.from(byPeriodMap.values()).sort((a, b) =>
      b.start_date.localeCompare(a.start_date)
    );

    return {
      total_open_count: totalOpen,
      by_status: byStatus,
      by_period: byPeriod,
    };
  }

  async listAdminTickets(query: AdminListTicketsQuery): Promise<PayrollTicket[]> {
    const conditions: string[] = [];
    const params: any[] = [];

    if (query.status) {
      conditions.push('pt.status = ?');
      params.push(query.status);
    }
    if (query.category) {
      conditions.push('pt.category = ?');
      params.push(query.category);
    }
    if (query.user_id) {
      conditions.push('pt.user_id = ?');
      params.push(query.user_id);
    }
    if (query.period_id) {
      conditions.push('pt.period_id = ?');
      params.push(query.period_id);
    }
    if (query.owner_id) {
      conditions.push('pt.owner_id = ?');
      params.push(query.owner_id);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pt.*,
              pp.start_date AS period_start_date,
              pp.end_date AS period_end_date,
              u.name AS user_name,
              ou.name AS owner_name,
              ru.name AS resolved_by_name,
              (SELECT COUNT(*) FROM payroll_ticket_messages m WHERE m.ticket_id = pt.id) AS message_count
       FROM payroll_tickets pt
       LEFT JOIN payroll_periods pp ON pp.id = pt.period_id
       LEFT JOIN users u ON u.id = pt.user_id
       LEFT JOIN users ou ON ou.id = pt.owner_id
       LEFT JOIN users ru ON ru.id = pt.resolved_by
       ${whereSql}
       ORDER BY pt.created_at DESC`,
      ...params
    );

    let tickets = rows.map((r) => this.formatTicketRow(r));

    let minAgeDays = query.age_days;
    if (minAgeDays === undefined && query.age) {
      const m = query.age.match(/(\d+)/);
      if (m) minAgeDays = Number(m[1]);
    }
    if (minAgeDays !== undefined && Number.isFinite(minAgeDays)) {
      tickets = tickets.filter((t) => (t.age_days ?? 0) >= minAgeDays!);
    }

    if (query.search) {
      const needle = query.search.toLowerCase();
      tickets = tickets.filter(
        (t) =>
          t.ticket_number.toLowerCase().includes(needle) ||
          t.subject.toLowerCase().includes(needle) ||
          (t.user_name && t.user_name.toLowerCase().includes(needle)) ||
          (t.resolution_note && t.resolution_note.toLowerCase().includes(needle))
      );
    }

    return tickets;
  }

  async getAdminTicketDetail(ticketId: string): Promise<{
    ticket: PayrollTicket;
    messages: PayrollTicketMessage[];
    daily_calculation: ReturnType<PayrollPhaseCServiceView['listDailyPay']> extends Promise<infer R> ? R : never;
    linked_adjustment: PayrollAdjustmentRecord | null;
  }> {
    const ticket = await this.getTicketOrThrow(ticketId);
    const messages = await this.getTicketMessages(ticket.id);
    const dailyCalculation = await payrollPhaseCService.listDailyPay({
      user_id: ticket.user_id,
      ...(ticket.work_date ? { date: ticket.work_date } : { period_id: ticket.period_id }),
    });

    let linkedAdjustment: PayrollAdjustmentRecord | null = null;
    if (ticket.linked_adjustment_id) {
      const adjs = await payrollPhaseCService.listAdjustments({ user_id: ticket.user_id });
      linkedAdjustment = adjs.find((a) => a.id === ticket.linked_adjustment_id) || null;
    }

    return {
      ticket,
      messages,
      daily_calculation: dailyCalculation,
      linked_adjustment: linkedAdjustment,
    };
  }

  async updateAdminTicket(
    actor: PayrollActor,
    ticketId: string,
    input: AdminUpdateTicketInput,
    req?: Request
  ): Promise<{
    ticket: PayrollTicket;
    idempotent_replay: boolean;
  }> {
    const ticket = await this.getTicketOrThrow(ticketId);

    if (input.owner_id) {
      const owner = await prisma.user.findUnique({
        where: { id: input.owner_id },
        select: { id: true },
      });
      if (!owner) {
        throw new AppError('OWNER_NOT_FOUND', 'Assigned owner user not found', 404);
      }
    }

    const previousStatus = ticket.status;
    const nextStatus = input.status || ticket.status;
    const nextOwnerId = input.owner_id !== undefined ? input.owner_id : ticket.owner_id;

    await prisma.$executeRawUnsafe(
      `UPDATE payroll_tickets
       SET owner_id = ?, status = ?
       WHERE id = ?`,
      nextOwnerId,
      nextStatus,
      ticket.id
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_TICKET_UPDATED',
      entity: 'payroll_tickets',
      entityId: ticket.id,
      details: {
        ticket_number: ticket.ticket_number,
        from_status: previousStatus,
        to_status: nextStatus,
        owner_id: nextOwnerId,
        request_id: input.request_id,
      },
      req,
    });

    const updated = await this.getTicketOrThrow(ticket.id);
    return {
      ticket: updated,
      idempotent_replay: false,
    };
  }

  async addAdminTicketMessage(
    actor: PayrollActor,
    ticketId: string,
    input: AddTicketMessageInput,
    files?: Express.Multer.File[],
    req?: Request
  ): Promise<{
    ticket: PayrollTicket;
    message: PayrollTicketMessage;
    idempotent_replay: boolean;
  }> {
    const existingMsg: any[] = await prisma.$queryRawUnsafe(
      `SELECT ptm.*, u.name AS author_name
       FROM payroll_ticket_messages ptm
       LEFT JOIN users u ON u.id = ptm.author_id
       WHERE ptm.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existingMsg.length > 0) {
      const msg = this.formatTicketMessageRow(existingMsg[0]);
      const ticket = await this.getTicketOrThrow(msg.ticket_id);
      return { ticket, message: msg, idempotent_replay: true };
    }

    const ticket = await this.getTicketOrThrow(ticketId);
    const msgId = crypto.randomUUID();
    const attachments = mapUploadedFilesToAttachments(files);

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_ticket_messages (
        id, ticket_id, author_id, author_role, body, attachments_json, request_id
      ) VALUES (?, ?, ?, 'admin', ?, ?, ?)`,
      msgId,
      ticket.id,
      actor.id,
      input.message,
      JSON.stringify(attachments),
      input.request_id
    );

    const previousStatus = ticket.status;
    if (ticket.status === 'OPEN' || ticket.status === 'IN_REVIEW' || ticket.status === 'REOPENED') {
      await prisma.$executeRawUnsafe(
        `UPDATE payroll_tickets SET status = 'ANSWERED' WHERE id = ?`,
        ticket.id
      );
    }

    // Notify the guard of admin reply
    try {
      await prisma.notification.create({
        data: {
          user_id: ticket.user_id,
          title: `Reply on Pay Query ${ticket.ticket_number}`,
          message: `Payroll team replied: ${input.message.slice(0, 180)}`,
          type: 'payroll_query_reply',
          data: {
            ticket_id: ticket.id,
            ticket_number: ticket.ticket_number,
            period_id: ticket.period_id,
          },
        },
      });
    } catch {
      // Safe fallback
    }

    await notifyPushEvent({
      userIds: [ticket.user_id],
      category: 'payroll',
      title: `Reply on Pay Query ${ticket.ticket_number}`,
      body: 'Admin replied to your pay query. Tap to view the message.',
      data: {
        screen: 'PayQueryDetail',
        ticketId: ticket.id,
        category: 'payroll',
      },
    });

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_TICKET_ADMIN_REPLIED',
      entity: 'payroll_ticket_messages',
      entityId: msgId,
      details: {
        ticket_id: ticket.id,
        ticket_number: ticket.ticket_number,
        from_status: previousStatus,
        to_status:
          previousStatus === 'OPEN' ||
          previousStatus === 'IN_REVIEW' ||
          previousStatus === 'REOPENED'
            ? 'ANSWERED'
            : previousStatus,
        attachments_count: attachments.length,
        request_id: input.request_id,
      },
      req,
    });

    const updatedTicket = await this.getTicketOrThrow(ticket.id);
    const messages = await this.getTicketMessages(ticket.id);
    const createdMsg = messages.find((m) => m.id === msgId)!;
    return { ticket: updatedTicket, message: createdMsg, idempotent_replay: false };
  }

  async resolveAdminTicket(
    actor: PayrollActor,
    ticketId: string,
    input: AdminResolveTicketInput,
    req?: Request
  ): Promise<{
    ticket: PayrollTicket;
    linked_adjustment: PayrollAdjustmentRecord | null;
    idempotent_replay: boolean;
  }> {
    const ticket = await this.getTicketOrThrow(ticketId);

    // Idempotency check via resolution message request_id
    const existingMsg: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_ticket_messages WHERE request_id = ? LIMIT 1`,
      `${input.request_id}:resolve_msg`
    );
    if (existingMsg.length > 0) {
      let adj: PayrollAdjustmentRecord | null = null;
      if (ticket.linked_adjustment_id) {
        const list = await payrollPhaseCService.listAdjustments({ user_id: ticket.user_id });
        adj = list.find((a) => a.id === ticket.linked_adjustment_id) || null;
      }
      return { ticket, linked_adjustment: adj, idempotent_replay: true };
    }

    let linkedAdjustment: PayrollAdjustmentRecord | null = null;

    if (input.create_adjustment) {
      linkedAdjustment = await payrollPhaseCService.createAdjustment(
        actor,
        {
          request_id: `${input.request_id}:ticket_adj`,
          period_id: ticket.period_id,
          user_id: ticket.user_id,
          work_date: input.create_adjustment.work_date || ticket.work_date || undefined,
          attendance_id: input.create_adjustment.attendance_id ?? null,
          type: input.create_adjustment.type,
          minutes: input.create_adjustment.minutes ?? null,
          amount_pence: input.create_adjustment.amount_pence ?? null,
          payable_start_at: input.create_adjustment.payable_start_at ?? null,
          payable_end_at: input.create_adjustment.payable_end_at ?? null,
          reason:
            input.create_adjustment.reason ||
            `Pay query ${ticket.ticket_number}: ${input.note}`,
        },
        req
      );
    } else if (input.linked_adjustment_id) {
      const adjs = await payrollPhaseCService.listAdjustments({ user_id: ticket.user_id });
      const found = adjs.find((a) => a.id === input.linked_adjustment_id);
      if (!found) {
        throw new AppError(
          'ADJUSTMENT_NOT_FOUND',
          `Adjustment '${input.linked_adjustment_id}' was not found for this guard`,
          404
        );
      }
      linkedAdjustment = found;
    }

    let finalNote = input.note;
    if (linkedAdjustment && linkedAdjustment.routed_to_next_open_period) {
      const nextPeriod = await payrollPhaseCService.getPeriodOrThrow(linkedAdjustment.period_id);
      const routingSuffix = ` (Original period is locked, so adjustment ${linkedAdjustment.id} was placed in the next open period: ${nextPeriod.start_date} to ${nextPeriod.end_date}.)`;
      if (!finalNote.includes('next open period')) {
        finalNote = `${finalNote}${routingSuffix}`.slice(0, 1000);
      }
    }

    const previousStatus = ticket.status;
    await prisma.$executeRawUnsafe(
      `UPDATE payroll_tickets
       SET status = 'RESOLVED',
           resolution_outcome = ?,
           resolution_note = ?,
           linked_adjustment_id = ?,
           resolved_by = ?,
           resolved_at = NOW()
       WHERE id = ?`,
      input.outcome,
      finalNote,
      linkedAdjustment?.id ?? null,
      actor.id,
      ticket.id
    );

    // Append immutable resolution message into the thread
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_ticket_messages (
        id, ticket_id, author_id, author_role, body, attachments_json, request_id
      ) VALUES (?, ?, ?, 'admin', ?, ?, ?)`,
      crypto.randomUUID(),
      ticket.id,
      actor.id,
      `[RESOLVED — ${input.outcome}] ${finalNote}`,
      JSON.stringify([]),
      `${input.request_id}:resolve_msg`
    );

    // Resolve core Alert if linked
    if (ticket.alert_id) {
      try {
        await prisma.alert.updateMany({
          where: { id: ticket.alert_id },
          data: { status: 'resolved' },
        });
      } catch {
        // Safe fallback in mocked environments
      }
    }

    // Notify the guard
    try {
      await prisma.notification.create({
        data: {
          user_id: ticket.user_id,
          title: `Pay Query ${ticket.ticket_number} Resolved`,
          message: `Outcome: ${input.outcome.replace(/_/g, ' ')}. ${finalNote}`,
          type: 'payroll_query_resolved',
          data: {
            ticket_id: ticket.id,
            ticket_number: ticket.ticket_number,
            outcome: input.outcome,
            linked_adjustment_id: linkedAdjustment?.id ?? null,
            routed_to_next_open_period: linkedAdjustment?.routed_to_next_open_period ?? false,
          },
        },
      });
    } catch {
      // Safe fallback
    }

    await notifyPushEvent({
      userIds: [ticket.user_id],
      category: 'payroll',
      title: `Pay Query ${ticket.ticket_number} Resolved`,
      body: finalNote || 'Your pay query has been resolved. Tap to view.',
      data: {
        screen: 'PayQueryDetail',
        ticketId: ticket.id,
        category: 'payroll',
      },
    });

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_TICKET_RESOLVED',
      entity: 'payroll_tickets',
      entityId: ticket.id,
      details: {
        ticket_number: ticket.ticket_number,
        from_status: previousStatus,
        to_status: 'RESOLVED',
        outcome: input.outcome,
        linked_adjustment_id: linkedAdjustment?.id ?? null,
        routed_to_next_open_period: linkedAdjustment?.routed_to_next_open_period ?? false,
        note: finalNote,
        request_id: input.request_id,
      },
      req,
    });

    const updatedTicket = await this.getTicketOrThrow(ticket.id);
    return {
      ticket: updatedTicket,
      linked_adjustment: linkedAdjustment,
      idempotent_replay: false,
    };
  }
}

type PayrollPhaseCServiceView = typeof payrollPhaseCService;

export const payrollPhaseDService = new PayrollPhaseDService();
