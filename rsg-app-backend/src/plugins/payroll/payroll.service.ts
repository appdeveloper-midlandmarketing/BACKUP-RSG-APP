import crypto from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { emitPayrollEvent } from './payroll.events';
import {
  ALL_EXCEPTION_TYPES,
  DEFAULT_WEEKEND_DAYS,
  syncLeavePayRulesWithDb,
} from './payroll.db';
import type {
  BranchRateOverride,
  EmployeeBranchSummary,
  EmployeeRateCard,
  EmployeeRateHistoryResponse,
  EmployeeRateSummary,
  LeavePayRule,
  LivePayUpdateMode,
  PayFrequency,
  PayrollExceptionType,
  PayrollSettings,
  RateType,
  ResolvedRatesForDate,
  WeekdayName,
} from './types';
import type {
  CreateBranchRateInput,
  CreateEmployeeRateInput,
  ListBranchRatesQuery,
  ListRatesQuery,
  UpdateLeavePayRulesInput,
  UpdatePayrollSettingsInput,
} from './payroll.validation';

export interface PayrollActor {
  id: string;
  name: string;
  role: string;
}

const toIso = (val: unknown): string => {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
};

const parseJsonArray = <T>(val: unknown, fallback: T[]): T[] => {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? (parsed as T[]) : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
};

const toNumOrNull = (val: unknown): number | null => {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : n;
};

const toIntOrNull = (val: unknown): number | null => {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : Math.trunc(n);
};

export const getTodayInTimeZone = (timezone = 'Europe/London'): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

const subtractDays = (ymd: string, days: number): string => {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() - days);
  return dt.toISOString().slice(0, 10);
};

const subtractOneDay = (ymd: string): string => subtractDays(ymd, 1);

export const computeMultiplierRatePence = (
  hourlyRatePence: number,
  multiplier: number
): number => {
  const milliMultiplier = Math.round(multiplier * 1000);
  return Math.round((hourlyRatePence * milliMultiplier) / 1000);
};

const isEffectiveOnDate = (
  row: { effective_from: string; effective_to: string | null },
  date: string
): boolean => {
  if (row.effective_from > date) return false;
  if (row.effective_to && row.effective_to < date) return false;
  return true;
};

function annotateRateHistory<
  T extends {
    id: string;
    effective_from: string;
    effective_to: string | null;
    created_at: string;
  }
>(rows: T[], asOf: string): (T & { computed_effective_to: string | null; status: 'active' | 'upcoming' | 'superseded' })[] {
  // Sort newest effective_from first, then newest created_at first
  const sorted = [...rows].sort((a, b) => {
    if (a.effective_from !== b.effective_from) {
      return b.effective_from.localeCompare(a.effective_from);
    }
    return b.created_at.localeCompare(a.created_at);
  });

  // Identify the active row on asOf (first matching in sorted order)
  const activeId = sorted.find((r) => isEffectiveOnDate(r, asOf))?.id ?? null;

  return sorted.map((row, idx) => {
    const newerRow = idx > 0 ? sorted[idx - 1] : null;
    let computedTo: string | null = row.effective_to;
    if (!computedTo && newerRow) {
      computedTo =
        newerRow.effective_from > row.effective_from
          ? subtractOneDay(newerRow.effective_from)
          : newerRow.effective_from;
    }

    let status: 'active' | 'upcoming' | 'superseded';
    if (row.id === activeId) {
      status = 'active';
    } else if (row.effective_from > asOf) {
      status = 'upcoming';
    } else {
      status = 'superseded';
    }

    return {
      ...row,
      computed_effective_to: computedTo,
      status,
    };
  });
}

export class PayrollService {
  private formatEmployeeRateRow(row: any): EmployeeRateCard {
    return {
      id: row.id,
      user_id: row.user_id,
      hourly_rate_pence: Number(row.hourly_rate_pence),
      overtime_type: (row.overtime_type as RateType | null) ?? null,
      overtime_rate_pence: toIntOrNull(row.overtime_rate_pence),
      overtime_multiplier: toNumOrNull(row.overtime_multiplier),
      effective_from: String(row.effective_from).slice(0, 10),
      effective_from_time: row.effective_from_time ? String(row.effective_from_time).slice(0, 5) : null,
      effective_to: row.effective_to ? String(row.effective_to).slice(0, 10) : null,
      reason: row.reason,
      created_by: row.created_by ?? null,
      created_by_name: row.created_by_name ?? null,
      request_id: row.request_id,
      created_at: toIso(row.created_at),
    };
  }

