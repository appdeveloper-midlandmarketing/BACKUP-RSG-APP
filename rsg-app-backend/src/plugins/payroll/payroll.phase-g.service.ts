import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Request } from 'express';
import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { roundLineAmountHalfUp } from './payroll.engine';
import { applyFrozenHeaderRowToXlsx } from './payroll.export.zip';
import {
  buildStyledSheet,
  hoursCell,
  minutesToFixedHours,
  moneyCell,
  penceToFixedPounds,
  sanitizeSpreadsheetText,
  textCell,
  type CellSpec,
} from './payroll.phase-f.service';
import { getTodayInTimeZone, payrollService, type PayrollActor } from './payroll.service';
import { enumeratePlainDates, getWeekdayNamePlainDate } from './payroll.timezone';
import type {
  BillingDayStatus,
  BillingVarianceCategory,
  PayrollBillingBranchSummary,
  PayrollBillingDayHistoryEntry,
  PayrollBillingDaySummary,
  PayrollBillingSummaryResponse,
  PayrollClientContractRecord,
  PayrollExportFormat,
  PayrollExportRecord,
  PayrollPeriodStatus,
  WeekdayName,
} from './types';
import type {
  BillingExplanationInput,
  BillingExportQuery,
  BillingExtraHoursInput,
  BillingSummaryQuery,
  CreateBillingContractInput,
  ListBillingContractsQuery,
  ListBillingExportsQuery,
} from './payroll.validation';

const DEFAULT_COMPANY_NAME = process.env.COMPANY_NAME || 'Region Security Guarding';
const EXPORTS_DIR = path.resolve(process.cwd(), 'uploads/payroll/exports');
const VALID_WORKED_LINE_TYPES = new Set(['REGULAR', 'OVERTIME', 'PREMIUM']);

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

