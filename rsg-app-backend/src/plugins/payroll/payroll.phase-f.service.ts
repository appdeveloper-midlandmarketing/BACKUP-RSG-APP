import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Request } from 'express';
import * as XLSX from 'xlsx';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { applyFrozenHeaderRowToXlsx, buildZipBuffer } from './payroll.export.zip';
import { payrollPhaseCService } from './payroll.phase-c.service';
import type { PayrollActor } from './payroll.service';
import type {
  PayrollAdjustmentType,
  PayrollExportFormat,
  PayrollExportKind,
  PayrollExportRecord,
  PayrollPeriod,
  PayrollRunSummary,
  PayrollSettings,
  PayrollStoredLineType,
} from './types';
import type { ExportPeriodQuery } from './payroll.validation';

const DEFAULT_COMPANY_NAME = process.env.COMPANY_NAME || 'Region Security Guarding';
const EXPORTS_DIR = path.resolve(process.cwd(), 'uploads/payroll/exports');

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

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

/**
 * Formats YYYY-MM-DD as "Mon 30 Nov 2026".
 */
function formatShortDayWithYear(ymd: string): string {
  const clean = ymd.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return clean;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${SHORT_DAYS[dt.getUTCDay()]} ${d} ${SHORT_MONTHS[dt.getUTCMonth()]} ${y}`;
}

function formatPeriodDisplayRange(startDate: string, endDate: string): string {
  return `${formatShortDayWithYear(startDate)} to ${formatShortDayWithYear(endDate)}`;
}

/**
 * Converts integer pence into exact decimal pounds string with 2 decimals using integer math.
 */
export function penceToFixedPounds(pence: number): string {
  const rounded = Math.round(pence);
  const neg = rounded < 0;
  const abs = Math.abs(rounded);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

/**
 * Converts integer pence into an exact JS number for XLSX numeric cells (e.g. 13800 -> 138).
 */
export function penceToExactNumber(pence: number): number {
  return Number(penceToFixedPounds(pence));
}

/**
 * Converts integer minutes into exact 2-decimal hours string without floating point drift.
 */
export function minutesToFixedHours(minutes: number): string {
  const roundedMins = Math.round(minutes);
  const neg = roundedMins < 0;
  const absMins = Math.abs(roundedMins);
  const hundredths = Math.round((absMins * 100) / 60);
  const whole = Math.floor(hundredths / 100);
  const frac = String(hundredths % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

export function minutesToExactHoursNumber(minutes: number): number {
  return Number(minutesToFixedHours(minutes));
}

/**
 * Neutralizes spreadsheet formula injection for any text starting with =, +, -, @, tab, or CR.
 */
export function sanitizeSpreadsheetText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.length === 0) return '';
  const leadingStripped = str.replace(/^[\t\r ]+/, '');
  if (
    /^[=+\-@]/.test(str) ||
    /^[\t\r]/.test(str) ||
    /^[=+\-@]/.test(leadingStripped)
  ) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvCell(cell: string | number): string {
  if (typeof cell === 'number') {
    return Number.isFinite(cell) ? String(cell) : '';
  }
  const safe = sanitizeSpreadsheetText(cell);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function encodeCsvUtf8Bom(headers: string[], rows: Array<Array<string | number>>): Buffer {
  const lines: string[] = [
    headers.map((h) => escapeCsvCell(h)).join(','),
    ...rows.map((r) => r.map((cell) => escapeCsvCell(cell)).join(',')),
  ];
  const content = lines.join('\r\n') + '\r\n';
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  return Buffer.concat([bom, Buffer.from(content, 'utf8')]);
}

export type CellSpec =
  | { kind: 'text'; value: string }
  | { kind: 'number'; value: number; numFmt: string };

export const textCell = (val: unknown): CellSpec => ({
  kind: 'text',
  value: sanitizeSpreadsheetText(val),
});

export const moneyCell = (pence: number, currencyFmt: string): CellSpec => ({
  kind: 'number',
  value: penceToExactNumber(pence),
  numFmt: currencyFmt,
});

export const hoursCell = (minutes: number): CellSpec => ({
  kind: 'number',
  value: minutesToExactHoursNumber(minutes),
  numFmt: '0.00',
});

export const intCell = (n: number): CellSpec => ({
  kind: 'number',
  value: Math.round(n),
  numFmt: '0',
});

export function buildStyledSheet(headers: string[], rows: CellSpec[][]): XLSX.WorkSheet {
  const aoa: XLSX.CellObject[][] = [];

  aoa.push(
    headers.map((h) => ({
      t: 's',
      v: sanitizeSpreadsheetText(h),
    }))
  );

  for (const row of rows) {
    aoa.push(
      row.map((cell) => {
        if (cell.kind === 'number') {
          return {
            t: 'n',
            v: cell.value,
            z: cell.numFmt,
          };
        }
        return {
          t: 's',
          v: cell.value,
        };
      })
    );
  }

  const ws: XLSX.WorkSheet = XLSX.utils.aoa_to_sheet(aoa);

  // Explicit cell types & formats (aoa_to_sheet preserves CellObject entries, ensure refs cleanly)
  const colWidths = headers.map((h) => Math.max(12, h.length + 3));
  for (const row of rows) {
    row.forEach((cell, idx) => {
      const displayLen =
        cell.kind === 'number'
          ? String(cell.value).length + 5
          : String(cell.value).length + 2;
      if (displayLen > colWidths[idx]) {
        colWidths[idx] = Math.min(48, displayLen);
      }
    });
  }
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  ws['!views'] = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];

  return ws;
}

interface FrozenExportDataset {
  period: PayrollPeriod;
  run: PayrollRunSummary;
  currency: string;
  currencyFmt: string;
  guardSummaries: Array<{
    user_id: string;
    employee_ref: string;
    id_number: string;
    name: string;
    regular_minutes: number;
    overtime_minutes: number;
    premium_minutes: number;
    paid_leave_minutes: number;
    unpaid_leave_minutes: number;
    regular_pence: number;
    overtime_pence: number;
    premium_pence: number;
    leave_pence: number;
    adjustment_pence: number;
    gross_pence: number;
  }>;
  totals: {
    regular_minutes: number;
    overtime_minutes: number;
    premium_minutes: number;
    paid_leave_minutes: number;
    unpaid_leave_minutes: number;
    regular_pence: number;
    overtime_pence: number;
    premium_pence: number;
    leave_pence: number;
    adjustment_pence: number;
    gross_pence: number;
  };
  dailyLines: Array<{
    work_date: string;
    user_id: string;
    id_number: string;
    guard_name: string;
    branch_name: string;
    client_name: string;
    shift_name: string;
    line_type: string;
    minutes: number;
    rate_pence: number;
    amount_pence: number;
  }>;
  adjustments: Array<{
    id: string;
    type: PayrollAdjustmentType;
    id_number: string;
    guard_name: string;
    minutes: number | null;
    amount_pence: number | null;
    reason: string;
    who: string;
    when: string;
    reversal_link: string;
  }>;
  resolvedExceptions: Array<{
    type: string;
    id_number: string;
    guard_name: string;
    work_date: string;
    resolution: string;
    note: string;
    who: string;
    when: string;
  }>;
}

export class PayrollPhaseFService {
  private formatExportRow(row: any): PayrollExportRecord {
    return {
      id: row.id,
      export_kind: (row.export_kind || 'payroll') as PayrollExportKind,
      period_id: row.period_id ?? null,
      run_id: row.run_id ?? null,
      run_number:
        row.run_number !== null && row.run_number !== undefined
          ? Number(row.run_number)
          : null,
      client_id: row.client_id ?? null,
      month: row.month ?? null,
      format: row.format as PayrollExportFormat,
      file_name: row.file_name,
      file_path: row.file_path,
      mime_type: row.mime_type,
      size_bytes: Number(row.size_bytes),
      checksum: row.checksum,
      include_id_number: Boolean(row.include_id_number),
      exported_by: row.exported_by,
      exported_by_name: row.resolved_exported_by_name ?? row.exported_by_name ?? null,
      exported_at: toIso(row.exported_at),
      request_id: row.request_id ?? null,
    };
  }

  /**
   * Loads ONLY persisted frozen run data for an APPROVED or LOCKED period.
   * Never invokes the calculation engine and never mutates any payroll data.
   */
  private async loadFrozenDataset(periodId: string): Promise<FrozenExportDataset> {
    const period = await payrollPhaseCService.getPeriodOrThrow(periodId);

    if (period.status !== 'APPROVED' && period.status !== 'LOCKED') {
      throw new AppError(
        'PERIOD_NOT_APPROVED',
        'Payroll export is only available for APPROVED or LOCKED periods. Approve the week first.',
        409
      );
    }

    const runRows: any[] = period.current_run_id
      ? await prisma.$queryRawUnsafe(
          `SELECT pr.*, u.name AS calculated_by_name
           FROM payroll_runs pr
           LEFT JOIN users u ON u.id = pr.calculated_by
           WHERE pr.id = ?
           LIMIT 1`,
          period.current_run_id
        )
      : await prisma.$queryRawUnsafe(
          `SELECT pr.*, u.name AS calculated_by_name
           FROM payroll_runs pr
           LEFT JOIN users u ON u.id = pr.calculated_by
           WHERE pr.period_id = ? AND pr.is_current = TRUE
           LIMIT 1`,
          periodId
        );

    if (runRows.length === 0) {
      throw new AppError(
        'NO_CURRENT_RUN',
        'No saved calculation run exists for this period.',
        409
      );
    }

    const runRow = runRows[0];
    const rulesSnapshot = parseJsonSafe<{ settings?: Partial<PayrollSettings> }>(
      runRow.rules_snapshot,
      {}
    );
    const currency = String(rulesSnapshot.settings?.currency || 'GBP');
    const currencyFmt = currency === 'GBP' ? '£#,##0.00' : '#,##0.00';

    const run: PayrollRunSummary = {
      id: runRow.id,
      period_id: runRow.period_id,
      run_number: Number(runRow.run_number),
      calculated_at: toIso(runRow.calculated_at),
      calculated_by: runRow.calculated_by,
      calculated_by_name: runRow.calculated_by_name ?? null,
      input_hash: runRow.input_hash,
      warnings: parseJsonSafe<string[]>(runRow.warnings_json, []),
      totals: parseJsonSafe(runRow.totals_json, {
        guard_count: 0,
        day_count: 0,
        total_paid_minutes: 0,
        total_gross_pence: 0,
        exception_count: 0,
      }),
      changed_dates: parseJsonSafe(runRow.changed_dates_json, []),
      is_current: Boolean(runRow.is_current),
      request_id: runRow.request_id ?? null,
    };

    const lineRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pl.*,
              u.name AS user_name,
              u.username AS user_username,
              u.id_number AS user_id_number,
              b.name AS branch_name,
              c.name AS client_name,
              s.name AS shift_name
       FROM payroll_lines pl
       LEFT JOIN users u ON u.id = pl.user_id
       LEFT JOIN branches b ON b.id = pl.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN shifts s ON s.id = pl.shift_id
       WHERE pl.run_id = ?
       ORDER BY pl.work_date ASC, pl.user_id ASC, pl.created_at ASC`,
      run.id
    );

    const guardMap = new Map<
      string,
      FrozenExportDataset['guardSummaries'][number]
    >();
    const runLineAdjustmentIds = new Set<string>();
    const dailyLines: FrozenExportDataset['dailyLines'] = [];

    for (const row of lineRows) {
      const userId = String(row.user_id);
      const userName = String(row.user_name || userId);
      const employeeRef = String(row.user_username || userId);
      const idNumber = row.user_id_number ? String(row.user_id_number) : '';
      const lineType = row.line_type as PayrollStoredLineType;
      const premiumKind = row.premium_kind ? String(row.premium_kind) : null;
      const minutes = Number(row.minutes ?? 0);
      const ratePence = Number(row.rate_pence ?? 0);
      const amountPence = Number(row.amount_pence ?? 0);

      if (row.adjustment_id) {
        runLineAdjustmentIds.add(String(row.adjustment_id));
      }

      let g = guardMap.get(userId);
      if (!g) {
        g = {
          user_id: userId,
          employee_ref: employeeRef,
          id_number: idNumber,
          name: userName,
          regular_minutes: 0,
          overtime_minutes: 0,
          premium_minutes: 0,
          paid_leave_minutes: 0,
          unpaid_leave_minutes: 0,
          regular_pence: 0,
          overtime_pence: 0,
          premium_pence: 0,
          leave_pence: 0,
          adjustment_pence: 0,
          gross_pence: 0,
        };
        guardMap.set(userId, g);
      }

      if (lineType === 'REGULAR') {
        g.regular_minutes += minutes;
        g.regular_pence += amountPence;
      } else if (lineType === 'OVERTIME') {
        g.overtime_minutes += minutes;
        g.overtime_pence += amountPence;
      } else if (lineType === 'PREMIUM') {
        g.premium_minutes += minutes;
        g.premium_pence += amountPence;
      } else if (lineType === 'PAID_LEAVE') {
        g.paid_leave_minutes += minutes;
        g.leave_pence += amountPence;
      } else if (lineType === 'UNPAID_LEAVE') {
        g.unpaid_leave_minutes += minutes;
      } else if (lineType === 'ADJUSTMENT') {
        g.adjustment_pence += amountPence;
      }
      g.gross_pence += amountPence;

      dailyLines.push({
        work_date: String(row.work_date).slice(0, 10),
        user_id: userId,
        id_number: idNumber,
        guard_name: userName,
        branch_name: row.branch_name ? String(row.branch_name) : '—',
        client_name: row.client_name ? String(row.client_name) : '—',
        shift_name: row.shift_name ? String(row.shift_name) : '—',
        line_type: premiumKind ? `${lineType} (${premiumKind})` : lineType,
        minutes,
        rate_pence: ratePence,
        amount_pence: amountPence,
      });
    }

    const guardSummaries = Array.from(guardMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const totals: FrozenExportDataset['totals'] = {
      regular_minutes: 0,
      overtime_minutes: 0,
      premium_minutes: 0,
      paid_leave_minutes: 0,
      unpaid_leave_minutes: 0,
      regular_pence: 0,
      overtime_pence: 0,
      premium_pence: 0,
      leave_pence: 0,
      adjustment_pence: 0,
      gross_pence: 0,
    };
    for (const g of guardSummaries) {
      totals.regular_minutes += g.regular_minutes;
      totals.overtime_minutes += g.overtime_minutes;
      totals.premium_minutes += g.premium_minutes;
      totals.paid_leave_minutes += g.paid_leave_minutes;
      totals.unpaid_leave_minutes += g.unpaid_leave_minutes;
      totals.regular_pence += g.regular_pence;
      totals.overtime_pence += g.overtime_pence;
      totals.premium_pence += g.premium_pence;
      totals.leave_pence += g.leave_pence;
      totals.adjustment_pence += g.adjustment_pence;
      totals.gross_pence += g.gross_pence;
    }

    // Frozen cutoff ensures edits made AFTER run calculation / approval never leak into exports
    const runCalculatedMs = new Date(run.calculated_at).getTime();
    const approvalCutoffMs = period.approved_at
      ? Math.max(runCalculatedMs, new Date(period.approved_at).getTime())
      : runCalculatedMs;

    const adjRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pa.*,
              u.name AS user_name,
              u.id_number AS user_id_number,
              cu.name AS created_by_name,
              rev.id AS reversed_by_id
       FROM payroll_adjustments pa
       LEFT JOIN users u ON u.id = pa.user_id
       LEFT JOIN users cu ON cu.id = pa.created_by
       LEFT JOIN payroll_adjustments rev ON rev.reverses_id = pa.id
       WHERE pa.period_id = ?
       ORDER BY pa.created_at ASC`,
      periodId
    );

    const adjustments: FrozenExportDataset['adjustments'] = adjRows
      .filter((a) => {
        const createdMs = new Date(toIso(a.created_at)).getTime();
        return runLineAdjustmentIds.has(String(a.id)) || createdMs <= runCalculatedMs;
      })
      .map((a) => {
        let reversalLink = '—';
        if (a.reverses_id) {
          reversalLink = `Reverses ${String(a.reverses_id)}`;
        } else if (a.reversed_by_id) {
          reversalLink = `Reversed by ${String(a.reversed_by_id)}`;
        }
        return {
          id: String(a.id),
          type: a.type as PayrollAdjustmentType,
          id_number: a.user_id_number ? String(a.user_id_number) : '',
          guard_name: String(a.user_name || a.user_id),
          minutes: a.minutes !== null && a.minutes !== undefined ? Number(a.minutes) : null,
          amount_pence:
            a.amount_pence !== null && a.amount_pence !== undefined
              ? Number(a.amount_pence)
              : null,
          reason: String(a.reason || ''),
          who: String(a.created_by_name || a.created_by),
          when: toIso(a.created_at),
          reversal_link: reversalLink,
        };
      });

    const exRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pe.*,
              u.name AS user_name,
              u.id_number AS user_id_number,
              ru.name AS resolved_by_name
       FROM payroll_exceptions pe
       LEFT JOIN users u ON u.id = pe.user_id
       LEFT JOIN users ru ON ru.id = pe.resolved_by
       WHERE pe.period_id = ?
         AND pe.status IN ('resolved', 'ignored')
       ORDER BY pe.work_date ASC, pe.created_at ASC`,
      periodId
    );

    const resolvedExceptions: FrozenExportDataset['resolvedExceptions'] = exRows
      .filter((ex) => {
        if (!ex.resolved_at) return true;
        return new Date(toIso(ex.resolved_at)).getTime() <= approvalCutoffMs;
      })
      .map((ex) => ({
        type: String(ex.type),
        id_number: ex.user_id_number ? String(ex.user_id_number) : '',
        guard_name: String(ex.user_name || ex.user_id),
        work_date: String(ex.work_date).slice(0, 10),
        resolution: String(ex.resolution || ex.status),
        note: String(ex.resolution_note || ''),
        who: String(ex.resolved_by_name || ex.resolved_by || '—'),
        when: toIsoOrNull(ex.resolved_at) || toIso(ex.updated_at),
      }));

    return {
      period,
      run,
      currency,
      currencyFmt,
      guardSummaries,
      totals,
      dailyLines,
      adjustments,
      resolvedExceptions,
    };
  }

  private buildWorkbookBuffer(
    data: FrozenExportDataset,
    actor: PayrollActor,
    exportedAtIso: string,
    includeIdNumber: boolean
  ): Buffer {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Info
    const infoSheet = buildStyledSheet(
      ['Field', 'Value'],
      [
        [textCell('Company Name'), textCell(DEFAULT_COMPANY_NAME)],
        [
          textCell('Period'),
          textCell(formatPeriodDisplayRange(data.period.start_date, data.period.end_date)),
        ],
        [
          textCell('Period Dates'),
          textCell(`${data.period.start_date} to ${data.period.end_date}`),
        ],
        [textCell('Status'), textCell(data.period.status)],
        [textCell('Run Number'), intCell(data.run.run_number)],
        [textCell('Exported By'), textCell(actor.name || actor.id)],
        [textCell('Exported When'), textCell(exportedAtIso)],
        [textCell('Include ID Number'), textCell(includeIdNumber ? 'Yes' : 'No')],
        [
          textCell('Notice'),
          textCell('Approved hours and gross pay only, not final payroll.'),
        ],
      ]
    );
    XLSX.utils.book_append_sheet(wb, infoSheet, 'Info');

    // Sheet 2: Summary
    const summaryHeaders = [
      'Employee Reference',
      ...(includeIdNumber ? ['ID Number'] : []),
      'Name',
      'Regular Hours',
      'Overtime Hours',
      'Premium Hours',
      'Paid Leave Hours',
      'Unpaid Leave Hours',
      'Regular Pay',
      'Overtime Pay',
      'Premium Pay',
      'Leave Pay',
      'Adjustments',
      'Gross Pay',
    ];
    const summaryRows: CellSpec[][] = data.guardSummaries.map((g) => [
      textCell(g.employee_ref),
      ...(includeIdNumber ? [textCell(g.id_number)] : []),
      textCell(g.name),
      hoursCell(g.regular_minutes),
      hoursCell(g.overtime_minutes),
      hoursCell(g.premium_minutes),
      hoursCell(g.paid_leave_minutes),
      hoursCell(g.unpaid_leave_minutes),
      moneyCell(g.regular_pence, data.currencyFmt),
      moneyCell(g.overtime_pence, data.currencyFmt),
      moneyCell(g.premium_pence, data.currencyFmt),
      moneyCell(g.leave_pence, data.currencyFmt),
      moneyCell(g.adjustment_pence, data.currencyFmt),
      moneyCell(g.gross_pence, data.currencyFmt),
    ]);
    summaryRows.push([
      textCell('Totals'),
      ...(includeIdNumber ? [textCell('')] : []),
      textCell(''),
      hoursCell(data.totals.regular_minutes),
      hoursCell(data.totals.overtime_minutes),
      hoursCell(data.totals.premium_minutes),
      hoursCell(data.totals.paid_leave_minutes),
      hoursCell(data.totals.unpaid_leave_minutes),
      moneyCell(data.totals.regular_pence, data.currencyFmt),
      moneyCell(data.totals.overtime_pence, data.currencyFmt),
      moneyCell(data.totals.premium_pence, data.currencyFmt),
      moneyCell(data.totals.leave_pence, data.currencyFmt),
      moneyCell(data.totals.adjustment_pence, data.currencyFmt),
      moneyCell(data.totals.gross_pence, data.currencyFmt),
    ]);
    XLSX.utils.book_append_sheet(wb, buildStyledSheet(summaryHeaders, summaryRows), 'Summary');

    // Sheet 3: Daily detail
    const dailyHeaders = [
      'Date',
      ...(includeIdNumber ? ['ID Number'] : []),
      'Guard',
      'Branch',
      'Client',
      'Shift',
      'Line Type',
      'Minutes',
      'Hours',
      'Rate',
      'Amount',
    ];
    const dailyRows: CellSpec[][] = data.dailyLines.map((l) => [
      textCell(l.work_date),
      ...(includeIdNumber ? [textCell(l.id_number)] : []),
      textCell(l.guard_name),
      textCell(l.branch_name),
      textCell(l.client_name),
      textCell(l.shift_name),
      textCell(l.line_type),
      intCell(l.minutes),
      hoursCell(l.minutes),
      moneyCell(l.rate_pence, data.currencyFmt),
      moneyCell(l.amount_pence, data.currencyFmt),
    ]);
    XLSX.utils.book_append_sheet(
      wb,
      buildStyledSheet(dailyHeaders, dailyRows),
      'Daily detail'
    );

    // Sheet 4: Adjustments
    const adjHeaders = [
      'Type',
      ...(includeIdNumber ? ['ID Number'] : []),
      'Guard',
      'Minutes or Amount',
      'Reason',
      'Who',
      'When',
      'Reversal Link',
    ];
    const adjRows: CellSpec[][] = data.adjustments.map((a) => [
      textCell(a.type),
      ...(includeIdNumber ? [textCell(a.id_number)] : []),
      textCell(a.guard_name),
      a.amount_pence !== null
        ? moneyCell(a.amount_pence, data.currencyFmt)
        : a.minutes !== null
        ? textCell(`${a.minutes} min`)
        : textCell('—'),
      textCell(a.reason),
      textCell(a.who),
      textCell(a.when),
      textCell(a.reversal_link),
    ]);
    XLSX.utils.book_append_sheet(wb, buildStyledSheet(adjHeaders, adjRows), 'Adjustments');

    // Sheet 5: Exceptions resolved
    const excHeaders = [
      'Type',
      ...(includeIdNumber ? ['ID Number'] : []),
      'Guard',
      'Day',
      'Resolution',
      'Note',
      'Who',
      'When',
    ];
    const excRows: CellSpec[][] = data.resolvedExceptions.map((e) => [
      textCell(e.type),
      ...(includeIdNumber ? [textCell(e.id_number)] : []),
      textCell(e.guard_name),
      textCell(e.work_date),
      textCell(e.resolution),
      textCell(e.note),
      textCell(e.who),
      textCell(e.when),
    ]);
    XLSX.utils.book_append_sheet(
      wb,
      buildStyledSheet(excHeaders, excRows),
      'Exceptions resolved'
    );

    const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const rawBuf = Buffer.isBuffer(out) ? out : Buffer.from(out);
    return applyFrozenHeaderRowToXlsx(rawBuf);
  }

  private buildCsvZipBuffer(data: FrozenExportDataset, includeIdNumber: boolean): Buffer {
    const summaryHeaders = [
      'Employee Reference',
      ...(includeIdNumber ? ['ID Number'] : []),
      'Name',
      'Regular Hours',
      'Overtime Hours',
      'Premium Hours',
      'Paid Leave Hours',
      'Unpaid Leave Hours',
      'Regular Pay',
      'Overtime Pay',
      'Premium Pay',
      'Leave Pay',
      'Adjustments',
      'Gross Pay',
    ];
    const summaryRows: Array<Array<string | number>> = data.guardSummaries.map((g) => [
      g.employee_ref,
      ...(includeIdNumber ? [g.id_number] : []),
      g.name,
      minutesToFixedHours(g.regular_minutes),
      minutesToFixedHours(g.overtime_minutes),
      minutesToFixedHours(g.premium_minutes),
      minutesToFixedHours(g.paid_leave_minutes),
      minutesToFixedHours(g.unpaid_leave_minutes),
      penceToFixedPounds(g.regular_pence),
      penceToFixedPounds(g.overtime_pence),
      penceToFixedPounds(g.premium_pence),
      penceToFixedPounds(g.leave_pence),
      penceToFixedPounds(g.adjustment_pence),
      penceToFixedPounds(g.gross_pence),
    ]);
    summaryRows.push([
      'Totals',
      ...(includeIdNumber ? [''] : []),
      '',
      minutesToFixedHours(data.totals.regular_minutes),
      minutesToFixedHours(data.totals.overtime_minutes),
      minutesToFixedHours(data.totals.premium_minutes),
      minutesToFixedHours(data.totals.paid_leave_minutes),
      minutesToFixedHours(data.totals.unpaid_leave_minutes),
      penceToFixedPounds(data.totals.regular_pence),
      penceToFixedPounds(data.totals.overtime_pence),
      penceToFixedPounds(data.totals.premium_pence),
      penceToFixedPounds(data.totals.leave_pence),
      penceToFixedPounds(data.totals.adjustment_pence),
      penceToFixedPounds(data.totals.gross_pence),
    ]);

    const dailyHeaders = [
      'Date',
      ...(includeIdNumber ? ['ID Number'] : []),
      'Guard',
      'Branch',
      'Client',
      'Shift',
      'Line Type',
      'Minutes',
      'Hours',
      'Rate',
      'Amount',
    ];
    const dailyRows: Array<Array<string | number>> = data.dailyLines.map((l) => [
      l.work_date,
      ...(includeIdNumber ? [l.id_number] : []),
      l.guard_name,
      l.branch_name,
      l.client_name,
      l.shift_name,
      l.line_type,
      l.minutes,
      minutesToFixedHours(l.minutes),
      penceToFixedPounds(l.rate_pence),
      penceToFixedPounds(l.amount_pence),
    ]);

    const summaryCsv = encodeCsvUtf8Bom(summaryHeaders, summaryRows);
    const dailyCsv = encodeCsvUtf8Bom(dailyHeaders, dailyRows);

    return buildZipBuffer([
      {
        name: `payroll-${data.period.start_date}-to-${data.period.end_date}-summary.csv`,
        data: summaryCsv,
      },
      {
        name: `payroll-${data.period.start_date}-to-${data.period.end_date}-daily-detail.csv`,
        data: dailyCsv,
      },
    ]);
  }

  async exportPeriod(
    periodId: string,
    query: ExportPeriodQuery,
    actor: PayrollActor,
    req?: Request
  ): Promise<{ exportRecord: PayrollExportRecord; buffer: Buffer }> {
    const data = await this.loadFrozenDataset(periodId);
    const exportedAt = new Date();
    const exportedAtIso = exportedAt.toISOString();
    const includeIdNumber = Boolean(query.include_id_number);

    const buffer =
      query.format === 'csv'
        ? this.buildCsvZipBuffer(data, includeIdNumber)
        : this.buildWorkbookBuffer(data, actor, exportedAtIso, includeIdNumber);

    const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
    const exportId = crypto.randomUUID();
    const ext = query.format === 'csv' ? 'zip' : 'xlsx';
    const mimeType =
      query.format === 'csv'
        ? 'application/zip'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const fileName = `payroll-${data.period.start_date}-to-${data.period.end_date}-run${data.run.run_number}-${exportId.slice(0, 8)}.${ext}`;

    if (!fs.existsSync(EXPORTS_DIR)) {
      fs.mkdirSync(EXPORTS_DIR, { recursive: true });
    }
    const filePath = path.join(EXPORTS_DIR, fileName);
    fs.writeFileSync(filePath, buffer);

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_exports
       (id, export_kind, period_id, run_id, run_number, client_id, month, format, file_name, file_path, mime_type, size_bytes, checksum, include_id_number, exported_by, exported_by_name, exported_at, request_id)
       VALUES (?, 'payroll', ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      exportId,
      data.period.id,
      data.run.id,
      data.run.run_number,
      query.format,
      fileName,
      filePath,
      mimeType,
      buffer.length,
      checksum,
      includeIdNumber,
      actor.id,
      actor.name ?? null,
      exportedAt,
      query.request_id ?? null
    );

    const exportRecord: PayrollExportRecord = {
      id: exportId,
      export_kind: 'payroll',
      period_id: data.period.id,
      run_id: data.run.id,
      run_number: data.run.run_number,
      client_id: null,
      month: null,
      format: query.format,
      file_name: fileName,
      file_path: filePath,
      mime_type: mimeType,
      size_bytes: buffer.length,
      checksum,
      include_id_number: includeIdNumber,
      exported_by: actor.id,
      exported_by_name: actor.name ?? null,
      exported_at: exportedAtIso,
      request_id: query.request_id ?? null,
    };

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_EXPORT',
      entity: 'payroll_export',
      entityId: exportId,
      details: {
        period_id: data.period.id,
        run_id: data.run.id,
        run_number: data.run.run_number,
        format: query.format,
        include_id_number: includeIdNumber,
        checksum,
        size_bytes: buffer.length,
      },
      req,
    });

    return { exportRecord, buffer };
  }

  async listPeriodExports(periodId: string): Promise<PayrollExportRecord[]> {
    await payrollPhaseCService.getPeriodOrThrow(periodId);
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT px.*, COALESCE(px.exported_by_name, u.name) AS resolved_exported_by_name
       FROM payroll_exports px
       LEFT JOIN users u ON u.id = px.exported_by
       WHERE px.period_id = ?
       ORDER BY px.exported_at DESC`,
      periodId
    );
    return rows.map((r) => this.formatExportRow(r));
  }

  async downloadSavedExport(
    exportId: string,
    actor: PayrollActor,
    req?: Request
  ): Promise<{ exportRecord: PayrollExportRecord; buffer: Buffer }> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT px.*, COALESCE(px.exported_by_name, u.name) AS resolved_exported_by_name
       FROM payroll_exports px
       LEFT JOIN users u ON u.id = px.exported_by
       WHERE px.id = ?
       LIMIT 1`,
      exportId
    );
    if (rows.length === 0) {
      throw new AppError('EXPORT_NOT_FOUND', 'Saved payroll export not found.', 404);
    }

    const record = this.formatExportRow(rows[0]);
    if (!fs.existsSync(record.file_path)) {
      throw new AppError(
        'EXPORT_FILE_MISSING',
        'Saved export file is no longer present on disk.',
        404
      );
    }

    const buffer = fs.readFileSync(record.file_path);
    const actualChecksum = crypto.createHash('sha256').update(buffer).digest('hex');
    if (actualChecksum !== record.checksum) {
      throw new AppError(
        'EXPORT_CHECKSUM_MISMATCH',
        'Saved export file integrity check failed.',
        500
      );
    }

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_EXPORT_DOWNLOAD',
      entity: 'payroll_export',
      entityId: record.id,
      details: {
        period_id: record.period_id,
        run_id: record.run_id,
        format: record.format,
        checksum: record.checksum,
      },
      req,
    });

    return { exportRecord: record, buffer };
  }
}

export const payrollPhaseFService = new PayrollPhaseFService();