  private formatBranchRateRow(row: any): BranchRateOverride {
    return {
      id: row.id,
      branch_id: row.branch_id,
      branch_name: row.branch_name ?? null,
      branch_client_name: row.branch_client_name ?? null,
      user_id: row.user_id ?? null,
      user_name: row.user_name ?? null,
      hourly_rate_pence: toIntOrNull(row.hourly_rate_pence),
      overtime_type: (row.overtime_type as RateType | null) ?? null,
      overtime_rate_pence: toIntOrNull(row.overtime_rate_pence),
      overtime_multiplier: toNumOrNull(row.overtime_multiplier),
      effective_from: String(row.effective_from).slice(0, 10),
      effective_from_time: row.effective_from_time ? String(row.effective_from_time).slice(0, 5) : null,
      effective_to: row.effective_to ? String(row.effective_to).slice(0, 10) : null,
      reason: row.reason,
      created_by: row.created_by ?? null,
      created_by_name: row.created_by_name ?? null,
      request_id: row.request_id,
      created_at: toIso(row.created_at),
    };
  }

  private formatLeavePayRuleRow(row: any): LeavePayRule {
    return {
      id: row.id,
      leave_type_id: row.leave_type_id,
      leave_type_key: row.leave_type_key,
      leave_type_name: row.leave_type_name,
      is_paid: Boolean(row.is_paid),
      updated_by: row.updated_by ?? null,
      updated_at: toIso(row.updated_at),
    };
  }