function getMonthDateRange(month: string): { from: string; to: string } {
  const [yStr, mStr] = month.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${yStr}-${mStr}-01`,
    to: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

function contractMinutesForWeekday(
  contract: PayrollClientContractRecord,
  weekday: WeekdayName
): number {
  switch (weekday) {
    case 'monday':
      return contract.mon_minutes;
    case 'tuesday':
      return contract.tue_minutes;
    case 'wednesday':
      return contract.wed_minutes;
    case 'thursday':
      return contract.thu_minutes;
    case 'friday':
      return contract.fri_minutes;
    case 'saturday':
      return contract.sat_minutes;
    case 'sunday':
    default:
      return contract.sun_minutes;
  }
}

export class PayrollPhaseGService {
  private formatContractRow(row: any): PayrollClientContractRecord {
    return {
      id: row.id,
      branch_id: row.branch_id,
      branch_name: row.branch_name ?? null,
      client_id: row.client_id ?? null,
      client_name: row.client_name ?? null,
      client_rate_pence: Number(row.client_rate_pence ?? 0),
      currency: row.currency || 'GBP',
      mon_minutes: Number(row.mon_minutes ?? 0),
      tue_minutes: Number(row.tue_minutes ?? 0),
      wed_minutes: Number(row.wed_minutes ?? 0),
      thu_minutes: Number(row.thu_minutes ?? 0),
      fri_minutes: Number(row.fri_minutes ?? 0),
      sat_minutes: Number(row.sat_minutes ?? 0),
      sun_minutes: Number(row.sun_minutes ?? 0),
      effective_from: String(row.effective_from).slice(0, 10),
      reason: String(row.reason || ''),
      created_by: row.created_by,
      created_by_name: row.resolved_created_by_name ?? row.created_by_name ?? null,
      request_id: row.request_id,
      created_at: toIso(row.created_at),
    };
  }

  private formatDayHistoryRow(row: any): PayrollBillingDayHistoryEntry {
    return {
      id: row.id,
      branch_id: row.branch_id,
      work_date: String(row.work_date).slice(0, 10),
      action: row.action,
      category: (row.category as BillingVarianceCategory | null) ?? null,
      minutes: row.minutes !== null && row.minutes !== undefined ? Number(row.minutes) : null,
      note: String(row.note || ''),
      worked_minutes_snapshot:
        row.worked_minutes_snapshot !== null && row.worked_minutes_snapshot !== undefined
          ? Number(row.worked_minutes_snapshot)
          : null,
      contracted_minutes_snapshot:
        row.contracted_minutes_snapshot !== null && row.contracted_minutes_snapshot !== undefined
          ? Number(row.contracted_minutes_snapshot)
          : null,
      actor_id: row.actor_id,
      actor_name: row.resolved_actor_name ?? row.actor_name ?? null,
      request_id: row.request_id,
      created_at: toIso(row.created_at),
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 1. CLIENT BILLING CONTRACTS (PER BRANCH, APPEND-ONLY WITH HISTORY)
  // ──────────────────────────────────────────────────────────────────────────

  private async getBillingConfig(): Promise<{ timezone: string; currency: string }> {
    try {
      const settings = await payrollService.getSettings();
      return {
        timezone: settings.timezone || 'Europe/London',
        currency: settings.currency || 'GBP',
      };
    } catch {
      return {
        timezone: 'Europe/London',
        currency: 'GBP',
      };
    }
  }

  async listContracts(query: ListBillingContractsQuery): Promise<{
    as_of: string;
    branches: Array<{
      branch_id: string;
      branch_name: string;
      client_id: string | null;
      client_name: string | null;
      active_contract: PayrollClientContractRecord | null;
      history_count: number;
    }>;
  }> {
    const config = await this.getBillingConfig();
    const asOf = query.as_of || getTodayInTimeZone(config.timezone);
    const clientFilter = query.clientId || query.client_id;
    const branchFilter = query.branchId || query.branch_id;

    const conditions = ['b.deleted_at IS NULL'];
    const params: any[] = [];
    if (clientFilter) {
      conditions.push('b.client_id = ?');
      params.push(clientFilter);
    }
    if (branchFilter) {
      conditions.push('b.id = ?');
      params.push(branchFilter);
    }

    const branchRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT b.id, b.name, b.client_id, c.name AS client_name
       FROM branches b
       LEFT JOIN clients c ON c.id = b.client_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY c.name ASC, b.name ASC`,
      ...params
    );

    if (branchRows.length === 0) {
      return { as_of: asOf, branches: [] };
    }

    const branchIds = branchRows.map((b) => String(b.id));
    const placeholders = branchIds.map(() => '?').join(', ');
    const contractRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pcc.*,
              b.name AS branch_name,
              c.name AS client_name,
              COALESCE(pcc.created_by_name, u.name) AS resolved_created_by_name
       FROM payroll_client_contracts pcc
       LEFT JOIN branches b ON b.id = pcc.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users u ON u.id = pcc.created_by
       WHERE pcc.branch_id IN (${placeholders})
       ORDER BY pcc.effective_from DESC, pcc.created_at DESC`,
      ...branchIds
    );

    const contractsByBranch = new Map<string, PayrollClientContractRecord[]>();
    for (const row of contractRows) {
      const formatted = this.formatContractRow(row);
      const list = contractsByBranch.get(formatted.branch_id) || [];
      list.push(formatted);
      contractsByBranch.set(formatted.branch_id, list);
    }

    const branches = branchRows.map((b) => {
      const list = contractsByBranch.get(String(b.id)) || [];
      const active = list.find((c) => c.effective_from <= asOf) || null;
      return {
        branch_id: String(b.id),
        branch_name: String(b.name),
        client_id: b.client_id ? String(b.client_id) : null,
        client_name: b.client_name ? String(b.client_name) : null,
        active_contract: active,
        history_count: list.length,
      };
    });

    return { as_of: asOf, branches };
  }

  async getBranchContractHistory(branchId: string): Promise<{
    branch: { id: string; name: string; client_id: string | null; client_name: string | null };
    history: PayrollClientContractRecord[];
  }> {
    const bRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT b.id, b.name, b.client_id, c.name AS client_name
       FROM branches b
       LEFT JOIN clients c ON c.id = b.client_id
       WHERE b.id = ? AND b.deleted_at IS NULL
       LIMIT 1`,
      branchId
    );
    if (bRows.length === 0) {
      throw new AppError('BRANCH_NOT_FOUND', 'Branch not found', 404);
    }

    const contractRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pcc.*,
              b.name AS branch_name,
              c.name AS client_name,
              COALESCE(pcc.created_by_name, u.name) AS resolved_created_by_name
       FROM payroll_client_contracts pcc
       LEFT JOIN branches b ON b.id = pcc.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users u ON u.id = pcc.created_by
       WHERE pcc.branch_id = ?
       ORDER BY pcc.effective_from DESC, pcc.created_at DESC`,
      branchId
    );

    return {
      branch: {
        id: String(bRows[0].id),
        name: String(bRows[0].name),
        client_id: bRows[0].client_id ? String(bRows[0].client_id) : null,
        client_name: bRows[0].client_name ? String(bRows[0].client_name) : null,
      },
      history: contractRows.map((r) => this.formatContractRow(r)),
    };
  }

  async createOrChangeContract(
    input: CreateBillingContractInput,
    actor: PayrollActor,
    req?: Request
  ): Promise<{ contract: PayrollClientContractRecord; idempotent_replay: boolean }> {
    const existingRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pcc.*,
              b.name AS branch_name,
              c.name AS client_name,
              COALESCE(pcc.created_by_name, u.name) AS resolved_created_by_name
       FROM payroll_client_contracts pcc
       LEFT JOIN branches b ON b.id = pcc.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users u ON u.id = pcc.created_by
       WHERE pcc.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existingRows.length > 0) {
      return { contract: this.formatContractRow(existingRows[0]), idempotent_replay: true };
    }

    const bRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT b.id, b.name, b.client_id, c.name AS client_name
       FROM branches b
       LEFT JOIN clients c ON c.id = b.client_id
       WHERE b.id = ? AND b.deleted_at IS NULL
       LIMIT 1`,
      input.branch_id
    );
    if (bRows.length === 0) {
      throw new AppError('BRANCH_NOT_FOUND', 'Branch not found', 404);
    }

    const branch = bRows[0];
    const id = crypto.randomUUID();
    const now = new Date();

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_client_contracts
       (id, branch_id, client_id, client_rate_pence, currency,
        mon_minutes, tue_minutes, wed_minutes, thu_minutes, fri_minutes, sat_minutes, sun_minutes,
        effective_from, reason, created_by, created_by_name, request_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      branch.id,
      branch.client_id ?? null,
      input.client_rate_pence,
      input.currency || 'GBP',
      input.mon_minutes,
      input.tue_minutes,
      input.wed_minutes,
      input.thu_minutes,
      input.fri_minutes,
      input.sat_minutes,
      input.sun_minutes,
      input.effective_from,
      input.reason,
      actor.id,
      actor.name ?? null,
      input.request_id,
      now
    );

    const created: PayrollClientContractRecord = {
      id,
      branch_id: String(branch.id),
      branch_name: String(branch.name),
      client_id: branch.client_id ? String(branch.client_id) : null,
      client_name: branch.client_name ? String(branch.client_name) : null,
      client_rate_pence: input.client_rate_pence,
      currency: input.currency || 'GBP',
      mon_minutes: input.mon_minutes,
      tue_minutes: input.tue_minutes,
      wed_minutes: input.wed_minutes,
      thu_minutes: input.thu_minutes,
      fri_minutes: input.fri_minutes,
      sat_minutes: input.sat_minutes,
      sun_minutes: input.sun_minutes,
      effective_from: input.effective_from,
      reason: input.reason,
      created_by: actor.id,
      created_by_name: actor.name ?? null,
      request_id: input.request_id,
      created_at: now.toISOString(),
    };

    await recordAuditLog({
      userId: actor.id,
      action: 'BILLING_CONTRACT_CREATED',
      entity: 'payroll_client_contract',
      entityId: id,
      details: {
        branch_id: branch.id,
        client_id: branch.client_id ?? null,
        client_rate_pence: input.client_rate_pence,
        effective_from: input.effective_from,
        reason: input.reason,
      },
      req,
    });

    return { contract: created, idempotent_replay: false };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. BILLING RECONCILIATION SUMMARY (NO GUARD NAMES / PAY / PII)
  // ──────────────────────────────────────────────────────────────────────────

  async getBillingSummary(
    query: BillingSummaryQuery,
    branchIdFilter?: string
  ): Promise<PayrollBillingSummaryResponse> {
    const clientId = (query.clientId || query.client_id)!;
    const { from, to } = query.month
      ? getMonthDateRange(query.month)
      : { from: query.from!, to: query.to! };

    const clientRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, code FROM clients WHERE id = ? LIMIT 1`,
      clientId
    );
    if (clientRows.length === 0) {
      throw new AppError('CLIENT_NOT_FOUND', 'Client not found', 404);
    }
    const client = {
      id: String(clientRows[0].id),
      name: String(clientRows[0].name),
      code: clientRows[0].code ? String(clientRows[0].code) : null,
    };

    const branchConditions = ['client_id = ?', 'deleted_at IS NULL'];
    const branchParams: any[] = [clientId];
    if (branchIdFilter) {
      branchConditions.push('id = ?');
      branchParams.push(branchIdFilter);
    }
    const branchRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, client_id FROM branches WHERE ${branchConditions.join(' AND ')} ORDER BY name ASC`,
      ...branchParams
    );

    const config = await this.getBillingConfig();
    const dates = enumeratePlainDates(from, to);

    if (branchRows.length === 0) {
      return {
        client,
        from,
        to,
        currency: config.currency,
        totals: {
          contracted_minutes: 0,
          worked_minutes: 0,
          billable_minutes: 0,
          shortfall_minutes: 0,
          extra_not_billed_minutes: 0,
          pending_approval_minutes: 0,
          amount_pence: 0,
          ok_days: 0,
          shortfall_explained_days: 0,
          needs_explanation_days: 0,
          needs_recheck_days: 0,
          pending_approval_days: 0,
        },
        branches: [],
      };
    }

    const branchIds = branchRows.map((b) => String(b.id));
    const branchPlaceholders = branchIds.map(() => '?').join(', ');

    // Load contracts for these branches
    const contractRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pcc.*,
              b.name AS branch_name,
              c.name AS client_name,
              COALESCE(pcc.created_by_name, u.name) AS resolved_created_by_name
       FROM payroll_client_contracts pcc
       LEFT JOIN branches b ON b.id = pcc.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users u ON u.id = pcc.created_by
       WHERE pcc.branch_id IN (${branchPlaceholders})
       ORDER BY pcc.effective_from DESC, pcc.created_at DESC`,
      ...branchIds
    );
    const contractsByBranch = new Map<string, PayrollClientContractRecord[]>();
    for (const row of contractRows) {
      const c = this.formatContractRow(row);
      const list = contractsByBranch.get(c.branch_id) || [];
      list.push(c);
      contractsByBranch.set(c.branch_id, list);
    }

    // Load payroll periods overlapping [from, to]
    const periodRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, start_date, end_date, status, current_run_id
       FROM payroll_periods
       WHERE end_date >= ? AND start_date <= ?
       ORDER BY start_date ASC`,
      from,
      to
    );

    const periodByDate = new Map<
      string,
      {
        id: string;
        status: PayrollPeriodStatus;
        current_run_id: string | null;
        start_date: string;
        end_date: string;
      }
    >();
    const approvedRunIds: string[] = [];
    const pendingRunIds: string[] = [];
    const pendingPeriodIdsWithoutRun: string[] = [];

    for (const p of periodRows) {
      const pId = String(p.id);
      const pStatus = p.status as PayrollPeriodStatus;
      const runId = p.current_run_id ? String(p.current_run_id) : null;
      const pStart = String(p.start_date).slice(0, 10);
      const pEnd = String(p.end_date).slice(0, 10);

      for (const d of dates) {
        if (d >= pStart && d <= pEnd) {
          periodByDate.set(d, {
            id: pId,
            status: pStatus,
            current_run_id: runId,
            start_date: pStart,
            end_date: pEnd,
          });
        }
      }

      if (pStatus === 'APPROVED' || pStatus === 'LOCKED') {
        if (runId) approvedRunIds.push(runId);
      } else {
        if (runId) pendingRunIds.push(runId);
        else pendingPeriodIdsWithoutRun.push(pId);
      }
    }

    // Aggregate worked minutes from APPROVED / LOCKED runs (NO guard fields ever selected!)
    const approvedWorkedMap = new Map<string, number>();
    if (approvedRunIds.length > 0) {
      const runPh = approvedRunIds.map(() => '?').join(', ');
      const lineRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT branch_id, work_date, line_type, minutes
         FROM payroll_lines
         WHERE run_id IN (${runPh})
           AND branch_id IN (${branchPlaceholders})
           AND work_date >= ? AND work_date <= ?
           AND line_type IN ('REGULAR', 'OVERTIME', 'PREMIUM')`,
        ...approvedRunIds,
        ...branchIds,
        from,
        to
      );

      for (const row of lineRows) {
        if (!row.branch_id || !VALID_WORKED_LINE_TYPES.has(String(row.line_type))) continue;
        const wd = String(row.work_date).slice(0, 10);
        const key = `${row.branch_id}::${wd}`;
        approvedWorkedMap.set(key, (approvedWorkedMap.get(key) || 0) + Number(row.minutes ?? 0));
      }
    }

    // Aggregate pending minutes from OPEN / IN_REVIEW periods (shown separately, never billed)
    const pendingWorkedMap = new Map<string, number>();
    if (pendingRunIds.length > 0) {
      const pRunPh = pendingRunIds.map(() => '?').join(', ');
      const pLineRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT branch_id, work_date, line_type, minutes
         FROM payroll_lines
         WHERE run_id IN (${pRunPh})
           AND branch_id IN (${branchPlaceholders})
           AND work_date >= ? AND work_date <= ?
           AND line_type IN ('REGULAR', 'OVERTIME', 'PREMIUM')`,
        ...pendingRunIds,
        ...branchIds,
        from,
        to
      );

      for (const row of pLineRows) {
        if (!row.branch_id || !VALID_WORKED_LINE_TYPES.has(String(row.line_type))) continue;
        const wd = String(row.work_date).slice(0, 10);
        const key = `${row.branch_id}::${wd}`;
        pendingWorkedMap.set(key, (pendingWorkedMap.get(key) || 0) + Number(row.minutes ?? 0));
      }
    }

    if (pendingPeriodIdsWithoutRun.length > 0) {
      const ppPh = pendingPeriodIdsWithoutRun.map(() => '?').join(', ');
      const dailyRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT work_date, lines_json
         FROM payroll_daily_pay
         WHERE period_id IN (${ppPh})
           AND work_date >= ? AND work_date <= ?`,
        ...pendingPeriodIdsWithoutRun,
        from,
        to
      );

      const branchSet = new Set(branchIds);
      for (const row of dailyRows) {
        const wd = String(row.work_date).slice(0, 10);
        const lines = parseJsonSafe<
          Array<{ branch_id?: string | null; line_type?: string; minutes?: number }>
        >(row.lines_json, []);
        for (const l of lines) {
          if (
            l.branch_id &&
            branchSet.has(String(l.branch_id)) &&
            l.line_type &&
            VALID_WORKED_LINE_TYPES.has(l.line_type)
          ) {
            const key = `${l.branch_id}::${wd}`;
            pendingWorkedMap.set(key, (pendingWorkedMap.get(key) || 0) + Number(l.minutes ?? 0));
          }
        }
      }
    }

    // Load billing day explanations & client-requested extra hours
    const billingDayRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pbd.*,
              COALESCE(pbd.explanation_updated_by_name, u1.name) AS resolved_exp_by_name
       FROM payroll_billing_days pbd
       LEFT JOIN users u1 ON u1.id = pbd.explanation_updated_by
       WHERE pbd.branch_id IN (${branchPlaceholders})
         AND pbd.work_date >= ? AND pbd.work_date <= ?`,
      ...branchIds,
      from,
      to
    );
    const billingDayMap = new Map<string, any>();
    for (const row of billingDayRows) {
      billingDayMap.set(`${row.branch_id}::${String(row.work_date).slice(0, 10)}`, row);
    }

    // Load immutable billing day change history
    const historyRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pbdh.*,
              COALESCE(pbdh.actor_name, u.name) AS resolved_actor_name
       FROM payroll_billing_day_history pbdh
       LEFT JOIN users u ON u.id = pbdh.actor_id
       WHERE pbdh.branch_id IN (${branchPlaceholders})
         AND pbdh.work_date >= ? AND pbdh.work_date <= ?
       ORDER BY pbdh.created_at DESC`,
      ...branchIds,
      from,
      to
    );
    const historyByCell = new Map<string, PayrollBillingDayHistoryEntry[]>();
    for (const row of historyRows) {
      const h = this.formatDayHistoryRow(row);
      const key = `${h.branch_id}::${h.work_date}`;
      const list = historyByCell.get(key) || [];
      list.push(h);
      historyByCell.set(key, list);
    }

    const totals: PayrollBillingSummaryResponse['totals'] = {
      contracted_minutes: 0,
      worked_minutes: 0,
      billable_minutes: 0,
      shortfall_minutes: 0,
      extra_not_billed_minutes: 0,
      pending_approval_minutes: 0,
      amount_pence: 0,
      ok_days: 0,
      shortfall_explained_days: 0,
      needs_explanation_days: 0,
      needs_recheck_days: 0,
      pending_approval_days: 0,
    };

    const currency = config.currency;
    const branchSummaries: PayrollBillingBranchSummary[] = [];

    for (const bRow of branchRows) {
      const branchId = String(bRow.id);
      const branchName = String(bRow.name);
      const branchContracts = contractsByBranch.get(branchId) || [];
      const currentContract = branchContracts.find((c) => c.effective_from <= to) || null;

      let bContracted = 0;
      let bWorked = 0;
      let bBillable = 0;
      let bShortfall = 0;
      let bExtraNotBilled = 0;
      let bPending = 0;
      let bAmount = 0;
      let bExplainedDays = 0;
      let bUnexplainedDays = 0;
      let bRecheckDays = 0;
      let bPendingDays = 0;

      const dayList: PayrollBillingDaySummary[] = [];

      for (const workDate of dates) {
        const weekday = getWeekdayNamePlainDate(workDate);
        const contract = branchContracts.find((c) => c.effective_from <= workDate) || null;
        const contractedMinutes = contract ? contractMinutesForWeekday(contract, weekday) : 0;
        const clientRatePence = contract ? contract.client_rate_pence : 0;

        const period = periodByDate.get(workDate) || null;
        const isApprovedOrLocked =
          period?.status === 'APPROVED' || period?.status === 'LOCKED';

        const key = `${branchId}::${workDate}`;
        const dayMeta = billingDayMap.get(key) || null;
        const cellHistory = historyByCell.get(key) || [];

        let workedMinutes = 0;
        let pendingMinutes = 0;
        let billableMinutes = 0;
        let shortfallMinutes = 0;
        let clientRequestedExtra = 0;
        let extraNotBilledMinutes = 0;
        let amountPence = 0;
        let needsRecheck = false;
        let status: BillingDayStatus = 'PENDING_APPROVAL';

        if (isApprovedOrLocked) {
          workedMinutes = approvedWorkedMap.get(key) || 0;
          shortfallMinutes = Math.max(0, contractedMinutes - workedMinutes);
          const rawExtra = Math.max(0, workedMinutes - contractedMinutes);
          const storedExtra = dayMeta ? Number(dayMeta.client_requested_extra_minutes ?? 0) : 0;
          clientRequestedExtra = Math.min(storedExtra, rawExtra);
          extraNotBilledMinutes = Math.max(0, rawExtra - clientRequestedExtra);
          billableMinutes = Math.min(workedMinutes, contractedMinutes) + clientRequestedExtra;
          amountPence = roundLineAmountHalfUp(billableMinutes, clientRatePence);

          const hasExplanation = Boolean(dayMeta?.explanation_category);
          if (shortfallMinutes > 0) {
            if (hasExplanation) {
              status = 'SHORTFALL_EXPLAINED';
              const snapWorked =
                dayMeta.explanation_worked_minutes !== null &&
                dayMeta.explanation_worked_minutes !== undefined
                  ? Number(dayMeta.explanation_worked_minutes)
                  : workedMinutes;
              const snapContracted =
                dayMeta.explanation_contracted_minutes !== null &&
                dayMeta.explanation_contracted_minutes !== undefined
                  ? Number(dayMeta.explanation_contracted_minutes)
                  : contractedMinutes;
              if (snapWorked !== workedMinutes || snapContracted !== contractedMinutes) {
                needsRecheck = true;
              }
            } else {
              status = 'NEEDS_EXPLANATION';
            }
          } else {
            status = 'OK';
          }
        } else {
          pendingMinutes = pendingWorkedMap.get(key) || 0;
          status = 'PENDING_APPROVAL';
        }

        bContracted += contractedMinutes;
        bWorked += workedMinutes;
        bBillable += billableMinutes;
        bShortfall += shortfallMinutes;
        bExtraNotBilled += extraNotBilledMinutes;
        bPending += pendingMinutes;
        bAmount += amountPence;

        if (status === 'OK') totals.ok_days += 1;
        else if (status === 'SHORTFALL_EXPLAINED') {
          bExplainedDays += 1;
          totals.shortfall_explained_days += 1;
        } else if (status === 'NEEDS_EXPLANATION') {
          bUnexplainedDays += 1;
          totals.needs_explanation_days += 1;
        } else if (status === 'PENDING_APPROVAL') {
          bPendingDays += 1;
          totals.pending_approval_days += 1;
        }
        if (needsRecheck) {
          bRecheckDays += 1;
          totals.needs_recheck_days += 1;
        }

        dayList.push({
          branch_id: branchId,
          work_date: workDate,
          weekday,
          period_id: period?.id ?? null,
          period_status: period?.status ?? null,
          period_start_date: period?.start_date ?? null,
          period_end_date: period?.end_date ?? null,
          contract_id: contract?.id ?? null,
          client_rate_pence: clientRatePence,
          contracted_minutes: contractedMinutes,
          worked_minutes: workedMinutes,
          billable_minutes: billableMinutes,
          shortfall_minutes: shortfallMinutes,
          client_requested_extra_minutes: clientRequestedExtra,
          extra_hours_note: dayMeta?.extra_hours_note ?? null,
          extra_not_billed_minutes: extraNotBilledMinutes,
          pending_approval_minutes: pendingMinutes,
          amount_pence: amountPence,
          explanation_category:
            (dayMeta?.explanation_category as BillingVarianceCategory | null) ?? null,
          explanation_note: dayMeta?.explanation_note ?? null,
          explanation_updated_at: toIsoOrNull(dayMeta?.explanation_updated_at),
          explanation_updated_by_name:
            dayMeta?.resolved_exp_by_name ?? dayMeta?.explanation_updated_by_name ?? null,
          needs_recheck: needsRecheck,
          status,
          history: cellHistory,
        });
      }

      totals.contracted_minutes += bContracted;
      totals.worked_minutes += bWorked;
      totals.billable_minutes += bBillable;
      totals.shortfall_minutes += bShortfall;
      totals.extra_not_billed_minutes += bExtraNotBilled;
      totals.pending_approval_minutes += bPending;
      totals.amount_pence += bAmount;

      branchSummaries.push({
        branch_id: branchId,
        branch_name: branchName,
        current_contract: currentContract,
        contracted_minutes: bContracted,
        worked_minutes: bWorked,
        billable_minutes: bBillable,
        shortfall_minutes: bShortfall,
        extra_not_billed_minutes: bExtraNotBilled,
        pending_approval_minutes: bPending,
        amount_pence: bAmount,
        explained_shortfall_days: bExplainedDays,
        unexplained_shortfall_days: bUnexplainedDays,
        recheck_days: bRecheckDays,
        pending_days: bPendingDays,
        days: dayList,
      });
    }

    return {
      client,
      from,
      to,
      currency,
      totals,
      branches: branchSummaries,
    };
  }

  private async getSingleBranchDaySummary(
    branchId: string,
    workDate: string
  ): Promise<PayrollBillingDaySummary> {
    const bRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, client_id FROM branches WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      branchId
    );
    if (bRows.length === 0) {
      throw new AppError('BRANCH_NOT_FOUND', 'Branch not found', 404);
    }
    const clientId = bRows[0].client_id ? String(bRows[0].client_id) : null;
    if (!clientId) {
      throw new AppError(
        'BRANCH_NO_CLIENT',
        'Branch must belong to a client before recording billing reconciliation.',
        400
      );
    }

    const summary = await this.getBillingSummary(
      { clientId, from: workDate, to: workDate },
      branchId
    );
    const branch = summary.branches[0];
    if (!branch || branch.days.length === 0) {
      throw new AppError('BILLING_DAY_NOT_FOUND', 'Unable to load billing day details', 404);
    }
    return branch.days[0];
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 3. DAY VARIANCE EXPLANATION & CLIENT-REQUESTED EXTRA HOURS
  // ──────────────────────────────────────────────────────────────────────────

  async saveDayExplanation(
    branchId: string,
    workDate: string,
    input: BillingExplanationInput,
    actor: PayrollActor,
    req?: Request
  ): Promise<{ day: PayrollBillingDaySummary; idempotent_replay: boolean }> {
    const existingHist: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_billing_day_history WHERE request_id = ? LIMIT 1`,
      input.request_id
    );
    if (existingHist.length > 0) {
      const day = await this.getSingleBranchDaySummary(branchId, workDate);
      return { day, idempotent_replay: true };
    }

    const currentDay = await this.getSingleBranchDaySummary(branchId, workDate);
    if (
      currentDay.period_status !== 'APPROVED' &&
      currentDay.period_status !== 'LOCKED'
    ) {
      throw new AppError(
        'PERIOD_NOT_APPROVED',
        'Shortfall explanations can only be recorded once the payroll week is APPROVED or LOCKED.',
        409
      );
    }
    if (currentDay.shortfall_minutes <= 0) {
      throw new AppError(
        'NO_SHORTFALL',
        'This day has no shortfall hours to explain.',
        400
      );
    }

    const now = new Date();
    const billingDayId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_billing_days
       (id, branch_id, work_date, explanation_category, explanation_note,
        explanation_updated_by, explanation_updated_by_name, explanation_updated_at,
        explanation_contracted_minutes, explanation_worked_minutes, explanation_run_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         explanation_category = VALUES(explanation_category),
         explanation_note = VALUES(explanation_note),
         explanation_updated_by = VALUES(explanation_updated_by),
         explanation_updated_by_name = VALUES(explanation_updated_by_name),
         explanation_updated_at = VALUES(explanation_updated_at),
         explanation_contracted_minutes = VALUES(explanation_contracted_minutes),
         explanation_worked_minutes = VALUES(explanation_worked_minutes),
         explanation_run_id = VALUES(explanation_run_id)`,
      billingDayId,
      branchId,
      workDate,
      input.category,
      input.note,
      actor.id,
      actor.name ?? null,
      now,
      currentDay.contracted_minutes,
      currentDay.worked_minutes,
      currentDay.period_id
    );

    const histId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_billing_day_history
       (id, branch_id, work_date, action, category, minutes, note,
        worked_minutes_snapshot, contracted_minutes_snapshot, actor_id, actor_name, request_id, created_at)
       VALUES (?, ?, ?, 'EXPLANATION_SAVED', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      histId,
      branchId,
      workDate,
      input.category,
      currentDay.shortfall_minutes,
      input.note,
      currentDay.worked_minutes,
      currentDay.contracted_minutes,
      actor.id,
      actor.name ?? null,
      input.request_id,
      now
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'BILLING_SHORTFALL_EXPLANATION',
      entity: 'payroll_billing_day',
      entityId: `${branchId}:${workDate}`,
      details: {
        branch_id: branchId,
        work_date: workDate,
        category: input.category,
        shortfall_minutes: currentDay.shortfall_minutes,
        note: input.note,
      },
      req,
    });

    const updatedDay = await this.getSingleBranchDaySummary(branchId, workDate);
    return { day: updatedDay, idempotent_replay: false };
  }

  async markExtraHoursRequested(
    branchId: string,
    workDate: string,
    input: BillingExtraHoursInput,
    actor: PayrollActor,
    req?: Request
  ): Promise<{ day: PayrollBillingDaySummary; idempotent_replay: boolean }> {
    const existingHist: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_billing_day_history WHERE request_id = ? LIMIT 1`,
      input.request_id
    );
    if (existingHist.length > 0) {
      const day = await this.getSingleBranchDaySummary(branchId, workDate);
      return { day, idempotent_replay: true };
    }

    const currentDay = await this.getSingleBranchDaySummary(branchId, workDate);
    if (
      currentDay.period_status !== 'APPROVED' &&
      currentDay.period_status !== 'LOCKED'
    ) {
      throw new AppError(
        'PERIOD_NOT_APPROVED',
        'Extra hours can only be marked billable once the payroll week is APPROVED or LOCKED.',
        409
      );
    }

    const maxExtraMinutes = Math.max(
      0,
      currentDay.worked_minutes - currentDay.contracted_minutes
    );
    if (input.extra_minutes > maxExtraMinutes) {
      throw new AppError(
        'EXTRA_HOURS_EXCEEDED',
        `Cannot mark ${input.extra_minutes} minutes as client requested because only ${maxExtraMinutes} extra worked minutes exist above the contract.`,
        400
      );
    }

    const now = new Date();
    const billingDayId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_billing_days
       (id, branch_id, work_date, client_requested_extra_minutes, extra_hours_note,
        extra_hours_updated_by, extra_hours_updated_by_name, extra_hours_updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         client_requested_extra_minutes = VALUES(client_requested_extra_minutes),
         extra_hours_note = VALUES(extra_hours_note),
         extra_hours_updated_by = VALUES(extra_hours_updated_by),
         extra_hours_updated_by_name = VALUES(extra_hours_updated_by_name),
         extra_hours_updated_at = VALUES(extra_hours_updated_at)`,
      billingDayId,
      branchId,
      workDate,
      input.extra_minutes,
      input.note,
      actor.id,
      actor.name ?? null,
      now
    );

    const histId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_billing_day_history
       (id, branch_id, work_date, action, category, minutes, note,
        worked_minutes_snapshot, contracted_minutes_snapshot, actor_id, actor_name, request_id, created_at)
       VALUES (?, ?, ?, 'EXTRA_HOURS_MARKED', NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      histId,
      branchId,
      workDate,
      input.extra_minutes,
      input.note,
      currentDay.worked_minutes,
      currentDay.contracted_minutes,
      actor.id,
      actor.name ?? null,
      input.request_id,
      now
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'BILLING_EXTRA_HOURS_MARKED',
      entity: 'payroll_billing_day',
      entityId: `${branchId}:${workDate}`,
      details: {
        branch_id: branchId,
        work_date: workDate,
        extra_minutes: input.extra_minutes,
        note: input.note,
      },
      req,
    });

    const updatedDay = await this.getSingleBranchDaySummary(branchId, workDate);
    return { day: updatedDay, idempotent_replay: false };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 4. MONTHLY BILLING EXPORTS (XLSX & PDF) + SAVED HISTORY
  // ──────────────────────────────────────────────────────────────────────────

  private buildBillingXlsxBuffer(
    summary: PayrollBillingSummaryResponse,
    month: string,
    actor: PayrollActor,
    exportedAtIso: string
  ): Buffer {
    const wb = XLSX.utils.book_new();
    const currencyFmt = summary.currency === 'GBP' ? '£#,##0.00' : '#,##0.00';

    // Sheet 1: Info
    const infoSheet = buildStyledSheet(
      ['Field', 'Value'],
      [
        [textCell('Company Name'), textCell(DEFAULT_COMPANY_NAME)],
        [textCell('Client'), textCell(summary.client.name)],
        [textCell('Month'), textCell(month)],
        [textCell('Date Range'), textCell(`${summary.from} to ${summary.to}`)],
        [textCell('Exported By'), textCell(actor.name || actor.id)],
        [textCell('Exported When'), textCell(exportedAtIso)],
        [textCell('Notice'), textCell('Billing summary, not an invoice')],
      ]
    );
    XLSX.utils.book_append_sheet(wb, infoSheet, 'Info');

    // Sheet 2: Branch summary
    const branchHeaders = [
      'Branch',
      'Contracted Hours',
      'Worked Hours',
      'Billable Hours',
      'Shortfall Hours',
      'Extra Not Billed Hours',
      'Pending Approval Hours',
      'Billing Amount',
      'Explained Shortfall Days',
      'Unexplained Shortfall Days',
      'Recheck Days',
    ];
    const branchRows: CellSpec[][] = summary.branches.map((b) => [
      textCell(b.branch_name),
      hoursCell(b.contracted_minutes),
      hoursCell(b.worked_minutes),
      hoursCell(b.billable_minutes),
      hoursCell(b.shortfall_minutes),
      hoursCell(b.extra_not_billed_minutes),
      hoursCell(b.pending_approval_minutes),
      moneyCell(b.amount_pence, currencyFmt),
      { kind: 'number', value: b.explained_shortfall_days, numFmt: '0' },
      { kind: 'number', value: b.unexplained_shortfall_days, numFmt: '0' },
      { kind: 'number', value: b.recheck_days, numFmt: '0' },
    ]);
    branchRows.push([
      textCell('Totals'),
      hoursCell(summary.totals.contracted_minutes),
      hoursCell(summary.totals.worked_minutes),
      hoursCell(summary.totals.billable_minutes),
      hoursCell(summary.totals.shortfall_minutes),
      hoursCell(summary.totals.extra_not_billed_minutes),
      hoursCell(summary.totals.pending_approval_minutes),
      moneyCell(summary.totals.amount_pence, currencyFmt),
      { kind: 'number', value: summary.totals.shortfall_explained_days, numFmt: '0' },
      { kind: 'number', value: summary.totals.needs_explanation_days, numFmt: '0' },
      { kind: 'number', value: summary.totals.needs_recheck_days, numFmt: '0' },
    ]);
    XLSX.utils.book_append_sheet(
      wb,
      buildStyledSheet(branchHeaders, branchRows),
      'Branch summary'
    );

    // Sheet 3: Daily detail
    const dailyHeaders = [
      'Date',
      'Branch',
      'Client Rate',
      'Contracted Hours',
      'Worked Hours',
      'Client Requested Extra Hours',
      'Billable Hours',
      'Extra Not Billed Hours',
      'Pending Approval Hours',
      'Shortfall Hours',
      'Amount',
      'Status',
      'Shortfall Category',
      'Explanation Note',
      'Extra Hours Note',
      'Check Again',
    ];
    const dailyRows: CellSpec[][] = [];
    for (const b of summary.branches) {
      for (const d of b.days) {
        dailyRows.push([
          textCell(d.work_date),
          textCell(b.branch_name),
          moneyCell(d.client_rate_pence, currencyFmt),
          hoursCell(d.contracted_minutes),
          hoursCell(d.worked_minutes),
          hoursCell(d.client_requested_extra_minutes),
          hoursCell(d.billable_minutes),
          hoursCell(d.extra_not_billed_minutes),
          hoursCell(d.pending_approval_minutes),
          hoursCell(d.shortfall_minutes),
          moneyCell(d.amount_pence, currencyFmt),
          textCell(d.status),
          textCell(d.explanation_category || ''),
          textCell(d.explanation_note || ''),
          textCell(d.extra_hours_note || ''),
          textCell(d.needs_recheck ? 'Yes' : 'No'),
        ]);
      }
    }
    XLSX.utils.book_append_sheet(
      wb,
      buildStyledSheet(dailyHeaders, dailyRows),
      'Daily detail'
    );

    const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const rawBuf = Buffer.isBuffer(out) ? out : Buffer.from(out);
    return applyFrozenHeaderRowToXlsx(rawBuf);
  }

  private async buildBillingPdfBuffer(
    summary: PayrollBillingSummaryResponse,
    month: string,
    actor: PayrollActor,
    exportedAtIso: string
  ): Promise<Buffer> {
    const currencySym = summary.currency === 'GBP' ? '£' : `${summary.currency} `;
    const fmtMoney = (p: number) => `${currencySym}${penceToFixedPounds(p)}`;

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(16).text(sanitizeSpreadsheetText(DEFAULT_COMPANY_NAME));
      doc.fontSize(13).text(`Client Billing Reconciliation — ${month}`);
      doc.fontSize(10).text('Billing summary, not an invoice');
      doc.moveDown(0.5);
      doc.fontSize(10).text(`Client: ${sanitizeSpreadsheetText(summary.client.name)}`);
      doc.text(`Date Range: ${summary.from} to ${summary.to}`);
      doc.text(`Exported By: ${sanitizeSpreadsheetText(actor.name || actor.id)} at ${exportedAtIso}`);

      doc.moveDown();
      doc.fontSize(12).text('Monthly Totals', { underline: true });
      doc.fontSize(10);
      doc.text(`Contracted Hours: ${minutesToFixedHours(summary.totals.contracted_minutes)} h`);
      doc.text(`Worked Hours: ${minutesToFixedHours(summary.totals.worked_minutes)} h`);
      doc.text(`Billable Hours: ${minutesToFixedHours(summary.totals.billable_minutes)} h`);
      doc.text(`Shortfall Hours: ${minutesToFixedHours(summary.totals.shortfall_minutes)} h`);
      doc.text(`Extra Not Billed Hours: ${minutesToFixedHours(summary.totals.extra_not_billed_minutes)} h`);
      doc.text(`Pending Approval Hours: ${minutesToFixedHours(summary.totals.pending_approval_minutes)} h`);
      doc.text(`Total Billing Amount: ${fmtMoney(summary.totals.amount_pence)}`);

      doc.moveDown();
      doc.fontSize(12).text('Branch Summary', { underline: true });
      doc.fontSize(9.5);
      for (const b of summary.branches) {
        doc.moveDown(0.35);
        doc.text(
          `${sanitizeSpreadsheetText(b.branch_name)} — Contracted: ${minutesToFixedHours(
            b.contracted_minutes
          )}h | Worked: ${minutesToFixedHours(b.worked_minutes)}h | Billable: ${minutesToFixedHours(
            b.billable_minutes
          )}h | Shortfall: ${minutesToFixedHours(
            b.shortfall_minutes
          )}h | Extra Not Billed: ${minutesToFixedHours(
            b.extra_not_billed_minutes
          )}h | Pending: ${minutesToFixedHours(b.pending_approval_minutes)}h | Amount: ${fmtMoney(
            b.amount_pence
          )}`
        );
      }

      doc.moveDown();
      doc.fontSize(12).text('Shortfalls & Client-Requested Extra Hours', { underline: true });
      doc.fontSize(9);
      let exceptionCount = 0;
      for (const b of summary.branches) {
        for (const d of b.days) {
          if (d.shortfall_minutes > 0 || d.client_requested_extra_minutes > 0 || d.pending_approval_minutes > 0) {
            exceptionCount += 1;
            const parts: string[] = [
              `${d.work_date} (${sanitizeSpreadsheetText(b.branch_name)})`,
              d.status,
            ];
            if (d.shortfall_minutes > 0) {
              parts.push(
                `Shortfall ${minutesToFixedHours(d.shortfall_minutes)}h (${d.explanation_category || 'unexplained'}: ${sanitizeSpreadsheetText(
                  d.explanation_note || 'Needs explanation'
                )})`
              );
            }
            if (d.client_requested_extra_minutes > 0) {
              parts.push(
                `Client Extra ${minutesToFixedHours(d.client_requested_extra_minutes)}h (${sanitizeSpreadsheetText(
                  d.extra_hours_note || ''
                )})`
              );
            }
            if (d.pending_approval_minutes > 0) {
              parts.push(`Pending Approval ${minutesToFixedHours(d.pending_approval_minutes)}h`);
            }
            doc.text(parts.join(' — '));
          }
        }
      }
      if (exceptionCount === 0) {
        doc.text('No shortfalls, pending hours, or extra-hours adjustments recorded this month.');
      }

      doc.end();
    });
  }

  async exportBilling(
    query: BillingExportQuery,
    actor: PayrollActor,
    req?: Request
  ): Promise<{ exportRecord: PayrollExportRecord; buffer: Buffer }> {
    const summary = await this.getBillingSummary({
      clientId: query.clientId,
      month: query.month,
    });

    const exportedAt = new Date();
    const exportedAtIso = exportedAt.toISOString();

    const buffer =
      query.format === 'pdf'
        ? await this.buildBillingPdfBuffer(summary, query.month, actor, exportedAtIso)
        : this.buildBillingXlsxBuffer(summary, query.month, actor, exportedAtIso);

    const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
    const exportId = crypto.randomUUID();
    const ext = query.format === 'pdf' ? 'pdf' : 'xlsx';
    const mimeType =
      query.format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const safeClientSlug = (summary.client.code || summary.client.name || 'client')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 30);
    const fileName = `billing-${safeClientSlug || 'client'}-${query.month}-${exportId.slice(0, 8)}.${ext}`;

    if (!fs.existsSync(EXPORTS_DIR)) {
      fs.mkdirSync(EXPORTS_DIR, { recursive: true });
    }
    const filePath = path.join(EXPORTS_DIR, fileName);
    fs.writeFileSync(filePath, buffer);

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_exports
       (id, export_kind, period_id, run_id, run_number, client_id, month, format, file_name, file_path, mime_type, size_bytes, checksum, include_id_number, exported_by, exported_by_name, exported_at, request_id)
       VALUES (?, 'billing', NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?, ?)`,
      exportId,
      query.clientId,
      query.month,
      query.format,
      fileName,
      filePath,
      mimeType,
      buffer.length,
      checksum,
      actor.id,
      actor.name ?? null,
      exportedAt,
      query.request_id ?? null
    );

    const exportRecord: PayrollExportRecord = {
      id: exportId,
      export_kind: 'billing',
      period_id: null,
      run_id: null,
      run_number: null,
      client_id: query.clientId,
      month: query.month,
      format: query.format as PayrollExportFormat,
      file_name: fileName,
      file_path: filePath,
      mime_type: mimeType,
      size_bytes: buffer.length,
      checksum,
      include_id_number: false,
      exported_by: actor.id,
      exported_by_name: actor.name ?? null,
      exported_at: exportedAtIso,
      request_id: query.request_id ?? null,
    };

    await recordAuditLog({
      userId: actor.id,
      action: 'BILLING_EXPORT',
      entity: 'payroll_export',
      entityId: exportId,
      details: {
        export_kind: 'billing',
        client_id: query.clientId,
        month: query.month,
        format: query.format,
        total_amount_pence: summary.totals.amount_pence,
        checksum,
        size_bytes: buffer.length,
      },
      req,
    });

    return { exportRecord, buffer };
  }

  async listBillingExports(query: ListBillingExportsQuery): Promise<PayrollExportRecord[]> {
    const conditions = ["px.export_kind = 'billing'"];
    const params: any[] = [];
    const clientFilter = query.clientId || query.client_id;
    if (clientFilter) {
      conditions.push('px.client_id = ?');
      params.push(clientFilter);
    }
    if (query.month) {
      conditions.push('px.month = ?');
      params.push(query.month);
    }

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT px.*, COALESCE(px.exported_by_name, u.name) AS resolved_exported_by_name
       FROM payroll_exports px
       LEFT JOIN users u ON u.id = px.exported_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY px.exported_at DESC`,
      ...params
    );

    return rows.map((r) => ({
      id: r.id,
      export_kind: 'billing',
      period_id: r.period_id ?? null,
      run_id: r.run_id ?? null,
      run_number:
        r.run_number !== null && r.run_number !== undefined ? Number(r.run_number) : null,
      client_id: r.client_id ?? null,
      month: r.month ?? null,
      format: r.format as PayrollExportFormat,
      file_name: r.file_name,
      file_path: r.file_path,
      mime_type: r.mime_type,
      size_bytes: Number(r.size_bytes),
      checksum: r.checksum,
      include_id_number: false,
      exported_by: r.exported_by,
      exported_by_name: r.resolved_exported_by_name ?? r.exported_by_name ?? null,
      exported_at: toIso(r.exported_at),
      request_id: r.request_id ?? null,
    }));
  }
}

export const payrollPhaseGService = new PayrollPhaseGService();
