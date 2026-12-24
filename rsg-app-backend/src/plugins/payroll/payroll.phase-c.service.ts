import crypto from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { emitPayrollEvent } from './payroll.events';
import {
  calculatePayroll,
  roundLineAmountHalfUp,
  resolveRatesPure,
  type PayrollCalculatedException,
  type PayrollCalculatedLine,
  type PayrollDayResult,
  type PayrollEngineInput,
  type PayrollGuardResult,
} from './payroll.engine';
import { payrollDataLoader } from './payroll.loader';
import {
  ensurePeriodForDate,
  ensureUpcomingPeriods,
  formatPeriodRow,
  getNextOpenPeriodAfter,
} from './payroll.periods';
import { payrollService, getTodayInTimeZone, type PayrollActor } from './payroll.service';
import { addDaysPlainDate, enumeratePlainDates } from './payroll.timezone';
import type {
  PayrollAdjustmentRecord,
  PayrollAdjustmentType,
  PayrollApprovalChecklist,
  PayrollChangedDateSummary,
  PayrollDailyPayRecord,
  PayrollDailyPayStatus,
  PayrollExceptionRecord,
  PayrollExceptionStatus,
  PayrollPeriod,
  PayrollRunDetail,
  PayrollRunSummary,
  PayrollRunTotals,
  PayrollSettings,
  PayrollStoredLine,
} from './types';
import type {
  CreateAdjustmentInput,
  ListAdjustmentsQuery,
  ListDailyPayQuery,
  ListExceptionsQuery,
  ListPeriodsQuery,
  ResolveExceptionInput,
  ReverseAdjustmentInput,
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

export function buildExceptionDedupKey(params: {
  user_id: string;
  work_date: string;
  attendance_id: string | null;
  shift_id: string | null;
  type: string;
}): string {
  return `${params.user_id}::${params.work_date}::${params.attendance_id || ''}::${params.shift_id || ''}::${params.type}`;
}

function stableHashObject(payload: unknown): string {
  const sortVal = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortVal);
    if (v !== null && typeof v === 'object') {
      const rec = v as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(rec).sort()) {
        out[k] = sortVal(rec[k]);
      }
      return out;
    }
    return v;
  };
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(sortVal(payload)))
    .digest('hex');
}

interface ComputedLineWithAdjustment extends PayrollCalculatedLine {
  line_type_extended?: PayrollStoredLine['line_type'];
  adjustment_id?: string | null;
}

interface ComputedDayOutput {
  user_id: string;
  user_name: string;
  work_date: string;
  status: PayrollDailyPayStatus;
  lines: ComputedLineWithAdjustment[];
  raw_exceptions: PayrollCalculatedException[];
  open_exceptions: PayrollCalculatedException[];
  notes: string[];
  explanation: string[];
  totals: {
    regular_minutes: number;
    overtime_minutes: number;
    premium_minutes: number;
    paid_leave_minutes: number;
    unpaid_leave_minutes: number;
    absent_minutes: number;
    adjustment_minutes: number;
    total_paid_minutes: number;
    regular_pence: number;
    overtime_pence: number;
    premium_pence: number;
    paid_leave_pence: number;
    adjustment_pence: number;
    total_gross_pence: number;
  };
}

interface ComputedPeriodOrRangeResult {
  from_date: string;
  to_date: string;
  settings: PayrollSettings;
  engine_input: PayrollEngineInput;
  combined_input_hash: string;
  warnings: string[];
  guards: Array<{
    user_id: string;
    name: string;
    email: string | null;
    branch_id: string | null;
    days: ComputedDayOutput[];
    totals: {
      regular_minutes: number;
      overtime_minutes: number;
      premium_minutes: number;
      paid_leave_minutes: number;
      unpaid_leave_minutes: number;
      absent_minutes: number;
      adjustment_minutes: number;
      total_paid_minutes: number;
      regular_pence: number;
      overtime_pence: number;
      premium_pence: number;
      paid_leave_pence: number;
      adjustment_pence: number;
      total_gross_pence: number;
      open_exception_count: number;
    };
  }>;
  totals: PayrollRunTotals;
}

export class PayrollPhaseCService {
  private formatRunSummary(row: any): PayrollRunSummary {
    return {
      id: row.id,
      period_id: row.period_id,
      run_number: Number(row.run_number),
      calculated_at: toIso(row.calculated_at),
      calculated_by: row.calculated_by,
      calculated_by_name: row.calculated_by_name ?? null,
      input_hash: row.input_hash,
      warnings: parseJsonSafe<string[]>(row.warnings_json, []),
      totals: parseJsonSafe<PayrollRunTotals>(row.totals_json, {
        guard_count: 0,
        day_count: 0,
        total_paid_minutes: 0,
        total_gross_pence: 0,
        exception_count: 0,
      }),
      changed_dates: parseJsonSafe<PayrollChangedDateSummary[]>(row.changed_dates_json, []),
      is_current: Boolean(row.is_current),
      request_id: row.request_id ?? null,
    };
  }

  private formatLineRow(row: any): PayrollStoredLine {
    return {
      id: row.id,
      run_id: row.run_id,
      period_id: row.period_id,
      user_id: row.user_id,
      user_name: row.user_name ?? null,
      work_date: String(row.work_date).slice(0, 10),
      attendance_id: row.attendance_id ?? null,
      shift_id: row.shift_id ?? null,
      branch_id: row.branch_id ?? null,
      adjustment_id: row.adjustment_id ?? null,
      line_type: row.line_type,
      premium_kind: row.premium_kind ?? null,
      minutes: Number(row.minutes),
      rate_pence: Number(row.rate_pence),
      amount_pence: Number(row.amount_pence),
      is_manual: Boolean(row.is_manual),
      note: row.note ?? null,
      created_at: toIso(row.created_at),
    };
  }

  private formatDailyPayRow(row: any): PayrollDailyPayRecord {
    return {
      id: row.id,
      user_id: row.user_id,
      user_name: row.user_name ?? null,
      work_date: String(row.work_date).slice(0, 10),
      period_id: row.period_id,
      status: row.status,
      regular_minutes: Number(row.regular_minutes),
      overtime_minutes: Number(row.overtime_minutes),
      premium_minutes: Number(row.premium_minutes),
      paid_leave_minutes: Number(row.paid_leave_minutes),
      unpaid_leave_minutes: Number(row.unpaid_leave_minutes),
      absent_minutes: Number(row.absent_minutes),
      adjustment_minutes: Number(row.adjustment_minutes),
      total_paid_minutes: Number(row.total_paid_minutes),
      regular_pence: Number(row.regular_pence),
      overtime_pence: Number(row.overtime_pence),
      premium_pence: Number(row.premium_pence),
      paid_leave_pence: Number(row.paid_leave_pence),
      adjustment_pence: Number(row.adjustment_pence),
      total_gross_pence: Number(row.total_gross_pence),
      lines: parseJsonSafe<Array<Record<string, unknown>>>(row.lines_json, []),
      notes: parseJsonSafe<string[]>(row.notes_json, []),
      explanation: parseJsonSafe<string[]>(row.explanation_json, []),
      differs_from_calculation: Boolean(row.differs_from_calculation),
      last_calculated_gross_pence:
        row.last_calculated_gross_pence !== null && row.last_calculated_gross_pence !== undefined
          ? Number(row.last_calculated_gross_pence)
          : null,
      generated_at: toIso(row.generated_at),
      generated_by: row.generated_by,
      generated_by_name: row.generated_by_name ?? null,
      request_id: row.request_id ?? null,
      created_at: toIso(row.created_at),
      updated_at: toIso(row.updated_at),
    };
  }

  private formatExceptionRow(row: any): PayrollExceptionRecord {
    return {
      id: row.id,
      period_id: row.period_id,
      period_start_date: row.period_start_date ? String(row.period_start_date).slice(0, 10) : null,
      period_end_date: row.period_end_date ? String(row.period_end_date).slice(0, 10) : null,
      run_id: row.run_id ?? null,
      user_id: row.user_id,
      user_name: row.user_name ?? null,
      work_date: String(row.work_date).slice(0, 10),
      attendance_id: row.attendance_id ?? null,
      shift_id: row.shift_id ?? null,
      type: row.type,
      blocking: Boolean(row.blocking),
      message: row.message,
      status: row.status as PayrollExceptionStatus,
      owner_id: row.owner_id ?? null,
      owner_name: row.owner_name ?? null,
      resolution: row.resolution ?? null,
      resolution_note: row.resolution_note ?? null,
      adjustment_id: row.adjustment_id ?? null,
      resolved_by: row.resolved_by ?? null,
      resolved_by_name: row.resolved_by_name ?? null,
      resolved_at: toIsoOrNull(row.resolved_at),
      request_id: row.request_id ?? null,
      created_at: toIso(row.created_at),
      updated_at: toIso(row.updated_at),
    };
  }

  private formatAdjustmentRow(
    row: any,
    reversedByMap?: Map<string, string>
  ): PayrollAdjustmentRecord {
    const id = String(row.id);
    const reversedById = reversedByMap?.get(id) ?? row.reversed_by_id ?? null;
    return {
      id,
      period_id: row.period_id,
      original_period_id: row.original_period_id ?? null,
      routed_to_next_open_period: Boolean(
        row.original_period_id && row.original_period_id !== row.period_id
      ),
      user_id: row.user_id,
      user_name: row.user_name ?? null,
      work_date: row.work_date ? String(row.work_date).slice(0, 10) : null,
      attendance_id: row.attendance_id ?? null,
      type: row.type as PayrollAdjustmentType,
      minutes:
        row.minutes !== null && row.minutes !== undefined ? Number(row.minutes) : null,
      amount_pence:
        row.amount_pence !== null && row.amount_pence !== undefined
          ? Number(row.amount_pence)
          : null,
      payable_start_at: toIsoOrNull(row.payable_start_at),
      payable_end_at: toIsoOrNull(row.payable_end_at),
      reason: row.reason,
      created_by: row.created_by,
      created_by_name: row.created_by_name ?? null,
      reverses_id: row.reverses_id ?? null,
      is_reversed: Boolean(reversedById),
      reversed_by_id: reversedById,
      request_id: row.request_id,
      created_at: toIso(row.created_at),
    };
  }