  private formatSettingsRow(row: any, leavePayRules: LeavePayRule[]): PayrollSettings {
    return {
      id: row.id,
      version: Number(row.version),
      pay_frequency: (row.pay_frequency as PayFrequency) || 'weekly',
      week_start_day: (row.week_start_day as WeekdayName) || 'monday',
      month_start_day: Number(row.month_start_day ?? 1),
      timezone: row.timezone || 'Europe/London',
      currency: row.currency || 'GBP',
      daily_pay_generation_time: row.daily_pay_generation_time || '06:00',
      live_update_mode: (row.live_update_mode === 'EVERY_MINUTE'
        ? 'EVERY_MINUTE'
        : 'HOURLY') as LivePayUpdateMode,
      query_reopen_days: Number(row.query_reopen_days ?? 7),
      block_approval_with_open_queries: Boolean(row.block_approval_with_open_queries),
      overtime_mode: 'after_scheduled_end',
      default_overtime: {
        type: (row.default_overtime_type as RateType) || 'multiplier',
        rate_pence: toIntOrNull(row.default_overtime_rate_pence),
        multiplier: toNumOrNull(row.default_overtime_multiplier),
      },
      night_premium: {
        enabled: Boolean(row.night_premium_enabled),
        type: (row.night_premium_type as RateType) || 'multiplier',
        rate_pence: toIntOrNull(row.night_premium_rate_pence),
        multiplier: toNumOrNull(row.night_premium_multiplier),
        window_start: row.night_window_start || '22:00',
        window_end: row.night_window_end || '06:00',
      },
      weekend_premium: {
        enabled: Boolean(row.weekend_premium_enabled),
        type: (row.weekend_premium_type as RateType) || 'multiplier',
        rate_pence: toIntOrNull(row.weekend_premium_rate_pence),
        multiplier: toNumOrNull(row.weekend_premium_multiplier),
        days: parseJsonArray<WeekdayName>(row.weekend_days, DEFAULT_WEEKEND_DAYS),
      },
      bank_holiday_premium: {
        enabled: Boolean(row.bank_holiday_premium_enabled),
        type: (row.bank_holiday_premium_type as RateType) || 'multiplier',
        rate_pence: toIntOrNull(row.bank_holiday_premium_rate_pence),
        multiplier: toNumOrNull(row.bank_holiday_premium_multiplier),
        dates: parseJsonArray<string>(row.bank_holiday_dates, []),
      },
      blocking_exception_types: parseJsonArray<PayrollExceptionType>(
        row.blocking_exception_types,
        ALL_EXCEPTION_TYPES
      ),
      leave_pay_rules: leavePayRules,
      changed_by: row.changed_by ?? null,
      changed_by_name: row.changed_by_name ?? null,
      reason: row.reason ?? null,
      created_at: toIso(row.created_at),
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // SETTINGS & LEAVE PAY RULES
  // ──────────────────────────────────────────────────────────────────────────

  async getLeavePayRules(): Promise<LeavePayRule[]> {
    await syncLeavePayRulesWithDb();
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_leave_pay_rules ORDER BY leave_type_name ASC`
    );
    return rows.map((r) => this.formatLeavePayRuleRow(r));
  }

  async getSettings(): Promise<PayrollSettings> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT ps.*, u.name AS changed_by_name
       FROM payroll_settings ps
       LEFT JOIN users u ON u.id = ps.changed_by
       ORDER BY ps.version DESC, ps.created_at DESC
       LIMIT 1`
    );

    if (rows.length === 0) {
      throw new AppError(
        'PAYROLL_SETTINGS_NOT_FOUND',
        'Payroll settings have not been initialized',
        404
      );
    }

    const leavePayRules = await this.getLeavePayRules();
    return this.formatSettingsRow(rows[0], leavePayRules);
  }

  async updateSettings(
    actor: PayrollActor,
    input: UpdatePayrollSettingsInput,
    req?: Request
  ): Promise<PayrollSettings> {
    // Idempotency check
    const existingByReq: any[] = await prisma.$queryRawUnsafe(
      `SELECT ps.*, u.name AS changed_by_name
       FROM payroll_settings ps
       LEFT JOIN users u ON u.id = ps.changed_by
       WHERE ps.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existingByReq.length > 0) {
      const leavePayRules = await this.getLeavePayRules();
      return this.formatSettingsRow(existingByReq[0], leavePayRules);
    }

    const currentRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COALESCE(MAX(version), 0) AS max_version FROM payroll_settings`
    );
    const nextVersion = Number(currentRows[0]?.max_version ?? 0) + 1;

    const weekendDays = Array.from(new Set(input.weekend_premium.days));
    const bankHolidayDates = Array.from(new Set(input.bank_holiday_premium.dates)).sort();
    const blockingExceptions = Array.from(new Set(input.blocking_exception_types));

    const newId = crypto.randomUUID();

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_settings (
        id, version, pay_frequency, week_start_day, month_start_day, timezone, currency,
        daily_pay_generation_time, live_update_mode, query_reopen_days, block_approval_with_open_queries,
        overtime_mode,
        default_overtime_type, default_overtime_rate_pence, default_overtime_multiplier,
        night_premium_enabled, night_premium_type, night_premium_rate_pence, night_premium_multiplier,
        night_window_start, night_window_end,
        weekend_premium_enabled, weekend_premium_type, weekend_premium_rate_pence, weekend_premium_multiplier,
        weekend_days,
        bank_holiday_premium_enabled, bank_holiday_premium_type, bank_holiday_premium_rate_pence, bank_holiday_premium_multiplier,
        bank_holiday_dates,
        blocking_exception_types,
        changed_by, reason, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId,
      nextVersion,
      input.pay_frequency,
      input.week_start_day,
      input.month_start_day,
      input.timezone,
      input.currency,
      input.daily_pay_generation_time,
      input.live_update_mode ?? 'HOURLY',
      input.query_reopen_days,
      input.block_approval_with_open_queries,
      input.overtime_mode,
      input.default_overtime.type,
      input.default_overtime.type === 'fixed' ? input.default_overtime.rate_pence ?? null : null,
      input.default_overtime.type === 'multiplier' ? input.default_overtime.multiplier ?? null : null,
      input.night_premium.enabled,
      input.night_premium.type,
      input.night_premium.type === 'fixed' ? input.night_premium.rate_pence ?? null : null,
      input.night_premium.type === 'multiplier' ? input.night_premium.multiplier ?? null : null,
      input.night_premium.window_start,
      input.night_premium.window_end,
      input.weekend_premium.enabled,
      input.weekend_premium.type,
      input.weekend_premium.type === 'fixed' ? input.weekend_premium.rate_pence ?? null : null,
      input.weekend_premium.type === 'multiplier' ? input.weekend_premium.multiplier ?? null : null,
      JSON.stringify(weekendDays),
      input.bank_holiday_premium.enabled,
      input.bank_holiday_premium.type,
      input.bank_holiday_premium.type === 'fixed' ? input.bank_holiday_premium.rate_pence ?? null : null,
      input.bank_holiday_premium.type === 'multiplier' ? input.bank_holiday_premium.multiplier ?? null : null,
      JSON.stringify(bankHolidayDates),
      JSON.stringify(blockingExceptions),
      actor.id,
      input.reason ?? null,
      input.request_id
    );

    if (input.leave_pay_rules && input.leave_pay_rules.length > 0) {
      await syncLeavePayRulesWithDb();
      for (const rule of input.leave_pay_rules) {
        const existingRule: any[] = await prisma.$queryRawUnsafe(
          `SELECT id FROM payroll_leave_pay_rules WHERE leave_type_id = ? LIMIT 1`,
          rule.leave_type_id
        );
        if (existingRule.length === 0) {
          throw new AppError(
            'LEAVE_TYPE_NOT_FOUND',
            `Leave type '${rule.leave_type_id}' not found in payroll leave pay rules`,
            404
          );
        }
        await prisma.$executeRawUnsafe(
          `UPDATE payroll_leave_pay_rules
           SET is_paid = ?, updated_by = ?, request_id = ?
           WHERE leave_type_id = ?`,
          rule.is_paid,
          actor.id,
          input.request_id,
          rule.leave_type_id
        );
      }
    }

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_SETTINGS_UPDATED',
      entity: 'payroll_settings',
      entityId: newId,
      details: {
        version: nextVersion,
        pay_frequency: input.pay_frequency,
        week_start_day: input.week_start_day,
        timezone: input.timezone,
        currency: input.currency,
        live_update_mode: input.live_update_mode ?? 'HOURLY',
        request_id: input.request_id,
      },
      req,
    });

    emitPayrollEvent({
      type: 'settings_updated',
    });

    return this.getSettings();
  }

  async updateLeavePayRules(
    actor: PayrollActor,
    input: UpdateLeavePayRulesInput,
    req?: Request
  ): Promise<LeavePayRule[]> {
    // Idempotency check
    const alreadyApplied: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_leave_pay_rules WHERE request_id = ? LIMIT 1`,
      input.request_id
    );
    if (alreadyApplied.length > 0) {
      return this.getLeavePayRules();
    }

    await syncLeavePayRulesWithDb();

    for (const rule of input.rules) {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM payroll_leave_pay_rules WHERE leave_type_id = ? LIMIT 1`,
        rule.leave_type_id
      );
      if (existing.length === 0) {
        throw new AppError(
          'LEAVE_TYPE_NOT_FOUND',
          `Leave type '${rule.leave_type_id}' was not found`,
          404
        );
      }
    }

    for (const rule of input.rules) {
      await prisma.$executeRawUnsafe(
        `UPDATE payroll_leave_pay_rules
         SET is_paid = ?, updated_by = ?, request_id = ?
         WHERE leave_type_id = ?`,
        rule.is_paid,
        actor.id,
        input.request_id,
        rule.leave_type_id
      );
    }

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_LEAVE_PAY_RULES_UPDATED',
      entity: 'payroll_leave_pay_rules',
      entityId: input.request_id,
      details: {
        rules: input.rules,
        request_id: input.request_id,
      },
      req,
    });

    return this.getLeavePayRules();
  }

  // ──────────────────────────────────────────────────────────────────────────
  // RATE CARDS (EMPLOYEE RATES & BRANCH OVERRIDES)
  // ──────────────────────────────────────────────────────────────────────────

  async listEmployeeRates(query: ListRatesQuery): Promise<{
    as_of: string;
    employees: EmployeeRateSummary[];
    missing_rate_count: number;
  }> {
    const settings = await this.getSettings();
    const asOf = query.as_of || getTodayInTimeZone(settings.timezone);
    const windowStartDate = subtractDays(asOf, 30);
    const windowStartUtc = new Date(`${windowStartDate}T00:00:00.000Z`);
    const asOfStartUtc = new Date(`${asOf}T00:00:00.000Z`);
    const asOfEndUtc = new Date(`${asOf}T23:59:59.999Z`);

    const where: any = {};
    if (query.search) {
      where.OR = [
        { name: { contains: query.search } },
        { email: { contains: query.search } },
        { position: { contains: query.search } },
      ];
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        position: true,
      },
      orderBy: [{ name: 'asc' }],
    });

    // Determine branch associations strictly from shift_assignments (currently or in the last 30 days)
    const assignmentRows = await prisma.shiftAssignment.findMany({
      where: {
        shift: { deleted_at: null },
        start_date: { lte: asOfEndUtc },
        OR: [{ end_date: null }, { end_date: { gte: windowStartUtc } }],
      },
      select: {
        user_id: true,
        start_date: true,
        end_date: true,
        shift: {
          select: {
            branch_id: true,
            branch: {
              select: {
                id: true,
                name: true,
                deleted_at: true,
                client: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    const recentBranchIdsByUser = new Map<string, Set<string>>();
    const currentBranchesByUser = new Map<string, Map<string, EmployeeBranchSummary>>();

    for (const a of assignmentRows) {
      const branch = a.shift?.branch;
      if (!branch || branch.deleted_at !== null) continue;

      const startDt = a.start_date instanceof Date ? a.start_date : new Date(a.start_date);
      const endDt = a.end_date ? (a.end_date instanceof Date ? a.end_date : new Date(a.end_date)) : null;

      if (startDt > asOfEndUtc) continue;
      if (endDt && endDt < windowStartUtc) continue;

      let recentSet = recentBranchIdsByUser.get(a.user_id);
      if (!recentSet) {
        recentSet = new Set<string>();
        recentBranchIdsByUser.set(a.user_id, recentSet);
      }
      recentSet.add(branch.id);

      // Active currently on asOf
      if (!endDt || endDt >= asOfStartUtc) {
        let curMap = currentBranchesByUser.get(a.user_id);
        if (!curMap) {
          curMap = new Map<string, EmployeeBranchSummary>();
          currentBranchesByUser.set(a.user_id, curMap);
        }
        if (!curMap.has(branch.id)) {
          curMap.set(branch.id, {
            id: branch.id,
            name: branch.name,
            client_name: branch.client?.name ?? null,
          });
        }
      }
    }

    const filteredUsers = query.branch_id
      ? users.filter((u) => recentBranchIdsByUser.get(u.id)?.has(query.branch_id!) ?? false)
      : users;

    const empRateRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT per.*, u.name AS created_by_name
       FROM payroll_employee_rates per
       LEFT JOIN users u ON u.id = per.created_by
       ORDER BY per.effective_from DESC, per.created_at DESC`
    );

    const branchRateRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pbr.*, b.name AS branch_name, c.name AS branch_client_name, u.name AS created_by_name
       FROM payroll_branch_rates pbr
       LEFT JOIN branches b ON b.id = pbr.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users u ON u.id = pbr.created_by
       WHERE pbr.user_id IS NOT NULL
       ORDER BY pbr.effective_from DESC, pbr.created_at DESC`
    );

    const ratesByUser = new Map<string, EmployeeRateCard[]>();
    for (const r of empRateRows) {
      const formatted = this.formatEmployeeRateRow(r);
      const list = ratesByUser.get(formatted.user_id) || [];
      list.push(formatted);
      ratesByUser.set(formatted.user_id, list);
    }

    const branchOverridesByUser = new Map<string, BranchRateOverride[]>();
    for (const r of branchRateRows) {
      const formatted = this.formatBranchRateRow(r);
      if (!formatted.user_id) continue;
      const list = branchOverridesByUser.get(formatted.user_id) || [];
      list.push(formatted);
      branchOverridesByUser.set(formatted.user_id, list);
    }

    let employees: EmployeeRateSummary[] = filteredUsers.map((u) => {
      const userRates = annotateRateHistory(ratesByUser.get(u.id) || [], asOf);
      const currentRate = userRates.find((r) => r.status === 'active') || null;
      const upcomingRate =
        userRates
          .filter((r) => r.status === 'upcoming')
          .sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0] || null;

      const userBranchOverrides = annotateRateHistory(
        branchOverridesByUser.get(u.id) || [],
        asOf
      ).filter((o) => o.status === 'active');

      const hasEmployeeOrBranchHourly =
        Boolean(currentRate) ||
        userBranchOverrides.some((o) => o.hourly_rate_pence !== null);

      const currentBranches = Array.from(
        currentBranchesByUser.get(u.id)?.values() ?? []
      ).sort((a, b) => a.name.localeCompare(b.name));

      const formattedBranchLabel =
        currentBranches.length > 0
          ? currentBranches
              .map((b) => (b.client_name ? `${b.name} (${b.client_name})` : b.name))
              .join(', ')
          : null;

      return {
        user_id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status,
        position: u.position,
        branch_id: currentBranches[0]?.id ?? null,
        branch_name: formattedBranchLabel,
        current_branches: currentBranches,
        has_rate: hasEmployeeOrBranchHourly,
        current_rate: currentRate,
        active_branch_overrides: userBranchOverrides,
        upcoming_rate: upcomingRate,
        history_count: userRates.length,
      };
    });

    if (query.missing_rate_only) {
      employees = employees.filter((e) => !e.has_rate);
    }

    const missingRateCount = employees.filter((e) => !e.has_rate).length;

    return {
      as_of: asOf,
      employees,
      missing_rate_count: missingRateCount,
    };
  }

  async createEmployeeRate(
    actor: PayrollActor,
    input: CreateEmployeeRateInput,
    req?: Request
  ): Promise<EmployeeRateCard> {
    // Idempotency check
    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT per.*, u.name AS created_by_name
       FROM payroll_employee_rates per
       LEFT JOIN users u ON u.id = per.created_by
       WHERE per.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existing.length > 0) {
      return this.formatEmployeeRateRow(existing[0]);
    }

    const user = await prisma.user.findUnique({
      where: { id: input.user_id },
      select: { id: true, name: true },
    });
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'Employee not found', 404);
    }

    const newId = crypto.randomUUID();
    const overtimeType = input.overtime_type ?? null;
    const overtimeRatePence =
      overtimeType === 'fixed' ? input.overtime_rate_pence ?? null : null;
    const overtimeMultiplier =
      overtimeType === 'multiplier' ? input.overtime_multiplier ?? null : null;

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_employee_rates (
        id, user_id, hourly_rate_pence, overtime_type, overtime_rate_pence, overtime_multiplier,
        effective_from, effective_from_time, effective_to, reason, created_by, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId,
      input.user_id,
      input.hourly_rate_pence,
      overtimeType,
      overtimeRatePence,
      overtimeMultiplier,
      input.effective_from,
      input.effective_from_time ?? null,
      input.effective_to ?? null,
      input.reason,
      actor.id,
      input.request_id
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_EMPLOYEE_RATE_CREATED',
      entity: 'payroll_employee_rates',
      entityId: newId,
      details: {
        target_user_id: input.user_id,
        target_user_name: user.name,
        hourly_rate_pence: input.hourly_rate_pence,
        overtime_type: overtimeType,
        overtime_rate_pence: overtimeRatePence,
        overtime_multiplier: overtimeMultiplier,
        effective_from: input.effective_from,
        effective_to: input.effective_to ?? null,
        reason: input.reason,
        request_id: input.request_id,
      },
      req,
    });

    const createdRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT per.*, u.name AS created_by_name
       FROM payroll_employee_rates per
       LEFT JOIN users u ON u.id = per.created_by
       WHERE per.id = ?
       LIMIT 1`,
      newId
    );
    emitPayrollEvent({
      type: 'rate_updated',
      user_id: input.user_id,
      work_date: input.effective_from,
    });
    await this.refreshOpenDailyPayAfterRateChange(input.effective_from, input.user_id);
    return this.formatEmployeeRateRow(createdRows[0]);
  }

  async getEmployeeRateHistory(
    userId: string,
    asOfInput?: string
  ): Promise<EmployeeRateHistoryResponse> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        branch_id: true,
        branch: { select: { name: true } },
      },
    });
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'Employee not found', 404);
    }

    const settings = await this.getSettings();
    const asOf = asOfInput || getTodayInTimeZone(settings.timezone);

    const empRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT per.*, u.name AS created_by_name
       FROM payroll_employee_rates per
       LEFT JOIN users u ON u.id = per.created_by
       WHERE per.user_id = ?
       ORDER BY per.effective_from DESC, per.created_at DESC`,
      userId
    );

    const branchRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pbr.*, b.name AS branch_name, c.name AS branch_client_name, u.name AS created_by_name, tu.name AS user_name
       FROM payroll_branch_rates pbr
       LEFT JOIN branches b ON b.id = pbr.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users u ON u.id = pbr.created_by
       LEFT JOIN users tu ON tu.id = pbr.user_id
       WHERE pbr.user_id = ?
       ORDER BY pbr.effective_from DESC, pbr.created_at DESC`,
      userId
    );

    const employeeRates = annotateRateHistory(
      empRows.map((r) => this.formatEmployeeRateRow(r)),
      asOf
    );
    const branchOverrides = annotateRateHistory(
      branchRows.map((r) => this.formatBranchRateRow(r)),
      asOf
    );

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        branch_id: user.branch_id,
        branch_name: user.branch?.name ?? null,
      },
      as_of: asOf,
      current_rate: employeeRates.find((r) => r.status === 'active') || null,
      employee_rates: employeeRates,
      branch_overrides: branchOverrides,
    };
  }

  async listBranchRates(query: ListBranchRatesQuery): Promise<{
    as_of: string;
    branch_rates: BranchRateOverride[];
  }> {
    const settings = await this.getSettings();
    const asOf = query.as_of || getTodayInTimeZone(settings.timezone);

    const conditions: string[] = [];
    const params: any[] = [];

    if (query.branch_id) {
      conditions.push('pbr.branch_id = ?');
      params.push(query.branch_id);
    }
    if (query.user_id) {
      conditions.push('pbr.user_id = ?');
      params.push(query.user_id);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pbr.*, b.name AS branch_name, c.name AS branch_client_name, tu.name AS user_name, cu.name AS created_by_name
       FROM payroll_branch_rates pbr
       LEFT JOIN branches b ON b.id = pbr.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users tu ON tu.id = pbr.user_id
       LEFT JOIN users cu ON cu.id = pbr.created_by
       ${whereSql}
       ORDER BY pbr.effective_from DESC, pbr.created_at DESC`,
      ...params
    );

    // Group by (branch_id, user_id) for accurate status annotation
    const grouped = new Map<string, BranchRateOverride[]>();
    for (const r of rows) {
      const formatted = this.formatBranchRateRow(r);
      const key = `${formatted.branch_id}::${formatted.user_id || '*'}`;
      const list = grouped.get(key) || [];
      list.push(formatted);
      grouped.set(key, list);
    }

    const annotated: BranchRateOverride[] = [];
    for (const list of grouped.values()) {
      annotated.push(...annotateRateHistory(list, asOf));
    }

    annotated.sort((a, b) => {
      if (a.effective_from !== b.effective_from) {
        return b.effective_from.localeCompare(a.effective_from);
      }
      return b.created_at.localeCompare(a.created_at);
    });

    return {
      as_of: asOf,
      branch_rates: annotated,
    };
  }

  async createBranchRate(
    actor: PayrollActor,
    input: CreateBranchRateInput,
    req?: Request
  ): Promise<BranchRateOverride> {
    // Idempotency check
    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT pbr.*, b.name AS branch_name, c.name AS branch_client_name, tu.name AS user_name, cu.name AS created_by_name
       FROM payroll_branch_rates pbr
       LEFT JOIN branches b ON b.id = pbr.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users tu ON tu.id = pbr.user_id
       LEFT JOIN users cu ON cu.id = pbr.created_by
       WHERE pbr.request_id = ?
       LIMIT 1`,
      input.request_id
    );
    if (existing.length > 0) {
      return this.formatBranchRateRow(existing[0]);
    }

    const branch = await prisma.branch.findUnique({
      where: { id: input.branch_id },
      select: { id: true, name: true },
    });
    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', 'Branch not found', 404);
    }

    if (input.user_id) {
      const user = await prisma.user.findUnique({
        where: { id: input.user_id },
        select: { id: true, name: true },
      });
      if (!user) {
        throw new AppError('USER_NOT_FOUND', 'Employee not found', 404);
      }
    }

    const newId = crypto.randomUUID();
    const overtimeType = input.overtime_type ?? null;
    const overtimeRatePence =
      overtimeType === 'fixed' ? input.overtime_rate_pence ?? null : null;
    const overtimeMultiplier =
      overtimeType === 'multiplier' ? input.overtime_multiplier ?? null : null;

    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_branch_rates (
        id, branch_id, user_id, hourly_rate_pence, overtime_type, overtime_rate_pence, overtime_multiplier,
        effective_from, effective_from_time, effective_to, reason, created_by, request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId,
      input.branch_id,
      input.user_id ?? null,
      input.hourly_rate_pence ?? null,
      overtimeType,
      overtimeRatePence,
      overtimeMultiplier,
      input.effective_from,
      input.effective_from_time ?? null,
      input.effective_to ?? null,
      input.reason,
      actor.id,
      input.request_id
    );

    await recordAuditLog({
      userId: actor.id,
      action: 'PAYROLL_BRANCH_RATE_CREATED',
      entity: 'payroll_branch_rates',
      entityId: newId,
      details: {
        branch_id: input.branch_id,
        branch_name: branch.name,
        target_user_id: input.user_id ?? null,
        hourly_rate_pence: input.hourly_rate_pence ?? null,
        overtime_type: overtimeType,
        overtime_rate_pence: overtimeRatePence,
        overtime_multiplier: overtimeMultiplier,
        effective_from: input.effective_from,
        effective_to: input.effective_to ?? null,
        reason: input.reason,
        request_id: input.request_id,
      },
      req,
    });

    const createdRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT pbr.*, b.name AS branch_name, c.name AS branch_client_name, tu.name AS user_name, cu.name AS created_by_name
       FROM payroll_branch_rates pbr
       LEFT JOIN branches b ON b.id = pbr.branch_id
       LEFT JOIN clients c ON c.id = b.client_id
       LEFT JOIN users tu ON tu.id = pbr.user_id
       LEFT JOIN users cu ON cu.id = pbr.created_by
       WHERE pbr.id = ?
       LIMIT 1`,
      newId
    );
    emitPayrollEvent({
      type: 'rate_updated',
      user_id: input.user_id ?? null,
      branch_id: input.branch_id,
      work_date: input.effective_from,
    });
    await this.refreshOpenDailyPayAfterRateChange(input.effective_from, input.user_id ?? undefined);
    return this.formatBranchRateRow(createdRows[0]);
  }

  /**
   * Regenerates any provisional/pending daily pay records in non-locked/non-approved periods
   * on or after `effectiveFrom` so rate card changes are immediately reflected in daily amounts.
   */
  private async refreshOpenDailyPayAfterRateChange(
    effectiveFrom: string,
    userId?: string
  ): Promise<void> {
    try {
      const settings = await this.getSettings();
      const today = getTodayInTimeZone(settings.timezone);
      if (effectiveFrom > today) return;

      const sql = userId
        ? `SELECT DISTINCT pdp.work_date, pdp.user_id
           FROM payroll_daily_pay pdp
           JOIN payroll_periods pp ON pp.id = pdp.period_id
           WHERE pdp.user_id = ?
             AND pdp.work_date >= ?
             AND pdp.work_date <= ?
             AND pp.status NOT IN ('APPROVED', 'LOCKED')
           ORDER BY pdp.work_date ASC`
        : `SELECT DISTINCT pdp.work_date, pdp.user_id
           FROM payroll_daily_pay pdp
           JOIN payroll_periods pp ON pp.id = pdp.period_id
           WHERE pdp.work_date >= ?
             AND pdp.work_date <= ?
             AND pp.status NOT IN ('APPROVED', 'LOCKED')
           ORDER BY pdp.work_date ASC`;

      const affected: any[] = userId
        ? await prisma.$queryRawUnsafe(sql, userId, effectiveFrom, today)
        : await prisma.$queryRawUnsafe(sql, effectiveFrom, today);

      if (!Array.isArray(affected) || affected.length === 0) return;

      // Lazy require avoids circular dependency with payroll.phase-c.service.ts
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { payrollPhaseCService } = require('./payroll.phase-c.service') as {
        payrollPhaseCService: {
          generateDailyPayForDate: (args: {
            date: string;
            userId?: string;
            generatedBy: string;
            generatedByName: string;
            requestId?: string | null;
          }) => Promise<unknown>;
        };
      };

      const seen = new Set<string>();
      for (const row of affected) {
        const wd = String(row.work_date || '').slice(0, 10);
        const uid = String(row.user_id || '');
        if (!wd || !uid) continue;
        const key = `${uid}::${wd}`;
        if (seen.has(key)) continue;
        seen.add(key);
        await payrollPhaseCService.generateDailyPayForDate({
          date: wd,
          userId: uid,
          generatedBy: 'rate_change',
          generatedByName: 'Rate Card Update',
          requestId: null,
        });
      }
    } catch {
      // Never fail rate card creation if daily pay refresh encounters a locked period or mocked DB
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // SECTION 5 RATE RESOLUTION HELPER (used by later calculation engine)
  // ──────────────────────────────────────────────────────────────────────────

  async resolveRatesForDate(
    userId: string,
    branchId: string | null,
    workDate: string,
    asOfLocalTime?: string | null
  ): Promise<ResolvedRatesForDate> {
    const settings = await this.getSettings();

    const empRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_employee_rates
       WHERE user_id = ?
         AND effective_from <= ?
         AND (effective_to IS NULL OR effective_to >= ?)
       ORDER BY effective_from DESC, COALESCE(effective_from_time, '00:00') DESC, created_at DESC`,
      userId,
      workDate,
      workDate
    );
    const empFormatted = empRows
      .map((r) => this.formatEmployeeRateRow(r))
      .filter(
        (r) =>
          !(
            r.effective_from === workDate &&
            r.effective_from_time &&
            asOfLocalTime &&
            r.effective_from_time > asOfLocalTime
          )
      );
    const empRate = empFormatted.length > 0 ? empFormatted[0] : null;

    let empBranchRates: BranchRateOverride[] = [];
    let branchDefaultRates: BranchRateOverride[] = [];

    if (branchId) {
      const empBranchRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM payroll_branch_rates
         WHERE branch_id = ?
           AND user_id = ?
           AND effective_from <= ?
           AND (effective_to IS NULL OR effective_to >= ?)
         ORDER BY effective_from DESC, COALESCE(effective_from_time, '00:00') DESC, created_at DESC`,
        branchId,
        userId,
        workDate,
        workDate
      );
      empBranchRates = empBranchRows
        .map((r) => this.formatBranchRateRow(r))
        .filter(
          (r) =>
            !(
              r.effective_from === workDate &&
              r.effective_from_time &&
              asOfLocalTime &&
              r.effective_from_time > asOfLocalTime
            )
        );

      const branchDefRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM payroll_branch_rates
         WHERE branch_id = ?
           AND user_id IS NULL
           AND effective_from <= ?
           AND (effective_to IS NULL OR effective_to >= ?)
         ORDER BY effective_from DESC, COALESCE(effective_from_time, '00:00') DESC, created_at DESC`,
        branchId,
        workDate,
        workDate
      );
      branchDefaultRates = branchDefRows
        .map((r) => this.formatBranchRateRow(r))
        .filter(
          (r) =>
            !(
              r.effective_from === workDate &&
              r.effective_from_time &&
              asOfLocalTime &&
              r.effective_from_time > asOfLocalTime
            )
        );
    }

    // 1. Hourly rate: employee + branch override valid on that date, else employee's rate valid on that date
    const empBranchHourly = empBranchRates.find((r) => r.hourly_rate_pence !== null);
    let hourlyRatePence: number | null = null;
    let hourlySource: ResolvedRatesForDate['hourly_rate_source'] = 'none';

    if (empBranchHourly && empBranchHourly.hourly_rate_pence !== null) {
      hourlyRatePence = empBranchHourly.hourly_rate_pence;
      hourlySource = 'employee_branch_override';
    } else if (empRate) {
      hourlyRatePence = empRate.hourly_rate_pence;
      hourlySource = 'employee_rate';
    }

    // 2. Overtime rate: employee+branch override, else employee override, else branch override, else global default
    const empBranchOt = empBranchRates.find((r) => r.overtime_type !== null);
    const branchDefOt = branchDefaultRates.find((r) => r.overtime_type !== null);

    let otType: RateType | null = null;
    let otFixedPence: number | null = null;
    let otMultiplier: number | null = null;
    let otSource: ResolvedRatesForDate['overtime_source'] = 'none';

    if (empBranchOt && empBranchOt.overtime_type) {
      otType = empBranchOt.overtime_type;
      otFixedPence = empBranchOt.overtime_rate_pence;
      otMultiplier = empBranchOt.overtime_multiplier;
      otSource = 'employee_branch_override';
    } else if (empRate && empRate.overtime_type) {
      otType = empRate.overtime_type;
      otFixedPence = empRate.overtime_rate_pence;
      otMultiplier = empRate.overtime_multiplier;
      otSource = 'employee_override';
    } else if (branchDefOt && branchDefOt.overtime_type) {
      otType = branchDefOt.overtime_type;
      otFixedPence = branchDefOt.overtime_rate_pence;
      otMultiplier = branchDefOt.overtime_multiplier;
      otSource = 'branch_override';
    } else {
      otType = settings.default_overtime.type;
      otFixedPence = settings.default_overtime.rate_pence;
      otMultiplier = settings.default_overtime.multiplier;
      otSource = 'global_default';
    }

    let resolvedOvertimePence: number | null = null;
    if (otType === 'fixed' && otFixedPence !== null) {
      resolvedOvertimePence = otFixedPence;
    } else if (otType === 'multiplier' && otMultiplier !== null && hourlyRatePence !== null) {
      resolvedOvertimePence = computeMultiplierRatePence(hourlyRatePence, otMultiplier);
    }

    return {
      work_date: workDate,
      user_id: userId,
      branch_id: branchId,
      hourly_rate_pence: hourlyRatePence,
      hourly_rate_source: hourlySource,
      overtime_rate_pence: resolvedOvertimePence,
      overtime_type: otType,
      overtime_multiplier: otMultiplier,
      overtime_source: otSource,
      missing_rate: hourlyRatePence === null,
    };
  }
}

export const payrollService = new PayrollService();