  public async getPeriodOrThrow(periodId: string): Promise<PayrollPeriod> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_periods WHERE id = ? LIMIT 1`,
      periodId
    );
    if (rows.length === 0) {
      throw new AppError('PERIOD_NOT_FOUND', 'Payroll period not found', 404);
    }
    return formatPeriodRow(rows[0]);
  }

  /**
   * Checks whether source attendance, leave, rates, or settings changed after a period
   * was APPROVED or LOCKED. Never modifies frozen run/line/daily numbers; only sets
   * the metadata flag `data_changed_after_approval` and `data_changed_details` on the period.
   */
  public async detectDataChangedAfterApproval(period: PayrollPeriod): Promise<PayrollPeriod> {
    if (
      (period.status !== 'APPROVED' && period.status !== 'LOCKED') ||
      !period.current_run_id
    ) {
      return period;
    }

    const runRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pr.*, u.name AS calculated_by_name
       FROM payroll_runs pr
       LEFT JOIN users u ON u.id = pr.calculated_by
       WHERE pr.id = ?
       LIMIT 1`,
      period.current_run_id
    );
    if (runRows.length === 0) return period;
    const currentRun = this.formatRunSummary(runRows[0]);

    const computed = await this.runEngineWithPeriodContext({
      from_date: period.start_date,
      to_date: period.end_date,
      period,
      mode: 'period',
    });

    if (computed.combined_input_hash === currentRun.input_hash) {
      return period;
    }

    // Build concise summary of what changed without altering any frozen lines/daily pay
    const frozenLineRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pl.*, u.name AS user_name
       FROM payroll_lines pl
       LEFT JOIN users u ON u.id = pl.user_id
       WHERE pl.run_id = ?`,
      currentRun.id
    );

    const frozenByUserDate = new Map<string, { name: string; gross: number; minutes: number }>();
    for (const r of frozenLineRows) {
      const key = `${r.user_id}::${String(r.work_date).slice(0, 10)}`;
      const cur = frozenByUserDate.get(key) || {
        name: r.user_name || r.user_id,
        gross: 0,
        minutes: 0,
      };
      cur.gross += Number(r.amount_pence);
      if (r.line_type !== 'UNPAID_LEAVE' && r.line_type !== 'ABSENT') {
        cur.minutes += Number(r.minutes);
      }
      frozenByUserDate.set(key, cur);
    }

    const details: string[] = [];
    for (const g of computed.guards) {
      for (const day of g.days) {
        const key = `${day.user_id}::${day.work_date}`;
        const frozen = frozenByUserDate.get(key) || { name: g.name, gross: 0, minutes: 0 };
        if (
          frozen.gross !== day.totals.total_gross_pence ||
          frozen.minutes !== day.totals.total_paid_minutes
        ) {
          details.push(
            `${g.name} on ${day.work_date}: frozen ${frozen.gross}p (${frozen.minutes}m) vs current source ${day.totals.total_gross_pence}p (${day.totals.total_paid_minutes}m)`
          );
        }
      }
    }

    if (details.length === 0) {
      details.push(
        `Source attendance, leave, rates, or settings changed since ${period.status.toLowerCase()} run #${currentRun.run_number}`
      );
    }

    const trimmedDetails = details.slice(0, 20);
    await prisma.$executeRawUnsafe(
      `UPDATE payroll_periods
       SET data_changed_after_approval = TRUE,
           data_changed_details = ?,
           data_changed_detected_at = NOW()
       WHERE id = ?`,
      JSON.stringify(trimmedDetails),
      period.id
    );

    return {
      ...period,
      data_changed_after_approval: true,
      data_changed_details: trimmedDetails,
      data_changed_detected_at: new Date().toISOString(),
    };
  }

  /**
   * Core bridge that feeds the pure Phase B calculation engine with source data +
   * in-memory exception approvals and TIME_CORRECTION overrides (never mutating attendance),
   * then appends non-timestamp ADJUSTMENT lines deterministically.
   */
  public async runEngineWithPeriodContext(params: {
    from_date: string;
    to_date: string;
    period: PayrollPeriod;
    user_id?: string;
    branch_id?: string;
    mode: 'period' | 'daily';
  }): Promise<ComputedPeriodOrRangeResult> {
    const { from_date, to_date, period, user_id, branch_id, mode } = params;

    const baseInput = await payrollDataLoader.loadInputs({
      from_date,
      to_date,
      user_id,
      branch_id,
    });

    // Load period adjustments and resolved/ignored exceptions
    const adjRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_adjustments
       WHERE period_id = ?
       ORDER BY created_at ASC, id ASC`,
      period.id
    );
    const adjustments: PayrollAdjustmentRecord[] = adjRows.map((r) =>
      this.formatAdjustmentRow(r)
    );

    const reversedIds = new Set<string>();
    for (const a of adjustments) {
      if (a.reverses_id) reversedIds.add(a.reverses_id);
    }

    const exRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_exceptions
       WHERE period_id = ?`,
      period.id
    );
    const existingExceptions: PayrollExceptionRecord[] = exRows.map((r) =>
      this.formatExceptionRow(r)
    );
    const exByDedup = new Map<string, PayrollExceptionRecord>();
    for (const ex of existingExceptions) {
      exByDedup.set(
        buildExceptionDedupKey({
          user_id: ex.user_id,
          work_date: ex.work_date,
          attendance_id: ex.attendance_id,
          shift_id: ex.shift_id,
          type: ex.type,
        }),
        ex
      );
    }

    // Build virtual attendance list (never mutates DB!)
    const activeTimeCorrectionByAtt = new Map<string, PayrollAdjustmentRecord>();
    for (const adj of adjustments) {
      if (
        adj.type === 'TIME_CORRECTION' &&
        adj.attendance_id &&
        (adj.payable_start_at || adj.payable_end_at) &&
        !reversedIds.has(adj.id)
      ) {
        activeTimeCorrectionByAtt.set(adj.attendance_id, adj);
      }
    }

    // Track attendance IDs excluded due to resolved overlapping/unpaid decision
    const excludedAttIds = new Set<string>();
    const approvedAttByType = new Map<string, Set<string>>();
    for (const ex of existingExceptions) {
      if (!ex.attendance_id) continue;
      if (
        ex.type === 'overlapping_attendance' &&
        (ex.resolution === 'marked_unpaid' || ex.status === 'ignored')
      ) {
        excludedAttIds.add(ex.attendance_id);
      }
      if (ex.status === 'resolved' && ex.resolution === 'approved') {
        const set = approvedAttByType.get(ex.type) || new Set<string>();
        set.add(ex.attendance_id);
        approvedAttByType.set(ex.type, set);
      }
    }

    // Track raw in-progress attendances BEFORE virtual overrides so daily pay knows when a shift is still running
    const rawInProgressAttIds = new Set<string>();
    for (const att of baseInput.attendances) {
      if (!att.check_in_at || !att.check_out_at || att.status === 'checked_in') {
        rawInProgressAttIds.add(att.id);
      }
    }

    const virtualAttendances = baseInput.attendances
      .filter((att) => !excludedAttIds.has(att.id))
      .map((att) => {
        const clone = { ...att };
        const tc = activeTimeCorrectionByAtt.get(att.id);
        if (tc) {
          if (tc.payable_start_at) clone.check_in_at = tc.payable_start_at;
          if (tc.payable_end_at) clone.check_out_at = tc.payable_end_at;
          clone.system_generated = false;
          if (clone.status === 'checked_in' && clone.check_in_at && clone.check_out_at) {
            clone.status = 'present';
          }
        }
        if (approvedAttByType.get('outside_geofence')?.has(att.id)) {
          clone.geofence_authorized = true;
        }
        if (approvedAttByType.get('fraud_flag')?.has(att.id)) {
          clone.fraud_flag = false;
        }
        if (approvedAttByType.get('pending_sync_or_unverified')?.has(att.id)) {
          clone.sync_status = 'synced';
        }
        return clone;
      });

    const effectiveInput: PayrollEngineInput = {
      ...baseInput,
      attendances: virtualAttendances,
    };

    const engineOut = calculatePayroll(effectiveInput);

    // Index non-timestamp adjustments by (user_id, work_date)
    const explicitAdjustmentsByUserDate = new Map<string, PayrollAdjustmentRecord[]>();
    for (const adj of adjustments) {
      const isTimestampOverride =
        adj.type === 'TIME_CORRECTION' &&
        Boolean(adj.attendance_id) &&
        Boolean(adj.payable_start_at || adj.payable_end_at);

      // Same-period timestamp override is already applied via virtual attendance (or skipped if reversed).
      // Any other adjustment (BONUS, DEDUCTION, PREVIOUS_PERIOD_CORRECTION, ADVANCE_REPAYMENT,
      // manual minute/pence TIME_CORRECTION, or cross-period reversal) produces an explicit ADJUSTMENT line.
      if (isTimestampOverride && !adj.reverses_id) {
        continue;
      }
      if (isTimestampOverride && adj.reverses_id && adj.amount_pence === null && adj.minutes === null) {
        continue;
      }

      let targetDate = adj.work_date || period.start_date;
      if (targetDate < from_date || targetDate > to_date) {
        // If period-level adjustment was stored without date in range, anchor to period.start_date
        if (mode === 'period') {
          targetDate = period.start_date;
        } else {
          continue;
        }
      }

      const key = `${adj.user_id}::${targetDate}`;
      const list = explicitAdjustmentsByUserDate.get(key) || [];
      list.push(adj);
      explicitAdjustmentsByUserDate.set(key, list);
    }

    let grandTotalPaidMinutes = 0;
    let grandTotalGrossPence = 0;
    let grandOpenExceptions = 0;
    let totalDayCount = 0;

    const guards = engineOut.guards.map((g: PayrollGuardResult) => {
      const days: ComputedDayOutput[] = g.days.map((d: PayrollDayResult) => {
        totalDayCount++;

        const lines: ComputedLineWithAdjustment[] = d.lines.map((l) => ({
          ...l,
          line_type_extended: l.line_type,
          adjustment_id: null,
        }));

        const notes = [...d.notes];
        const explanation = [...d.explanation];

        // Classify exceptions against existing resolved/ignored records
        const openExceptions: PayrollCalculatedException[] = [];
        let hasUnresolvedInProgressClockOut = false;

        for (const ex of d.exceptions) {
          const dedupKey = buildExceptionDedupKey({
            user_id: ex.user_id,
            work_date: ex.work_date,
            attendance_id: ex.attendance_id,
            shift_id: ex.shift_id,
            type: ex.type,
          });
          const existing = exByDedup.get(dedupKey);
          if (existing && (existing.status === 'resolved' || existing.status === 'ignored')) {
            notes.push(
              `Exception ${ex.type} ${existing.status} (${existing.resolution || existing.status}): ${existing.resolution_note || ''}`.trim()
            );
          } else {
            openExceptions.push(ex);
            if (
              ex.type === 'missing_clock_out' &&
              ex.attendance_id &&
              rawInProgressAttIds.has(ex.attendance_id)
            ) {
              hasUnresolvedInProgressClockOut = true;
            }
          }
        }

        // Apply explicit adjustments for (g.user_id, d.work_date)
        let adjMinutesSum = 0;
        let adjPenceSum = 0;
        const dayAdjs = explicitAdjustmentsByUserDate.get(`${g.user_id}::${d.work_date}`) || [];

        for (const adj of dayAdjs) {
          const mins = adj.minutes ?? 0;
          let pence = adj.amount_pence;

          if (pence === null || pence === undefined) {
            // Compute from guard's resolved hourly rate on work_date using pure Phase B functions
            const rates = resolveRatesPure({
              userId: g.user_id,
              branchId: g.branch_id,
              workDate: d.work_date,
              settings: effectiveInput.settings,
              employeeRates: effectiveInput.employee_rates,
              branchRates: effectiveInput.branch_rates,
            });
            const ratePence = rates.hourly_rate_pence ?? 0;
            const sign = mins < 0 ? -1 : 1;
            pence = sign * roundLineAmountHalfUp(Math.abs(mins), ratePence);
          }

          adjMinutesSum += mins;
          adjPenceSum += pence;

          lines.push({
            user_id: g.user_id,
            work_date: d.work_date,
            attendance_id: adj.attendance_id,
            shift_id: null,
            branch_id: g.branch_id,
            line_type: 'REGULAR', // placeholder for interface compatibility
            line_type_extended: 'ADJUSTMENT',
            premium_kind: null,
            minutes: mins,
            rate_pence: 0,
            amount_pence: pence,
            is_manual: true,
            adjustment_id: adj.id,
            note: `${adj.type}${adj.reverses_id ? ' [REVERSAL]' : ''}: ${adj.reason}`,
          });

          explanation.push(
            `Adjustment (${adj.type}${adj.reverses_id ? ' reversal' : ''}): ${mins} min, ${pence >= 0 ? '+' : '-'}${Math.abs(pence)}p — ${adj.reason}`
          );
        }

        const totalPaidMinutes = d.totals.total_paid_minutes + adjMinutesSum;
        const totalGrossPence = d.totals.total_gross_pence + adjPenceSum;

        // Status rules:
        // - If open exceptions exist:
        //   - For daily pay, if the ONLY open issue on the day is an in-progress attendance (missing clock-out / checked_in),
        //     mark IN_PROGRESS so nightly job automatically picks it up on the next run!
        //   - Otherwise PENDING_REVIEW.
        // - If no open exceptions remain: PROVISIONAL.
        let dayStatus: PayrollDailyPayStatus = 'PROVISIONAL';
        if (openExceptions.length > 0) {
          const onlyInProgressMissingClockOut =
            hasUnresolvedInProgressClockOut &&
            openExceptions.every((ex) => ex.type === 'missing_clock_out');
          dayStatus =
            mode === 'daily' && onlyInProgressMissingClockOut
              ? 'IN_PROGRESS'
              : 'PENDING_REVIEW';
        }

        return {
          user_id: g.user_id,
          user_name: g.name,
          work_date: d.work_date,
          status: dayStatus,
          lines,
          raw_exceptions: d.exceptions,
          open_exceptions: openExceptions,
          notes,
          explanation,
          totals: {
            regular_minutes: d.totals.regular_minutes,
            overtime_minutes: d.totals.overtime_minutes,
            premium_minutes: d.totals.premium_minutes,
            paid_leave_minutes: d.totals.paid_leave_minutes,
            unpaid_leave_minutes: d.totals.unpaid_leave_minutes,
            absent_minutes: d.totals.absent_minutes,
            adjustment_minutes: adjMinutesSum,
            total_paid_minutes: totalPaidMinutes,
            regular_pence: d.totals.regular_pence,
            overtime_pence: d.totals.overtime_pence,
            premium_pence: d.totals.premium_pence,
            paid_leave_pence: d.totals.paid_leave_pence,
            adjustment_pence: adjPenceSum,
            total_gross_pence: totalGrossPence,
          },
        };
      });

      const guardTotals = days.reduce(
        (acc, day) => {
          acc.regular_minutes += day.totals.regular_minutes;
          acc.overtime_minutes += day.totals.overtime_minutes;
          acc.premium_minutes += day.totals.premium_minutes;
          acc.paid_leave_minutes += day.totals.paid_leave_minutes;
          acc.unpaid_leave_minutes += day.totals.unpaid_leave_minutes;
          acc.absent_minutes += day.totals.absent_minutes;
          acc.adjustment_minutes += day.totals.adjustment_minutes;
          acc.total_paid_minutes += day.totals.total_paid_minutes;
          acc.regular_pence += day.totals.regular_pence;
          acc.overtime_pence += day.totals.overtime_pence;
          acc.premium_pence += day.totals.premium_pence;
          acc.paid_leave_pence += day.totals.paid_leave_pence;
          acc.adjustment_pence += day.totals.adjustment_pence;
          acc.total_gross_pence += day.totals.total_gross_pence;
          acc.open_exception_count += day.open_exceptions.length;
          return acc;
        },
        {
          regular_minutes: 0,
          overtime_minutes: 0,
          premium_minutes: 0,
          paid_leave_minutes: 0,
          unpaid_leave_minutes: 0,
          absent_minutes: 0,
          adjustment_minutes: 0,
          total_paid_minutes: 0,
          regular_pence: 0,
          overtime_pence: 0,
          premium_pence: 0,
          paid_leave_pence: 0,
          adjustment_pence: 0,
          total_gross_pence: 0,
          open_exception_count: 0,
        }
      );

      grandTotalPaidMinutes += guardTotals.total_paid_minutes;
      grandTotalGrossPence += guardTotals.total_gross_pence;
      grandOpenExceptions += guardTotals.open_exception_count;

      return {
        user_id: g.user_id,
        name: g.name,
        email: g.email,
        branch_id: g.branch_id,
        days,
        totals: guardTotals,
      };
    });

    const combinedHash = stableHashObject({
      engine_input_hash: engineOut.input_hash,
      adjustments: adjustments.map((a) => ({
        id: a.id,
        user_id: a.user_id,
        work_date: a.work_date,
        type: a.type,
        minutes: a.minutes,
        amount_pence: a.amount_pence,
        payable_start_at: a.payable_start_at,
        payable_end_at: a.payable_end_at,
        reverses_id: a.reverses_id,
      })),
      resolved_exceptions: existingExceptions
        .filter((e) => e.status !== 'open')
        .map((e) => ({
          id: e.id,
          status: e.status,
          resolution: e.resolution,
          adjustment_id: e.adjustment_id,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    });

    return {
      from_date,
      to_date,
      settings: effectiveInput.settings,
      engine_input: effectiveInput,
      combined_input_hash: combinedHash,
      warnings: engineOut.warnings,
      guards,
      totals: {
        guard_count: guards.length,
        day_count: totalDayCount,
        total_paid_minutes: grandTotalPaidMinutes,
        total_gross_pence: grandTotalGrossPence,
        exception_count: grandOpenExceptions,
      },
    };
  }

  private async upsertDailyPayRow(params: {
    day: ComputedDayOutput;
    periodId: string;
    generatedBy: string;
    generatedByName: string;
    differsFromCalculation: boolean;
    lastCalculatedGrossPence: number | null;
    requestId: string | null;
  }): Promise<void> {
    const {
      day,
      periodId,
      generatedBy,
      generatedByName,
      differsFromCalculation,
      lastCalculatedGrossPence,
      requestId,
    } = params;

    const serialisedLines = day.lines.map((l) => ({
      line_type: l.line_type_extended || l.line_type,
      premium_kind: l.premium_kind ?? null,
      attendance_id: l.attendance_id,
      shift_id: l.shift_id,
      branch_id: l.branch_id,
      adjustment_id: l.adjustment_id ?? null,
      minutes: l.minutes,
      rate_pence: l.rate_pence,
      amount_pence: l.amount_pence,
      is_manual: l.is_manual,
      note: l.note,
    }));

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_daily_pay (
        id, user_id, work_date, period_id, status,
        regular_minutes, overtime_minutes, premium_minutes, paid_leave_minutes,
        unpaid_leave_minutes, absent_minutes, adjustment_minutes, total_paid_minutes,
        regular_pence, overtime_pence, premium_pence, paid_leave_pence,
        adjustment_pence, total_gross_pence,
        lines_json, notes_json, explanation_json,
        differs_from_calculation, last_calculated_gross_pence,
        generated_at, generated_by, generated_by_name, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        period_id = VALUES(period_id),
        status = VALUES(status),
        regular_minutes = VALUES(regular_minutes),
        overtime_minutes = VALUES(overtime_minutes),
        premium_minutes = VALUES(premium_minutes),
        paid_leave_minutes = VALUES(paid_leave_minutes),
        unpaid_leave_minutes = VALUES(unpaid_leave_minutes),
        absent_minutes = VALUES(absent_minutes),
        adjustment_minutes = VALUES(adjustment_minutes),
        total_paid_minutes = VALUES(total_paid_minutes),
        regular_pence = VALUES(regular_pence),
        overtime_pence = VALUES(overtime_pence),
        premium_pence = VALUES(premium_pence),
        paid_leave_pence = VALUES(paid_leave_pence),
        adjustment_pence = VALUES(adjustment_pence),
        total_gross_pence = VALUES(total_gross_pence),
        lines_json = VALUES(lines_json),
        notes_json = VALUES(notes_json),
        explanation_json = VALUES(explanation_json),
        differs_from_calculation = VALUES(differs_from_calculation),
        last_calculated_gross_pence = VALUES(last_calculated_gross_pence),
        generated_at = NOW(),
        generated_by = VALUES(generated_by),
        generated_by_name = VALUES(generated_by_name),
        request_id = VALUES(request_id)`,
      crypto.randomUUID(),
      day.user_id,
      day.work_date,
      periodId,
      day.status,
      day.totals.regular_minutes,
      day.totals.overtime_minutes,
      day.totals.premium_minutes,
      day.totals.paid_leave_minutes,
      day.totals.unpaid_leave_minutes,
      day.totals.absent_minutes,
      day.totals.adjustment_minutes,
      day.totals.total_paid_minutes,
      day.totals.regular_pence,
      day.totals.overtime_pence,
      day.totals.premium_pence,
      day.totals.paid_leave_pence,
      day.totals.adjustment_pence,
      day.totals.total_gross_pence,
      JSON.stringify(serialisedLines),
      JSON.stringify(day.notes),
      JSON.stringify(day.explanation),
      differsFromCalculation,
      lastCalculatedGrossPence,
      generatedBy,
      generatedByName,
      requestId
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 1. PERIODS
  // ──────────────────────────────────────────────────────────────────────────

  async listPeriods(query: ListPeriodsQuery): Promise<{
    periods: PayrollPeriod[];
    total: number;
  }> {
    await ensureUpcomingPeriods();

    const conditions: string[] = [];
    const params: any[] = [];

    if (query.status) {
      conditions.push('pp.status = ?');
      params.push(query.status);
    }
    if (query.from_date) {
      conditions.push('pp.end_date >= ?');
      params.push(query.from_date);
    }
    if (query.to_date) {
      conditions.push('pp.start_date <= ?');
      params.push(query.to_date);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) AS cnt FROM payroll_periods pp ${whereSql}`,
      ...params
    );
    const total = Number(countRows[0]?.cnt ?? 0);

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pp.* FROM payroll_periods pp
       ${whereSql}
       ORDER BY pp.start_date DESC
       LIMIT ? OFFSET ?`,
      ...params,
      query.limit,
      query.offset
    );

    const periods = rows.map(formatPeriodRow);
    if (periods.length === 0) {
      return { periods: [], total };
    }

    const periodIds = periods.map((p) => p.id);
    const placeholders = periodIds.map(() => '?').join(', ');

    const runRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pr.*, u.name AS calculated_by_name
       FROM payroll_runs pr
       LEFT JOIN users u ON u.id = pr.calculated_by
       WHERE pr.period_id IN (${placeholders}) AND pr.is_current = TRUE`,
      ...periodIds
    );
    const runByPeriod = new Map<string, PayrollRunSummary>();
    for (const r of runRows) {
      runByPeriod.set(r.period_id, this.formatRunSummary(r));
    }

    const exCountRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT period_id, COUNT(*) AS cnt
       FROM payroll_exceptions
       WHERE period_id IN (${placeholders}) AND status = 'open'
       GROUP BY period_id`,
      ...periodIds
    );
    const openExByPeriod = new Map<string, number>();
    for (const r of exCountRows) {
      openExByPeriod.set(r.period_id, Number(r.cnt));
    }

    const dailyAggRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT period_id,
              COALESCE(SUM(total_gross_pence), 0) AS total_gross_pence,
              COALESCE(SUM(CASE WHEN differs_from_calculation = TRUE THEN 1 ELSE 0 END), 0) AS changed_cnt
       FROM payroll_daily_pay
       WHERE period_id IN (${placeholders})
       GROUP BY period_id`,
      ...periodIds
    );
    const dailyByPeriod = new Map<string, { gross: number; changed: number }>();
    for (const r of dailyAggRows) {
      dailyByPeriod.set(r.period_id, {
        gross: Number(r.total_gross_pence ?? 0),
        changed: Number(r.changed_cnt ?? 0),
      });
    }

    const openQueriesByPeriod = new Map<string, number>();
    try {
      const qCountRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT period_id, COUNT(*) AS cnt
         FROM payroll_tickets
         WHERE period_id IN (${placeholders}) AND status != 'RESOLVED'
         GROUP BY period_id`,
        ...periodIds
      );
      for (const r of qCountRows) {
        openQueriesByPeriod.set(r.period_id, Number(r.cnt));
      }
    } catch {
      // Safe fallback if tickets table not mocked in older tests
    }

    for (let i = 0; i < periods.length; i++) {
      let p = periods[i];
      if (p.status === 'APPROVED' || p.status === 'LOCKED') {
        p = await this.detectDataChangedAfterApproval(p);
        periods[i] = p;
      }
      p.current_run = runByPeriod.get(p.id) ?? null;
      p.open_exception_count = openExByPeriod.get(p.id) ?? 0;
      p.open_queries_count = openQueriesByPeriod.get(p.id) ?? 0;
      const dAgg = dailyByPeriod.get(p.id);
      p.daily_totals_pence = dAgg ? dAgg.gross : 0;
      p.changed_day_count = dAgg ? dAgg.changed : 0;
    }

    return { periods, total };
  }

  async getPeriodSummary(periodId: string): Promise<{
    period: PayrollPeriod;
    current_run: PayrollRunSummary | null;
    guards: Array<{
      user_id: string;
      user_name: string | null;
      regular_minutes: number;
      overtime_minutes: number;
      premium_minutes: number;
      paid_leave_minutes: number;
      unpaid_leave_minutes: number;
      absent_minutes: number;
      adjustment_minutes: number;
      total_paid_minutes: number;
      regular_pence: number;
      overtime_pence: number;
      premium_pence: number;
      paid_leave_pence: number;
      adjustment_pence: number;
      total_gross_pence: number;
      daily_records_gross_pence: number;
    }>;
    daily_totals: Array<{
      work_date: string;
      total_paid_minutes: number;
      total_gross_pence: number;
      differs_count: number;
    }>;
    weekly_total_pence: number;
    sum_of_daily_records_pence: number;
    open_exception_count: number;
    open_queries_count: number;
    adjustments_count: number;
    approval_checklist: PayrollApprovalChecklist;
  }> {
    let period = await this.getPeriodOrThrow(periodId);
    if (period.status === 'APPROVED' || period.status === 'LOCKED') {
      period = await this.detectDataChangedAfterApproval(period);
    }

    const runRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pr.*, u.name AS calculated_by_name
       FROM payroll_runs pr
       LEFT JOIN users u ON u.id = pr.calculated_by
       WHERE pr.period_id = ? AND pr.is_current = TRUE
       LIMIT 1`,
      periodId
    );
    const currentRun = runRows.length > 0 ? this.formatRunSummary(runRows[0]) : null;

    const lineRows: any[] = currentRun
      ? await prisma.$queryRawUnsafe(
          `SELECT pl.*, u.name AS user_name
           FROM payroll_lines pl
           LEFT JOIN users u ON u.id = pl.user_id
           WHERE pl.run_id = ?
           ORDER BY pl.user_id ASC, pl.work_date ASC`,
          currentRun.id
        )
      : [];

    const dailyRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pdp.*, u.name AS user_name
       FROM payroll_daily_pay pdp
       LEFT JOIN users u ON u.id = pdp.user_id
       WHERE pdp.period_id = ?
       ORDER BY pdp.work_date ASC, pdp.user_id ASC`,
      periodId
    );

    const dailySumByGuard = new Map<string, number>();
    const dailyByDate = new Map<
      string,
      { total_paid_minutes: number; total_gross_pence: number; differs_count: number }
    >();
    let sumOfDailyPence = 0;

    for (const d of enumeratePlainDates(period.start_date, period.end_date)) {
      dailyByDate.set(d, { total_paid_minutes: 0, total_gross_pence: 0, differs_count: 0 });
    }

    for (const row of dailyRows) {
      const formatted = this.formatDailyPayRow(row);
      sumOfDailyPence += formatted.total_gross_pence;
      dailySumByGuard.set(
        formatted.user_id,
        (dailySumByGuard.get(formatted.user_id) || 0) + formatted.total_gross_pence
      );
      const bucket = dailyByDate.get(formatted.work_date) || {
        total_paid_minutes: 0,
        total_gross_pence: 0,
        differs_count: 0,
      };
      bucket.total_paid_minutes += formatted.total_paid_minutes;
      bucket.total_gross_pence += formatted.total_gross_pence;
      if (formatted.differs_from_calculation) bucket.differs_count += 1;
      dailyByDate.set(formatted.work_date, bucket);
    }

    const guardMap = new Map<string, any>();
    for (const row of lineRows) {
      const l = this.formatLineRow(row);
      let g = guardMap.get(l.user_id);
      if (!g) {
        g = {
          user_id: l.user_id,
          user_name: l.user_name,
          regular_minutes: 0,
          overtime_minutes: 0,
          premium_minutes: 0,
          paid_leave_minutes: 0,
          unpaid_leave_minutes: 0,
          absent_minutes: 0,
          adjustment_minutes: 0,
          total_paid_minutes: 0,
          regular_pence: 0,
          overtime_pence: 0,
          premium_pence: 0,
          paid_leave_pence: 0,
          adjustment_pence: 0,
          total_gross_pence: 0,
          daily_records_gross_pence: dailySumByGuard.get(l.user_id) || 0,
        };
        guardMap.set(l.user_id, g);
      }

      if (l.line_type === 'REGULAR') {
        g.regular_minutes += l.minutes;
        g.regular_pence += l.amount_pence;
        g.total_paid_minutes += l.minutes;
      } else if (l.line_type === 'OVERTIME') {
        g.overtime_minutes += l.minutes;
        g.overtime_pence += l.amount_pence;
        g.total_paid_minutes += l.minutes;
      } else if (l.line_type === 'PREMIUM') {
        g.premium_minutes += l.minutes;
        g.premium_pence += l.amount_pence;
        g.total_paid_minutes += l.minutes;
      } else if (l.line_type === 'PAID_LEAVE') {
        g.paid_leave_minutes += l.minutes;
        g.paid_leave_pence += l.amount_pence;
        g.total_paid_minutes += l.minutes;
      } else if (l.line_type === 'UNPAID_LEAVE') {
        g.unpaid_leave_minutes += l.minutes;
      } else if (l.line_type === 'ABSENT') {
        g.absent_minutes += l.minutes;
      } else if (l.line_type === 'ADJUSTMENT') {
        g.adjustment_minutes += l.minutes;
        g.adjustment_pence += l.amount_pence;
        g.total_paid_minutes += l.minutes;
      }
      g.total_gross_pence += l.amount_pence;
    }

    const exCountRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) AS cnt FROM payroll_exceptions WHERE period_id = ? AND status = 'open'`,
      periodId
    );
    const adjCountRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) AS cnt FROM payroll_adjustments WHERE period_id = ?`,
      periodId
    );

    let openQueriesCount = 0;
    try {
      const qRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS cnt FROM payroll_tickets WHERE period_id = ? AND status != 'RESOLVED'`,
        periodId
      );
      openQueriesCount = Number(qRows[0]?.cnt ?? 0);
    } catch {
      openQueriesCount = 0;
    }

    const guards = Array.from(guardMap.values()).sort((a, b) =>
      String(a.user_name || a.user_id).localeCompare(String(b.user_name || b.user_id))
    );

    const weeklyTotalPence = currentRun
      ? currentRun.totals.total_gross_pence
      : sumOfDailyPence;

    let approvalChecklist: PayrollApprovalChecklist = {
      can_approve: false,
      has_current_run: Boolean(currentRun),
      blocking_exceptions_count: Number(exCountRows[0]?.cnt ?? 0),
      open_queries_count: openQueriesCount,
      block_approval_with_open_queries: false,
      data_changed_since_last_check: false,
      reasons: [],
    };
    try {
      // Lazy require avoids circular dependency with payroll.phase-d.service.ts
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { payrollPhaseDService } = require('./payroll.phase-d.service') as {
        payrollPhaseDService: {
          evaluatePeriodApprovalReadiness: (
            p: PayrollPeriod
          ) => Promise<{ checklist: PayrollApprovalChecklist }>;
        };
      };
      const readiness = await payrollPhaseDService.evaluatePeriodApprovalReadiness(period);
      approvalChecklist = readiness.checklist;
    } catch {
      // Safe fallback in isolated mocks
    }

    return {
      period,
      current_run: currentRun,
      guards,
      daily_totals: Array.from(dailyByDate.entries()).map(([work_date, vals]) => ({
        work_date,
        ...vals,
      })),
      weekly_total_pence: weeklyTotalPence,
      sum_of_daily_records_pence: sumOfDailyPence,
      open_exception_count: Number(exCountRows[0]?.cnt ?? 0),
      open_queries_count: openQueriesCount,
      adjustments_count: Number(adjCountRows[0]?.cnt ?? 0),
      approval_checklist: approvalChecklist,
    };
  }

  async getPeriodEmployeeBreakdown(
    periodId: string,
    userId: string
  ): Promise<{
    period: PayrollPeriod;
    employee: { id: string; name: string; email: string; branch_id: string | null };
    current_run: PayrollRunSummary | null;
    days: PayrollDailyPayRecord[];
    lines: PayrollStoredLine[];
    exceptions: PayrollExceptionRecord[];
    adjustments: PayrollAdjustmentRecord[];
    weekly_total_pence: number;
  }> {
    const period = await this.getPeriodOrThrow(periodId);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, branch_id: true },
    });
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'Employee not found', 404);
    }

    const runRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pr.*, u.name AS calculated_by_name
       FROM payroll_runs pr
       LEFT JOIN users u ON u.id = pr.calculated_by
       WHERE pr.period_id = ? AND pr.is_current = TRUE
       LIMIT 1`,
      periodId
    );
    const currentRun = runRows.length > 0 ? this.formatRunSummary(runRows[0]) : null;

    const lineRows: any[] = currentRun
      ? await prisma.$queryRawUnsafe(
          `SELECT pl.*, u.name AS user_name
           FROM payroll_lines pl
           LEFT JOIN users u ON u.id = pl.user_id
           WHERE pl.run_id = ? AND pl.user_id = ?
           ORDER BY pl.work_date ASC, pl.created_at ASC`,
          currentRun.id,
          userId
        )
      : [];
    const lines = lineRows.map((r) => this.formatLineRow(r));

    const dailyRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pdp.*, u.name AS user_name
       FROM payroll_daily_pay pdp
       LEFT JOIN users u ON u.id = pdp.user_id
       WHERE pdp.period_id = ? AND pdp.user_id = ?
       ORDER BY pdp.work_date ASC`,
      periodId,
      userId
    );
    const days = dailyRows.map((r) => this.formatDailyPayRow(r));

    const exRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pe.*, u.name AS user_name, ou.name AS owner_name, ru.name AS resolved_by_name
       FROM payroll_exceptions pe
       LEFT JOIN users u ON u.id = pe.user_id
       LEFT JOIN users ou ON ou.id = pe.owner_id
       LEFT JOIN users ru ON ru.id = pe.resolved_by
       WHERE pe.period_id = ? AND pe.user_id = ?
       ORDER BY pe.work_date ASC`,
      periodId,
      userId
    );
    const exceptions = exRows.map((r) => this.formatExceptionRow(r));

    const adjustments = await this.listAdjustments({ period_id: periodId, user_id: userId });

    const weeklyTotalPence =
      lines.length > 0
        ? lines.reduce((sum, l) => sum + l.amount_pence, 0)
        : days.reduce((sum, d) => sum + d.total_gross_pence, 0);

    return {
      period,
      employee: user,
      current_run: currentRun,
      days,
      lines,
      exceptions,
      adjustments,
      weekly_total_pence: weeklyTotalPence,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. CALCULATE PERIOD & RUNS
  // ──────────────────────────────────────────────────────────────────────────

  async calculatePeriod(
    periodId: string,
    actor: PayrollActor,
    requestId: string,
    req?: Request
  ): Promise<{
    run: PayrollRunSummary;
    period: PayrollPeriod;
    changed_dates: PayrollChangedDateSummary[];
    open_exception_count: number;
    idempotent_replay: boolean;
  }> {
    // 1. Idempotency check by request_id
    const existingByReq: any[] = await prisma.$queryRawUnsafe(
      `SELECT pr.*, u.name AS calculated_by_name
       FROM payroll_runs pr
       LEFT JOIN users u ON u.id = pr.calculated_by
       WHERE pr.request_id = ?
       LIMIT 1`,
      requestId
    );
    if (existingByReq.length > 0) {
      const run = this.formatRunSummary(existingByReq[0]);
      const period = await this.getPeriodOrThrow(run.period_id);
      const exCountRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS cnt FROM payroll_exceptions WHERE period_id = ? AND status = 'open'`,
        period.id
      );
      return {
        run,
        period,
        changed_dates: run.changed_dates,
        open_exception_count: Number(exCountRows[0]?.cnt ?? 0),
        idempotent_replay: true,
      };
    }

    const period = await this.getPeriodOrThrow(periodId);
    if (period.status === 'LOCKED' || period.status === 'APPROVED') {
      throw new AppError(
        'PERIOD_LOCKED',
        `Payroll period ${period.start_date} to ${period.end_date} is ${period.status} and cannot be recalculated`,
        409
      );
    }

    // 2. Execute pure Phase B calculation engine with period context
    const computed = await this.runEngineWithPeriodContext({
      from_date: period.start_date,
      to_date: period.end_date,
      period,
      mode: 'period',
    });

    // 3. Compare against existing payroll_daily_pay records before updating them
    const existingDailyRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pdp.*, u.name AS user_name
       FROM payroll_daily_pay pdp
       LEFT JOIN users u ON u.id = pdp.user_id
       WHERE pdp.period_id = ?`,
      period.id
    );
    const existingDailyMap = new Map<string, PayrollDailyPayRecord>();
    for (const r of existingDailyRows) {
      const formatted = this.formatDailyPayRow(r);
      existingDailyMap.set(`${formatted.user_id}::${formatted.work_date}`, formatted);
    }

    const changedDates: PayrollChangedDateSummary[] = [];
    for (const g of computed.guards) {
      for (const day of g.days) {
        const prev = existingDailyMap.get(`${day.user_id}::${day.work_date}`);
        if (prev) {
          const differs =
            prev.total_gross_pence !== day.totals.total_gross_pence ||
            prev.total_paid_minutes !== day.totals.total_paid_minutes ||
            prev.status !== day.status;
          if (differs) {
            changedDates.push({
              user_id: day.user_id,
              user_name: day.user_name,
              work_date: day.work_date,
              previous_status: prev.status,
              new_status: day.status,
              previous_gross_pence: prev.total_gross_pence,
              new_gross_pence: day.totals.total_gross_pence,
              previous_paid_minutes: prev.total_paid_minutes,
              new_paid_minutes: day.totals.total_paid_minutes,
            });
          }
        }
      }
    }

    // 4. Create new run (keeping older runs in history!)
    const maxRunRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COALESCE(MAX(run_number), 0) AS max_run FROM payroll_runs WHERE period_id = ?`,
      period.id
    );
    const nextRunNumber = Number(maxRunRows[0]?.max_run ?? 0) + 1;
    const newRunId = crypto.randomUUID();

    const rulesSnapshot = {
      settings: computed.settings,
      employee_rates: computed.engine_input.employee_rates,
      branch_rates: computed.engine_input.branch_rates,
    };

    await prisma.$executeRawUnsafe(
      `UPDATE payroll_runs SET is_current = FALSE WHERE period_id = ? AND is_current = TRUE`,
      period.id
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_runs (
        id, period_id, run_number, calculated_at, calculated_by,
        rules_snapshot, input_hash, warnings_json, totals_json, changed_dates_json,
        is_current, request_id
      ) VALUES (?, ?, ?, NOW(), ?, ?, ?, ?, ?, ?, TRUE, ?)`,
      newRunId,
      period.id,
      nextRunNumber,
      actor.id,
      JSON.stringify(rulesSnapshot),
      computed.combined_input_hash,
      JSON.stringify(computed.warnings),
      JSON.stringify(computed.totals),
      JSON.stringify(changedDates),
      requestId
    );

    // 5. Persist payroll_lines for this run
    for (const g of computed.guards) {
      for (const day of g.days) {
        for (const l of day.lines) {
          await prisma.$executeRawUnsafe(
            `INSERT INTO payroll_lines (
              id, run_id, period_id, user_id, work_date,
              attendance_id, shift_id, branch_id, adjustment_id,
              line_type, premium_kind, minutes, rate_pence, amount_pence, is_manual, note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            crypto.randomUUID(),
            newRunId,
            period.id,
            l.user_id,
            l.work_date,
            l.attendance_id,
            l.shift_id,
            l.branch_id,
            l.adjustment_id ?? null,
            l.line_type_extended || l.line_type,
            l.premium_kind ?? null,
            l.minutes,
            l.rate_pence,
            l.amount_pence,
            l.is_manual,
            l.note ? String(l.note).slice(0, 500) : null
          );
        }
      }
    }

    // 6. Sync payroll_daily_pay so weekly total ALWAYS equals sum of daily records,
    //    highlighting any day that differed from its prior daily record.
    const changedKeySet = new Set(changedDates.map((c) => `${c.user_id}::${c.work_date}`));
    for (const g of computed.guards) {
      for (const day of g.days) {
        const key = `${day.user_id}::${day.work_date}`;

        await this.upsertDailyPayRow({
          day,
          periodId: period.id,
          generatedBy: actor.id,
          generatedByName: actor.name,
          differsFromCalculation: changedKeySet.has(key),
          lastCalculatedGrossPence: day.totals.total_gross_pence,
          requestId,
        });
      }
    }

    // 7. Sync payroll_exceptions (preserving resolved/ignored status, deduping cleanly)
    const emittedDedupKeys = new Set<string>();
    for (const g of computed.guards) {
      for (const day of g.days) {
        for (const ex of day.raw_exceptions) {
          const dedupKey = buildExceptionDedupKey({
            user_id: ex.user_id,
            work_date: ex.work_date,
            attendance_id: ex.attendance_id,
            shift_id: ex.shift_id,
            type: ex.type,
          });
          emittedDedupKeys.add(dedupKey);

          await prisma.$executeRawUnsafe(
            `INSERT INTO payroll_exceptions (
              id, period_id, run_id, user_id, work_date, attendance_id, shift_id,
              type, dedup_key, blocking, message, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')
            ON DUPLICATE KEY UPDATE
              run_id = VALUES(run_id),
              blocking = VALUES(blocking),
              message = VALUES(message)`,
            crypto.randomUUID(),
            period.id,
            newRunId,
            ex.user_id,
            ex.work_date,
            ex.attendance_id,
            ex.shift_id,
            ex.type,
            dedupKey,
            ex.blocking,
            ex.message.slice(0, 500)
          );
        }
      }
    }

    // Auto-clear any previously open exceptions that no longer occur (e.g. rate card added or attendance synced)
    const periodExRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, dedup_key, status FROM payroll_exceptions WHERE period_id = ? AND status = 'open'`,
      period.id
    );
    for (const row of periodExRows) {
      if (!emittedDedupKeys.has(row.dedup_key)) {
        await prisma.$executeRawUnsafe(
          `UPDATE payroll_exceptions
           SET status = 'resolved',
               resolution = 'auto_cleared',
               resolution_note = 'Cleared automatically on recalculation',
               resolved_by = ?,
               resolved_at = NOW()
           WHERE id = ? AND status = 'open'`,
          actor.id,
          row.id
        );
      }
    }

    // 8. Update period status -> IN_REVIEW (only OPEN/IN_REVIEW in Phase C) and current_run_id
    const nextStatus = period.status === 'OPEN' ? 'IN_REVIEW' : period.status;
    await prisma.$executeRawUnsafe(
      `UPDATE payroll_periods
       SET current_run_id = ?, status = ?
       WHERE id = ?`,
      newRunId,
      nextStatus,
      period.id
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_period_history (
        id, period_id, run_id, run_number, from_status, to_status,
        action, actor_id, actor_name, reason, details_json, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      period.id,
      newRunId,
      nextRunNumber,
      period.status,
      nextStatus,
      'CALCULATED',
      actor.id,
      actor.name,
      `Calculated run #${nextRunNumber}`,
      JSON.stringify({
        input_hash: computed.combined_input_hash,
        total_gross_pence: computed.totals.total_gross_pence,
        open_exception_count: computed.totals.exception_count,
      }),
      requestId
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_PERIOD_CALCULATED',
      entity: 'payroll_runs',
      entityId: newRunId,
      details: {
        period_id: period.id,
        run_number: nextRunNumber,
        input_hash: computed.combined_input_hash,
        total_gross_pence: computed.totals.total_gross_pence,
        total_paid_minutes: computed.totals.total_paid_minutes,
        open_exception_count: computed.totals.exception_count,
        changed_dates_count: changedDates.length,
        request_id: requestId,
      },
      req,
    });

    const createdRunRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pr.*, u.name AS calculated_by_name
       FROM payroll_runs pr
       LEFT JOIN users u ON u.id = pr.calculated_by
       WHERE pr.id = ?
       LIMIT 1`,
      newRunId
    );
    const updatedPeriod = await this.getPeriodOrThrow(period.id);

    return {
      run: this.formatRunSummary(createdRunRows[0]),
      period: updatedPeriod,
      changed_dates: changedDates,
      open_exception_count: computed.totals.exception_count,
      idempotent_replay: false,
    };
  }

  async getRunById(runId: string): Promise<PayrollRunDetail> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pr.*, u.name AS calculated_by_name
       FROM payroll_runs pr
       LEFT JOIN users u ON u.id = pr.calculated_by
       WHERE pr.id = ?
       LIMIT 1`,
      runId
    );
    if (rows.length === 0) {
      throw new AppError('RUN_NOT_FOUND', 'Payroll run not found', 404);
    }
    const row = rows[0];
    const summary = this.formatRunSummary(row);

    const lineRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pl.*, u.name AS user_name
       FROM payroll_lines pl
       LEFT JOIN users u ON u.id = pl.user_id
       WHERE pl.run_id = ?
       ORDER BY pl.work_date ASC, pl.user_id ASC, pl.created_at ASC`,
      runId
    );

    return {
      ...summary,
      rules_snapshot: parseJsonSafe(row.rules_snapshot, {
        settings: {} as PayrollSettings,
        employee_rates: [],
        branch_rates: [],
      }),
      lines: lineRows.map((r) => this.formatLineRow(r)),
    };
  }

  async listPeriodRuns(periodId: string): Promise<PayrollRunSummary[]> {
    await this.getPeriodOrThrow(periodId);
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pr.*, u.name AS calculated_by_name
       FROM payroll_runs pr
       LEFT JOIN users u ON u.id = pr.calculated_by
       WHERE pr.period_id = ?
       ORDER BY pr.run_number DESC`,
      periodId
    );
    return rows.map((r) => this.formatRunSummary(r));
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 3. DAILY PAY (NIGHTLY JOB & MANUAL GENERATION)
  // ──────────────────────────────────────────────────────────────────────────

  async listDailyPay(query: ListDailyPayQuery): Promise<{
    date: string | null;
    records: PayrollDailyPayRecord[];
  }> {
    const settings = await payrollService.getSettings();
    let effectiveDate: string | null = query.date ?? null;

    if (!effectiveDate && !query.from_date && !query.to_date && !query.period_id) {
      effectiveDate = addDaysPlainDate(getTodayInTimeZone(settings.timezone), -1);
    }

    const conditions: string[] = [];
    const params: any[] = [];

    if (effectiveDate) {
      conditions.push('pdp.work_date = ?');
      params.push(effectiveDate);
    } else {
      if (query.from_date) {
        conditions.push('pdp.work_date >= ?');
        params.push(query.from_date);
      }
      if (query.to_date) {
        conditions.push('pdp.work_date <= ?');
        params.push(query.to_date);
      }
    }

    if (query.user_id) {
      conditions.push('pdp.user_id = ?');
      params.push(query.user_id);
    }
    if (query.period_id) {
      conditions.push('pdp.period_id = ?');
      params.push(query.period_id);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pdp.*, u.name AS user_name
       FROM payroll_daily_pay pdp
       LEFT JOIN users u ON u.id = pdp.user_id
       ${whereSql}
       ORDER BY pdp.work_date DESC, u.name ASC, pdp.user_id ASC`,
      ...params
    );

    return {
      date: effectiveDate,
      records: rows.map((r) => this.formatDailyPayRow(r)),
    };
  }

  async generateDailyPayForDate(params: {
    date: string;
    generatedBy: string;
    generatedByName: string;
    userId?: string;
    branchId?: string;
    requestId?: string | null;
    actorForAudit?: PayrollActor;
    req?: Request;
  }): Promise<{
    date: string;
    period: PayrollPeriod;
    records: PayrollDailyPayRecord[];
    idempotent_replay: boolean;
  }> {
    const {
      date,
      generatedBy,
      generatedByName,
      userId,
      branchId,
      requestId = null,
      actorForAudit,
      req,
    } = params;

    if (requestId) {
      const existingByReq: any[] = await prisma.$queryRawUnsafe(
        `SELECT pdp.*, u.name AS user_name
         FROM payroll_daily_pay pdp
         LEFT JOIN users u ON u.id = pdp.user_id
         WHERE pdp.request_id = ? AND pdp.work_date = ?
         ORDER BY pdp.user_id ASC`,
        requestId,
        date
      );
      if (existingByReq.length > 0) {
        const period = await ensurePeriodForDate(date);
        return {
          date,
          period,
          records: existingByReq.map((r) => this.formatDailyPayRow(r)),
          idempotent_replay: true,
        };
      }
    }

    const period = await ensurePeriodForDate(date);
    if (period.status === 'LOCKED' || period.status === 'APPROVED') {
      throw new AppError(
        'PERIOD_LOCKED',
        `Cannot generate daily pay for ${date} because period ${period.start_date} to ${period.end_date} is ${period.status}`,
        409
      );
    }

    const computed = await this.runEngineWithPeriodContext({
      from_date: date,
      to_date: date,
      period,
      user_id: userId,
      branch_id: branchId,
      mode: 'daily',
    });

    for (const g of computed.guards) {
      for (const day of g.days) {
        await this.upsertDailyPayRow({
          day,
          periodId: period.id,
          generatedBy,
          generatedByName,
          differsFromCalculation: false,
          lastCalculatedGrossPence: null,
          requestId,
        });
      }
    }

    await recordAuditLog({
      userId: actorForAudit?.id ?? null,
      action: 'PAYROLL_DAILY_PAY_GENERATED',
      entity: 'payroll_daily_pay',
      entityId: `${period.id}:${date}`,
      details: {
        date,
        period_id: period.id,
        generated_by: generatedBy,
        guard_count: computed.guards.length,
        total_gross_pence: computed.totals.total_gross_pence,
        request_id: requestId,
      },
      req,
    });

    const listRes = await this.listDailyPay({ date, user_id: userId });
    emitPayrollEvent({
      type: 'daily_pay_generated',
      user_id: userId ?? null,
      work_date: date,
      period_id: period.id,
    });
    return {
      date,
      period,
      records: listRes.records,
      idempotent_replay: false,
    };
  }

  /**
   * Nightly job runner (called by cron at settings.daily_pay_generation_time, or directly in tests).
   * - Ensures upcoming 4 periods exist
   * - Generates previous day for every active guard
   * - Re-generates any earlier IN_PROGRESS days whose period is not LOCKED/APPROVED
   */
  async runNightlyDailyPayJob(targetDateOverride?: string): Promise<{
    target_date: string;
    regenerated_dates: string[];
    total_records: number;
  }> {
    const settings = await payrollService.getSettings();
    const today = getTodayInTimeZone(settings.timezone);
    await ensureUpcomingPeriods(today, settings);

    const targetDate = targetDateOverride || addDaysPlainDate(today, -1);

    // Find earlier IN_PROGRESS dates in non-locked periods
    const inProgressRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT pdp.work_date
       FROM payroll_daily_pay pdp
       JOIN payroll_periods pp ON pp.id = pdp.period_id
       WHERE pdp.status = 'IN_PROGRESS'
         AND pdp.work_date < ?
         AND pp.status NOT IN ('LOCKED', 'APPROVED')
       ORDER BY pdp.work_date ASC`,
      targetDate
    );

    const datesToProcess = Array.from(
      new Set([
        ...inProgressRows.map((r) => String(r.work_date).slice(0, 10)),
        targetDate,
      ])
    ).sort();

    let totalRecords = 0;
    const processedDates: string[] = [];

    for (const d of datesToProcess) {
      const period = await ensurePeriodForDate(d, settings);
      if (period.status === 'LOCKED' || period.status === 'APPROVED') {
        continue;
      }
      const res = await this.generateDailyPayForDate({
        date: d,
        generatedBy: 'job',
        generatedByName: 'Nightly Payroll Job',
        requestId: null,
      });
      totalRecords += res.records.length;
      processedDates.push(d);
    }

    return {
      target_date: targetDate,
      regenerated_dates: processedDates,
      total_records: totalRecords,
    };
  }

  /**
   * Branch-scoped nightly daily pay runner triggered when a branch's local time reaches
   * settings.daily_pay_generation_time in that branch's IANA time zone.
   */
  async runNightlyDailyPayJobForBranch(
    branchId: string,
    branchTimezone: string,
    targetDateOverride?: string
  ): Promise<{
    branch_id: string;
    timezone: string;
    target_date: string;
    regenerated_dates: string[];
    total_records: number;
  }> {
    const settings = await payrollService.getSettings();
    const branchToday = getTodayInTimeZone(branchTimezone);
    await ensureUpcomingPeriods(branchToday, settings);

    const targetDate = targetDateOverride || addDaysPlainDate(branchToday, -1);

    const inProgressRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT pdp.work_date
       FROM payroll_daily_pay pdp
       JOIN payroll_periods pp ON pp.id = pdp.period_id
       JOIN users u ON u.id = pdp.user_id
       WHERE pdp.status = 'IN_PROGRESS'
         AND pdp.work_date < ?
         AND u.branch_id = ?
         AND pp.status NOT IN ('LOCKED', 'APPROVED')
       ORDER BY pdp.work_date ASC`,
      targetDate,
      branchId
    );

    const datesToProcess = Array.from(
      new Set([
        ...inProgressRows.map((r) => String(r.work_date).slice(0, 10)),
        targetDate,
      ])
    ).sort();

    let totalRecords = 0;
    const processedDates: string[] = [];

    for (const d of datesToProcess) {
      const period = await ensurePeriodForDate(d, settings);
      if (period.status === 'LOCKED' || period.status === 'APPROVED') {
        continue;
      }
      const res = await this.generateDailyPayForDate({
        date: d,
        branchId,
        generatedBy: 'job',
        generatedByName: 'Nightly Payroll Job',
        requestId: null,
      });
      totalRecords += res.records.length;
      processedDates.push(d);
    }

    return {
      branch_id: branchId,
      timezone: branchTimezone,
      target_date: targetDate,
      regenerated_dates: processedDates,
      total_records: totalRecords,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 4. EXCEPTIONS (LIST, FILTER, ASSIGN OWNER, RESOLVE / IGNORE)
  // ──────────────────────────────────────────────────────────────────────────

  async listExceptions(query: ListExceptionsQuery): Promise<PayrollExceptionRecord[]> {
    const conditions: string[] = [];
    const params: any[] = [];

    if (query.status) {
      conditions.push('pe.status = ?');
      params.push(query.status);
    }
    if (query.type) {
      conditions.push('pe.type = ?');
      params.push(query.type);
    }
    if (query.user_id) {
      conditions.push('pe.user_id = ?');
      params.push(query.user_id);
    }
    if (query.period_id) {
      conditions.push('pe.period_id = ?');
      params.push(query.period_id);
    }
    if (query.work_date) {
      conditions.push('pe.work_date = ?');
      params.push(query.work_date);
    }
    if (query.blocking !== undefined) {
      conditions.push('pe.blocking = ?');
      params.push(query.blocking);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pe.*,
              pp.start_date AS period_start_date,
              pp.end_date AS period_end_date,
              u.name AS user_name,
              ou.name AS owner_name,
              ru.name AS resolved_by_name
       FROM payroll_exceptions pe
       LEFT JOIN payroll_periods pp ON pp.id = pe.period_id
       LEFT JOIN users u ON u.id = pe.user_id
       LEFT JOIN users ou ON ou.id = pe.owner_id
       LEFT JOIN users ru ON ru.id = pe.resolved_by
       ${whereSql}
       ORDER BY pe.work_date DESC, pe.created_at DESC`,
      ...params
    );

    return rows.map((r) => this.formatExceptionRow(r));
  }

  async resolveException(
    exceptionId: string,
    actor: PayrollActor,
    input: ResolveExceptionInput,
    req?: Request
  ): Promise<{
    exception: PayrollExceptionRecord;
    adjustment: PayrollAdjustmentRecord | null;
    idempotent_replay: boolean;
  }> {
    // Idempotency check
    const existingByReq: any[] = await prisma.$queryRawUnsafe(
      `SELECT pe.*, pp.start_date AS period_start_date, pp.end_date AS period_end_date,
              u.name AS user_name, ou.name AS owner_name, ru.name AS resolved_by_name
       FROM payroll_exceptions pe
       LEFT JOIN payroll_periods pp ON pp.id = pe.period_id
       LEFT JOIN users u ON u.id = pe.user_id
       LEFT JOIN users ou ON ou.id = pe.owner_id
       LEFT JOIN users ru ON ru.id = pe.resolved_by
       WHERE pe.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existingByReq.length > 0) {
      const formatted = this.formatExceptionRow(existingByReq[0]);
      let linkedAdj: PayrollAdjustmentRecord | null = null;
      if (formatted.adjustment_id) {
        const adjRows: any[] = await prisma.$queryRawUnsafe(
          `SELECT * FROM payroll_adjustments WHERE id = ? LIMIT 1`,
          formatted.adjustment_id
        );
        if (adjRows.length > 0) linkedAdj = this.formatAdjustmentRow(adjRows[0]);
      }
      return { exception: formatted, adjustment: linkedAdj, idempotent_replay: true };
    }

    const exRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_exceptions WHERE id = ? LIMIT 1`,
      exceptionId
    );
    if (exRows.length === 0) {
      throw new AppError('EXCEPTION_NOT_FOUND', 'Payroll exception not found', 404);
    }
    const existing = this.formatExceptionRow(exRows[0]);
    const period = await this.getPeriodOrThrow(existing.period_id);

    if (period.status === 'LOCKED' || period.status === 'APPROVED') {
      throw new AppError(
        'PERIOD_LOCKED',
        `Cannot resolve exceptions in a ${period.status} payroll period`,
        409
      );
    }

    if (input.owner_id) {
      const owner = await prisma.user.findUnique({
        where: { id: input.owner_id },
        select: { id: true },
      });
      if (!owner) {
        throw new AppError('OWNER_NOT_FOUND', 'Assigned owner user not found', 404);
      }
    }

    const note = (input.resolution_note || input.reason || '').trim() || null;
    const action = input.action;

    // Assignment-only update
    if (action === 'assign' || (!action && !input.status && input.owner_id !== undefined)) {
      await prisma.$executeRawUnsafe(
        `UPDATE payroll_exceptions
         SET owner_id = ?, request_id = ?
         WHERE id = ?`,
        input.owner_id ?? null,
        input.request_id,
        exceptionId
      );

      await recordAuditLog({
        userId: actor.id,
        action: 'PAYROLL_EXCEPTION_ASSIGNED',
        entity: 'payroll_exceptions',
        entityId: exceptionId,
        details: {
          owner_id: input.owner_id ?? null,
          request_id: input.request_id,
        },
        req,
      });

      const updated = (await this.listExceptions({ period_id: existing.period_id })).find(
        (e) => e.id === exceptionId
      )!;
      return { exception: updated, adjustment: null, idempotent_replay: false };
    }

    // Validate action compatibility with exception type
    let newStatus: PayrollExceptionStatus = input.status || 'resolved';
    let resolutionCode: string = action || newStatus;
    let createdAdjustment: PayrollAdjustmentRecord | null = null;

    if (action === 'ignore' || input.status === 'ignored') {
      newStatus = 'ignored';
      resolutionCode = 'ignored';
    } else if (action === 'set_payable_time') {
      if (
        existing.type !== 'missing_clock_out' &&
        existing.type !== 'system_generated_clock_out'
      ) {
        throw new AppError(
          'INVALID_RESOLUTION_ACTION',
          `Action 'set_payable_time' is only valid for missing_clock_out or system_generated_clock_out`,
          400
        );
      }
      if (!existing.attendance_id) {
        throw new AppError(
          'ATTENDANCE_ID_MISSING',
          'Cannot create TIME_CORRECTION because exception has no attendance_id',
          400
        );
      }

      // Verify payable_end_at > check_in_at (without mutating attendance!)
      const att = await prisma.attendance.findUnique({
        where: { id: existing.attendance_id },
        select: { id: true, check_in_at: true },
      });
      const effectiveStart = input.payable_start_at || (att?.check_in_at ? att.check_in_at.toISOString() : null);
      if (effectiveStart && input.payable_end_at! <= effectiveStart) {
        throw new AppError(
          'INVALID_PAYABLE_TIME',
          'payable_end_at must be strictly after the attendance clock-in / payable_start_at',
          400
        );
      }

      // Compute exact minutes & pence via Phase B engine for traceability on the adjustment
      createdAdjustment = await this.createAdjustment(
        actor,
        {
          request_id: `${input.request_id}:time_correction`,
          period_id: existing.period_id,
          user_id: existing.user_id,
          work_date: existing.work_date,
          attendance_id: existing.attendance_id,
          type: 'TIME_CORRECTION',
          minutes: null,
          amount_pence: null,
          payable_start_at: input.payable_start_at ?? null,
          payable_end_at: input.payable_end_at ?? null,
          reason: note || `Resolved ${existing.type} with payable end time`,
        },
        req
      );

      newStatus = 'resolved';
      resolutionCode = 'set_payable_time';
    } else if (action === 'approve_overtime') {
      if (
        existing.type !== 'extra_time_above_limit' &&
        existing.type !== 'extra_time_not_allowed'
      ) {
        throw new AppError(
          'INVALID_RESOLUTION_ACTION',
          `Action 'approve_overtime' is only valid for extra_time_above_limit or extra_time_not_allowed`,
          400
        );
      }
      if (!existing.attendance_id) {
        throw new AppError(
          'ATTENDANCE_ID_MISSING',
          'Cannot approve overtime because exception has no attendance_id',
          400
        );
      }

      // Use the Phase B engine (never duplicating rules!) to calculate the exact extra overtime delta
      const dayInput = await payrollDataLoader.loadInputs({
        from_date: existing.work_date,
        to_date: existing.work_date,
        user_id: existing.user_id,
      });
      const baseOut = calculatePayroll(dayInput);
      const uncappedInput: PayrollEngineInput = {
        ...dayInput,
        shifts: dayInput.shifts.map((s) =>
          s.id === existing.shift_id
            ? { ...s, overtime_enabled: true, overtime_limit_hours: 24 }
            : s
        ),
      };
      const uncappedOut = calculatePayroll(uncappedInput);

      const baseAttLines = (baseOut.guards[0]?.days[0]?.lines || []).filter(
        (l) => l.attendance_id === existing.attendance_id
      );
      const uncappedAttLines = (uncappedOut.guards[0]?.days[0]?.lines || []).filter(
        (l) => l.attendance_id === existing.attendance_id
      );

      const baseMin = baseAttLines.reduce((s, l) => s + l.minutes, 0);
      const basePence = baseAttLines.reduce((s, l) => s + l.amount_pence, 0);
      const uncappedMin = uncappedAttLines.reduce((s, l) => s + l.minutes, 0);
      const uncappedPence = uncappedAttLines.reduce((s, l) => s + l.amount_pence, 0);

      const deltaMinutes = Math.max(0, uncappedMin - baseMin);
      const deltaPence = Math.max(0, uncappedPence - basePence);

      createdAdjustment = await this.createAdjustment(
        actor,
        {
          request_id: `${input.request_id}:approve_overtime`,
          period_id: existing.period_id,
          user_id: existing.user_id,
          work_date: existing.work_date,
          attendance_id: existing.attendance_id,
          type: 'TIME_CORRECTION',
          minutes: deltaMinutes,
          amount_pence: deltaPence,
          payable_start_at: null,
          payable_end_at: null,
          reason: note || `Approved extra overtime (${deltaMinutes} min)`,
        },
        req
      );

      newStatus = 'resolved';
      resolutionCode = 'approved_overtime';
    } else if (action === 'approve') {
      newStatus = 'resolved';
      resolutionCode = 'approved';
    } else if (action === 'mark_unpaid' || action === 'confirm_unpaid') {
      newStatus = 'resolved';
      resolutionCode = action === 'confirm_unpaid' ? 'confirmed_unpaid' : 'marked_unpaid';
    }

    await prisma.$executeRawUnsafe(
      `UPDATE payroll_exceptions
       SET status = ?,
           owner_id = COALESCE(?, owner_id),
           resolution = ?,
           resolution_note = ?,
           adjustment_id = COALESCE(?, adjustment_id),
           resolved_by = ?,
           resolved_at = NOW(),
           request_id = ?
       WHERE id = ?`,
      newStatus,
      input.owner_id !== undefined ? input.owner_id : null,
      resolutionCode,
      note,
      createdAdjustment?.id ?? null,
      actor.id,
      input.request_id,
      exceptionId
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_EXCEPTION_RESOLVED',
      entity: 'payroll_exceptions',
      entityId: exceptionId,
      details: {
        type: existing.type,
        period_id: existing.period_id,
        user_id: existing.user_id,
        work_date: existing.work_date,
        status: newStatus,
        resolution: resolutionCode,
        resolution_note: note,
        adjustment_id: createdAdjustment?.id ?? null,
        request_id: input.request_id,
      },
      req,
    });

    const updatedRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pe.*, pp.start_date AS period_start_date, pp.end_date AS period_end_date,
              u.name AS user_name, ou.name AS owner_name, ru.name AS resolved_by_name
       FROM payroll_exceptions pe
       LEFT JOIN payroll_periods pp ON pp.id = pe.period_id
       LEFT JOIN users u ON u.id = pe.user_id
       LEFT JOIN users ou ON ou.id = pe.owner_id
       LEFT JOIN users ru ON ru.id = pe.resolved_by
       WHERE pe.id = ?
       LIMIT 1`,
      exceptionId
    );

    return {
      exception: this.formatExceptionRow(updatedRows[0]),
      adjustment: createdAdjustment,
      idempotent_replay: false,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 5. ADJUSTMENTS (IMMUTABLE APPEND-ONLY + REVERSALS + LOCKED PERIOD GUARD)
  // ──────────────────────────────────────────────────────────────────────────

  async listAdjustments(query: ListAdjustmentsQuery): Promise<PayrollAdjustmentRecord[]> {
    const conditions: string[] = [];
    const params: any[] = [];

    if (query.period_id) {
      conditions.push('pa.period_id = ?');
      params.push(query.period_id);
    }
    if (query.user_id) {
      conditions.push('pa.user_id = ?');
      params.push(query.user_id);
    }
    if (query.type) {
      conditions.push('pa.type = ?');
      params.push(query.type);
    }
    if (query.work_date) {
      conditions.push('pa.work_date = ?');
      params.push(query.work_date);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pa.*, u.name AS user_name, cu.name AS created_by_name
       FROM payroll_adjustments pa
       LEFT JOIN users u ON u.id = pa.user_id
       LEFT JOIN users cu ON cu.id = pa.created_by
       ${whereSql}
       ORDER BY pa.created_at DESC`,
      ...params
    );

    const reversedByMap = new Map<string, string>();
    for (const r of rows) {
      if (r.reverses_id) {
        reversedByMap.set(String(r.reverses_id), String(r.id));
      }
    }
    // Also check reversals that may have been routed to another period
    if (rows.length > 0) {
      const ids = rows.map((r) => String(r.id));
      const placeholders = ids.map(() => '?').join(', ');
      const revRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT id, reverses_id FROM payroll_adjustments WHERE reverses_id IN (${placeholders})`,
        ...ids
      );
      for (const rr of revRows) {
        reversedByMap.set(String(rr.reverses_id), String(rr.id));
      }
    }

    return rows.map((r) => this.formatAdjustmentRow(r, reversedByMap));
  }

  async createAdjustment(
    actor: PayrollActor,
    input: CreateAdjustmentInput,
    req?: Request
  ): Promise<PayrollAdjustmentRecord> {
    // 1. Idempotency check
    const existingByReq: any[] = await prisma.$queryRawUnsafe(
      `SELECT pa.*, u.name AS user_name, cu.name AS created_by_name
       FROM payroll_adjustments pa
       LEFT JOIN users u ON u.id = pa.user_id
       LEFT JOIN users cu ON cu.id = pa.created_by
       WHERE pa.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existingByReq.length > 0) {
      return this.formatAdjustmentRow(existingByReq[0]);
    }

    const user = await prisma.user.findUnique({
      where: { id: input.user_id },
      select: { id: true, name: true },
    });
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'Employee not found', 404);
    }

    const settings = await payrollService.getSettings();

    // 2. Resolve target period
    let requestedPeriod: PayrollPeriod;
    if (input.period_id) {
      requestedPeriod = await this.getPeriodOrThrow(input.period_id);
    } else if (input.work_date) {
      requestedPeriod = await ensurePeriodForDate(input.work_date, settings);
    } else {
      const today = getTodayInTimeZone(settings.timezone);
      requestedPeriod = await ensurePeriodForDate(today, settings);
    }

    // 3. Locked-period routing rule:
    // An adjustment for a locked (or approved) period goes into the next open period.
    let targetPeriod = requestedPeriod;
    let originalPeriodId: string | null = null;
    let effectiveWorkDate = input.work_date || requestedPeriod.start_date;

    if (requestedPeriod.status === 'LOCKED' || requestedPeriod.status === 'APPROVED') {
      originalPeriodId = requestedPeriod.id;
      targetPeriod = await getNextOpenPeriodAfter(requestedPeriod.end_date, settings);
      effectiveWorkDate = targetPeriod.start_date;
    }

    // Normalize deduction / advance repayment sign to negative pence
    let normalizedAmountPence = input.amount_pence ?? null;
    if (
      normalizedAmountPence !== null &&
      (input.type === 'DEDUCTION' || input.type === 'ADVANCE_REPAYMENT')
    ) {
      normalizedAmountPence = -Math.abs(normalizedAmountPence);
    }

    // If timestamp-based TIME_CORRECTION was routed from a locked period to next open period,
    // evaluate its exact pay with the Phase B engine on its original date so the next open period pays it.
    let normalizedMinutes = input.minutes ?? null;
    let payableStartAt = input.payable_start_at ?? null;
    let payableEndAt = input.payable_end_at ?? null;

    if (
      originalPeriodId &&
      input.type === 'TIME_CORRECTION' &&
      input.attendance_id &&
      (payableStartAt || payableEndAt) &&
      normalizedAmountPence === null
    ) {
      const origDate = input.work_date || requestedPeriod.start_date;
      const dayInput = await payrollDataLoader.loadInputs({
        from_date: origDate,
        to_date: origDate,
        user_id: input.user_id,
      });
      const overriddenInput: PayrollEngineInput = {
        ...dayInput,
        attendances: dayInput.attendances.map((a) =>
          a.id === input.attendance_id
            ? {
                ...a,
                check_in_at: payableStartAt || a.check_in_at,
                check_out_at: payableEndAt || a.check_out_at,
                system_generated: false,
                status: 'present',
              }
            : a
        ),
      };
      const calc = calculatePayroll(overriddenInput);
      const attLines = (calc.guards[0]?.days[0]?.lines || []).filter(
        (l) => l.attendance_id === input.attendance_id
      );
      normalizedMinutes = attLines.reduce((s, l) => s + l.minutes, 0);
      normalizedAmountPence = attLines.reduce((s, l) => s + l.amount_pence, 0);
      payableStartAt = null;
      payableEndAt = null;
    }

    const newId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_adjustments (
        id, period_id, original_period_id, user_id, work_date, attendance_id,
        type, minutes, amount_pence, payable_start_at, payable_end_at,
        reason, created_by, reverses_id, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      newId,
      targetPeriod.id,
      originalPeriodId,
      input.user_id,
      effectiveWorkDate,
      input.attendance_id ?? null,
      input.type,
      normalizedMinutes,
      normalizedAmountPence,
      payableStartAt ? new Date(payableStartAt) : null,
      payableEndAt ? new Date(payableEndAt) : null,
      input.reason,
      actor.id,
      input.request_id
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_ADJUSTMENT_CREATED',
      entity: 'payroll_adjustments',
      entityId: newId,
      details: {
        period_id: targetPeriod.id,
        original_period_id: originalPeriodId,
        routed_to_next_open_period: Boolean(originalPeriodId),
        target_user_id: input.user_id,
        work_date: effectiveWorkDate,
        type: input.type,
        minutes: normalizedMinutes,
        amount_pence: normalizedAmountPence,
        reason: input.reason,
        request_id: input.request_id,
      },
      req,
    });

    const createdRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pa.*, u.name AS user_name, cu.name AS created_by_name
       FROM payroll_adjustments pa
       LEFT JOIN users u ON u.id = pa.user_id
       LEFT JOIN users cu ON cu.id = pa.created_by
       WHERE pa.id = ?
       LIMIT 1`,
      newId
    );
    return this.formatAdjustmentRow(createdRows[0]);
  }

  async reverseAdjustment(
    adjustmentId: string,
    actor: PayrollActor,
    input: ReverseAdjustmentInput,
    req?: Request
  ): Promise<PayrollAdjustmentRecord> {
    // 1. Idempotency check
    const existingByReq: any[] = await prisma.$queryRawUnsafe(
      `SELECT pa.*, u.name AS user_name, cu.name AS created_by_name
       FROM payroll_adjustments pa
       LEFT JOIN users u ON u.id = pa.user_id
       LEFT JOIN users cu ON cu.id = pa.created_by
       WHERE pa.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existingByReq.length > 0) {
      return this.formatAdjustmentRow(existingByReq[0]);
    }

    const origRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pa.*, u.name AS user_name, cu.name AS created_by_name
       FROM payroll_adjustments pa
       LEFT JOIN users u ON u.id = pa.user_id
       LEFT JOIN users cu ON cu.id = pa.created_by
       WHERE pa.id = ?
       LIMIT 1`,
      adjustmentId
    );
    if (origRows.length === 0) {
      throw new AppError('ADJUSTMENT_NOT_FOUND', 'Payroll adjustment not found', 404);
    }
    const original = this.formatAdjustmentRow(origRows[0]);

    // Prevent reversing an already-reversed adjustment
    const existingRev: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_adjustments WHERE reverses_id = ? LIMIT 1`,
      original.id
    );
    if (existingRev.length > 0) {
      throw new AppError(
        'ADJUSTMENT_ALREADY_REVERSED',
        'This payroll adjustment has already been reversed',
        409
      );
    }

    const settings = await payrollService.getSettings();
    const origPeriod = await this.getPeriodOrThrow(original.period_id);

    let targetPeriod = origPeriod;
    let originalPeriodId: string | null = null;
    let effectiveWorkDate = original.work_date || origPeriod.start_date;

    if (origPeriod.status === 'LOCKED' || origPeriod.status === 'APPROVED') {
      originalPeriodId = origPeriod.id;
      targetPeriod = await getNextOpenPeriodAfter(origPeriod.end_date, settings);
      effectiveWorkDate = targetPeriod.start_date;
    }

    let revMinutes = original.minutes !== null ? -original.minutes : null;
    let revAmountPence = original.amount_pence !== null ? -original.amount_pence : null;

    // If original was a timestamp-based TIME_CORRECTION (stored with null amount_pence) in a LOCKED period,
    // determine its paid lines in that locked period (or via engine) so the reversal in the next open period negates them.
    if (
      originalPeriodId &&
      original.type === 'TIME_CORRECTION' &&
      original.attendance_id &&
      revAmountPence === null
    ) {
      if (origPeriod.current_run_id) {
        const lineRows: any[] = await prisma.$queryRawUnsafe(
          `SELECT minutes, amount_pence FROM payroll_lines
           WHERE run_id = ? AND attendance_id = ?`,
          origPeriod.current_run_id,
          original.attendance_id
        );
        if (lineRows.length > 0) {
          revMinutes = -lineRows.reduce((s, r) => s + Number(r.minutes), 0);
          revAmountPence = -lineRows.reduce((s, r) => s + Number(r.amount_pence), 0);
        }
      }
      if (revAmountPence === null && (original.payable_start_at || original.payable_end_at)) {
        const origDate = original.work_date || origPeriod.start_date;
        const dayInput = await payrollDataLoader.loadInputs({
          from_date: origDate,
          to_date: origDate,
          user_id: original.user_id,
        });
        const overriddenInput: PayrollEngineInput = {
          ...dayInput,
          attendances: dayInput.attendances.map((a) =>
            a.id === original.attendance_id
              ? {
                  ...a,
                  check_in_at: original.payable_start_at || a.check_in_at,
                  check_out_at: original.payable_end_at || a.check_out_at,
                  system_generated: false,
                  status: 'present',
                }
              : a
          ),
        };
        const calc = calculatePayroll(overriddenInput);
        const attLines = (calc.guards[0]?.days[0]?.lines || []).filter(
          (l) => l.attendance_id === original.attendance_id
        );
        revMinutes = -attLines.reduce((s, l) => s + l.minutes, 0);
        revAmountPence = -attLines.reduce((s, l) => s + l.amount_pence, 0);
      }
    }

    const revId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_adjustments (
        id, period_id, original_period_id, user_id, work_date, attendance_id,
        type, minutes, amount_pence, payable_start_at, payable_end_at,
        reason, created_by, reverses_id, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      revId,
      targetPeriod.id,
      originalPeriodId,
      original.user_id,
      effectiveWorkDate,
      original.attendance_id,
      original.type,
      revMinutes,
      revAmountPence,
      null,
      null,
      `Reversal of ${original.id}: ${input.reason}`.slice(0, 500),
      actor.id,
      original.id,
      input.request_id
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_ADJUSTMENT_REVERSED',
      entity: 'payroll_adjustments',
      entityId: revId,
      details: {
        reverses_id: original.id,
        period_id: targetPeriod.id,
        original_period_id: originalPeriodId,
        routed_to_next_open_period: Boolean(originalPeriodId),
        target_user_id: original.user_id,
        minutes: revMinutes,
        amount_pence: revAmountPence,
        reason: input.reason,
        request_id: input.request_id,
      },
      req,
    });

    const createdRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pa.*, u.name AS user_name, cu.name AS created_by_name
       FROM payroll_adjustments pa
       LEFT JOIN users u ON u.id = pa.user_id
       LEFT JOIN users cu ON cu.id = pa.created_by
       WHERE pa.id = ?
       LIMIT 1`,
      revId
    );
    return this.formatAdjustmentRow(createdRows[0]);
  }
}

export const payrollPhaseCService = new PayrollPhaseCService();
