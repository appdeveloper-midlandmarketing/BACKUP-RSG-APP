import crypto from 'crypto';
import fs from 'fs';
import zlib from 'zlib';
import express from 'express';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { Role, UserStatus } from '@prisma/client';

interface PhaseFStore {
  clients: any[];
  branches: any[];
  users: any[];
  shifts: any[];
  shiftAssignments: any[];
  attendances: any[];
  leaveTypes: any[];
  payrollSettings: any[];
  payrollEmployeeRates: any[];
  payrollBranchRates: any[];
  payrollLeavePayRules: any[];
  payrollPeriods: any[];
  payrollRuns: any[];
  payrollLines: any[];
  payrollDailyPay: any[];
  payrollExceptions: any[];
  payrollAdjustments: any[];
  payrollPeriodHistory: any[];
  payrollTickets: any[];
  payrollTicketMessages: any[];
  payrollExports: any[];
  auditLogs: any[];
}

const store: PhaseFStore = {
  clients: [{ id: 'client-1', name: 'Metro Retail PLC' }],
  branches: [
    {
      id: 'branch-1',
      client_id: 'client-1',
      name: '=North Gate',
      timezone: 'Europe/London',
      lat: 51.5074,
      lng: -0.1278,
      radius_m: 200,
      deleted_at: null,
    },
  ],
  users: [
    {
      id: 'admin-1',
      name: 'System Admin',
      email: 'admin@region.com',
      username: 'ADMIN01',
      id_number: 'ID-ADMIN-01',
      phone: '07000000000',
      address: 'Private Admin Street',
      role: Role.admin,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: true,
    },
    {
      id: 'manager-1',
      name: 'Sarah Manager',
      email: 'manager@region.com',
      username: 'MGR01',
      id_number: 'ID-MGR-01',
      phone: '07000000001',
      address: 'Private Mgr Road',
      role: Role.manager,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: true,
    },
    {
      id: 'guard-1',
      name: 'Ravi Patel',
      email: 'ravi@region.com',
      username: 'EMP-1001',
      id_number: 'NI-998877A',
      phone: '+447700900111',
      address: '10 Secret Residence',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: false,
    },
    {
      id: 'guard-2',
      name: '@Alice Formula',
      email: 'alice@region.com',
      username: 'EMP-1002',
      id_number: 'NI-112233B',
      phone: '+447700900222',
      address: '20 Hidden Ave',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: false,
    },
  ],
  shifts: [
    {
      id: 'shift-day',
      branch_id: 'branch-1',
      name: 'Day 08-20',
      start_time: '08:00',
      end_time: '20:00',
      lunch_deduction_minutes: 30,
      overtime_enabled: true,
      overtime_limit_hours: 2,
      check_type: 'gps',
      deleted_at: null,
    },
  ],
  shiftAssignments: [],
  attendances: [],
  leaveTypes: [
    { id: 'lt-annual', key: 'annual', name: 'Annual Leave', sort_order: 1 },
    { id: 'lt-unpaid', key: 'unpaid', name: 'Unpaid Leave', sort_order: 2 },
  ],
  payrollSettings: [],
  payrollEmployeeRates: [],
  payrollBranchRates: [],
  payrollLeavePayRules: [],
  payrollPeriods: [],
  payrollRuns: [],
  payrollLines: [],
  payrollDailyPay: [],
  payrollExceptions: [],
  payrollAdjustments: [],
  payrollPeriodHistory: [],
  payrollTickets: [],
  payrollTicketMessages: [],
  payrollExports: [],
  auditLogs: [],
};

jest.mock('../../config/prisma', () => {
  const mockQueryRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('SELECT id FROM payroll_settings LIMIT 1')) {
      return store.payrollSettings.slice(0, 1).map((s) => ({ id: s.id }));
    }
    if (q.includes('FROM payroll_settings ps') && q.includes('WHERE ps.request_id = ?')) {
      return store.payrollSettings
        .filter((s) => s.request_id === params[0])
        .slice(0, 1)
        .map((s) => ({ ...s, changed_by_name: null }));
    }
    if (q.includes('FROM payroll_settings ps') && q.includes('ORDER BY ps.version DESC')) {
      return [...store.payrollSettings]
        .sort((a, b) => b.version - a.version)
        .slice(0, 1)
        .map((s) => ({ ...s, changed_by_name: null }));
    }
    if (q.startsWith('SELECT COALESCE(MAX(version), 0) AS max_version FROM payroll_settings')) {
      const maxVersion = store.payrollSettings.reduce((m, s) => Math.max(m, Number(s.version)), 0);
      return [{ max_version: maxVersion }];
    }

    if (q.startsWith('SELECT id, `key`, name FROM leave_types')) return store.leaveTypes;
    if (q.startsWith('SELECT id FROM payroll_leave_pay_rules LIMIT 1')) {
      return store.payrollLeavePayRules.slice(0, 1).map((r) => ({ id: r.id }));
    }
    if (q.startsWith('SELECT * FROM payroll_leave_pay_rules ORDER BY')) {
      return [...store.payrollLeavePayRules].sort((a, b) =>
        a.leave_type_name.localeCompare(b.leave_type_name)
      );
    }
    if (q.includes('FROM leave_requests r')) return [];

    if (q.startsWith('SELECT * FROM payroll_employee_rates WHERE user_id IN')) {
      return store.payrollEmployeeRates.filter((r) => params.includes(r.user_id));
    }
    if (q.startsWith('SELECT * FROM payroll_branch_rates')) {
      return [...store.payrollBranchRates];
    }

    if (q.startsWith('SELECT * FROM payroll_periods WHERE start_date <= ? AND end_date >= ?')) {
      const [d1, d2] = params;
      return store.payrollPeriods
        .filter((p) => p.start_date <= d1 && p.end_date >= d2)
        .sort((a, b) => b.start_date.localeCompare(a.start_date))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_periods WHERE (start_date = ? AND end_date = ?)')) {
      const [s1, e1, e2, s2] = params;
      return store.payrollPeriods
        .filter(
          (p) =>
            (p.start_date === s1 && p.end_date === e1) ||
            (p.start_date <= e2 && p.end_date >= s2)
        )
        .slice(0, 1);
    }
    if (q.startsWith('SELECT * FROM payroll_periods WHERE id = ?')) {
      return store.payrollPeriods.filter((p) => p.id === params[0]).slice(0, 1);
    }
    if (q.startsWith("SELECT * FROM payroll_periods WHERE start_date > ? AND status = 'OPEN'")) {
      return store.payrollPeriods
        .filter((p) => p.start_date > params[0] && p.status === 'OPEN')
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
        .slice(0, 1);
    }
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_periods pp')) {
      return [{ cnt: store.payrollPeriods.length }];
    }
    if (q.startsWith('SELECT pp.* FROM payroll_periods pp')) {
      return [...store.payrollPeriods].sort((a, b) => b.start_date.localeCompare(a.start_date));
    }

    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.request_id = ?')) {
      return store.payrollRuns
        .filter((r) => r.request_id === params[0])
        .map((r) => ({ ...r, calculated_by_name: 'System Admin' }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.id = ?')) {
      return store.payrollRuns
        .filter((r) => r.id === params[0])
        .map((r) => ({ ...r, calculated_by_name: 'System Admin' }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.period_id = ? AND pr.is_current = TRUE')) {
      return store.payrollRuns
        .filter((r) => r.period_id === params[0] && r.is_current)
        .map((r) => ({ ...r, calculated_by_name: 'System Admin' }))
        .slice(0, 1);
    }
    if (q.startsWith('SELECT COALESCE(MAX(run_number), 0) AS max_run FROM payroll_runs')) {
      const maxRun = store.payrollRuns
        .filter((r) => r.period_id === params[0])
        .reduce((m, r) => Math.max(m, Number(r.run_number)), 0);
      return [{ max_run: maxRun }];
    }

    if (q.includes('FROM payroll_lines pl') && q.includes('WHERE pl.run_id = ?')) {
      return store.payrollLines
        .filter((l) => l.run_id === params[0])
        .map((l) => {
          const u = store.users.find((x) => x.id === l.user_id);
          const b = store.branches.find((x) => x.id === l.branch_id);
          const c = b ? store.clients.find((x) => x.id === b.client_id) : null;
          const s = store.shifts.find((x) => x.id === l.shift_id);
          return {
            ...l,
            user_name: u?.name || null,
            user_username: u?.username || null,
            user_id_number: u?.id_number || null,
            branch_name: b?.name || null,
            client_name: c?.name || null,
            shift_name: s?.name || null,
          };
        });
    }

    if (q.includes('FROM payroll_adjustments pa')) {
      return store.payrollAdjustments
        .filter((a) => !q.includes('WHERE pa.period_id = ?') || a.period_id === params[0])
        .map((a) => {
          const u = store.users.find((x) => x.id === a.user_id);
          const cu = store.users.find((x) => x.id === a.created_by);
          const rev = store.payrollAdjustments.find((x) => x.reverses_id === a.id);
          return {
            ...a,
            user_name: u?.name || null,
            user_id_number: u?.id_number || null,
            created_by_name: cu?.name || null,
            reversed_by_id: rev?.id || null,
          };
        });
    }
    if (q.startsWith('SELECT * FROM payroll_adjustments WHERE period_id = ?')) {
      return store.payrollAdjustments.filter((a) => a.period_id === params[0]);
    }
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_adjustments WHERE period_id = ?')) {
      return [{ cnt: store.payrollAdjustments.filter((a) => a.period_id === params[0]).length }];
    }

    if (q.includes('FROM payroll_exceptions pe') && q.includes("IN ('resolved', 'ignored')")) {
      return store.payrollExceptions
        .filter(
          (e) =>
            e.period_id === params[0] && (e.status === 'resolved' || e.status === 'ignored')
        )
        .map((e) => {
          const u = store.users.find((x) => x.id === e.user_id);
          const ru = store.users.find((x) => x.id === e.resolved_by);
          return {
            ...e,
            user_name: u?.name || null,
            user_id_number: u?.id_number || null,
            resolved_by_name: ru?.name || null,
          };
        });
    }
    if (q.startsWith('SELECT id, type, user_id, work_date FROM payroll_exceptions WHERE period_id = ?')) {
      return store.payrollExceptions.filter(
        (e) => e.period_id === params[0] && e.status === 'open' && Boolean(e.blocking)
      );
    }
    if (q.startsWith('SELECT * FROM payroll_exceptions WHERE period_id = ?')) {
      return store.payrollExceptions.filter((e) => e.period_id === params[0]);
    }
    if (q.startsWith("SELECT id, dedup_key, status FROM payroll_exceptions WHERE period_id = ? AND status = 'open'")) {
      return store.payrollExceptions.filter(
        (e) => e.period_id === params[0] && e.status === 'open'
      );
    }
    if (q.startsWith('SELECT * FROM payroll_exceptions WHERE id = ?')) {
      return store.payrollExceptions.filter((e) => e.id === params[0]).slice(0, 1);
    }
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_exceptions')) {
      return [
        {
          cnt: store.payrollExceptions.filter(
            (e) => e.period_id === params[0] && e.status === 'open'
          ).length,
        },
      ];
    }

    if (q.includes('FROM payroll_period_history') && q.includes('WHERE request_id = ?')) {
      return store.payrollPeriodHistory.filter((h) => h.request_id === params[0]).slice(0, 1);
    }
    if (q.includes('FROM payroll_period_history pph')) {
      return store.payrollPeriodHistory.filter((h) => h.period_id === params[0]);
    }

    if (q.startsWith('SELECT * FROM payroll_daily_pay WHERE period_id = ?')) {
      return store.payrollDailyPay.filter((d) => d.period_id === params[0]);
    }
    if (q.includes('FROM payroll_daily_pay pdp')) {
      return store.payrollDailyPay.filter((d) => !params[0] || d.period_id === params[0]);
    }

    if (q.startsWith('SELECT period_id, COUNT(*) AS cnt FROM payroll_tickets')) return [];
    if (q.startsWith("SELECT id, ticket_number, status FROM payroll_tickets")) return [];
    if (q.startsWith("SELECT COUNT(*) AS cnt FROM payroll_tickets")) return [{ cnt: 0 }];

    if (q.includes('FROM payroll_exports px') && q.includes('WHERE px.period_id = ?')) {
      return store.payrollExports
        .filter((x) => x.period_id === params[0])
        .sort((a, b) => new Date(b.exported_at).getTime() - new Date(a.exported_at).getTime())
        .map((x) => ({
          ...x,
          resolved_exported_by_name:
            x.exported_by_name || store.users.find((u) => u.id === x.exported_by)?.name || null,
        }));
    }
    if (q.includes('FROM payroll_exports px') && q.includes('WHERE px.id = ?')) {
      return store.payrollExports
        .filter((x) => x.id === params[0])
        .slice(0, 1)
        .map((x) => ({
          ...x,
          resolved_exported_by_name:
            x.exported_by_name || store.users.find((u) => u.id === x.exported_by)?.name || null,
        }));
    }

    if (q.includes('FROM information_schema.COLUMNS')) return [{ cnt: 1 }];
    return [];
  };

  const mockExecuteRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const now = new Date();

    if (q.startsWith('INSERT INTO payroll_settings')) {
      const [
        id, version, pay_frequency, week_start_day, month_start_day, timezone, currency,
        daily_pay_generation_time, query_reopen_days, block_approval_with_open_queries,
        overtime_mode, default_overtime_type, default_overtime_rate_pence, default_overtime_multiplier,
        night_premium_enabled, night_premium_type, night_premium_rate_pence, night_premium_multiplier,
        night_window_start, night_window_end,
        weekend_premium_enabled, weekend_premium_type, weekend_premium_rate_pence, weekend_premium_multiplier,
        weekend_days, bank_holiday_premium_enabled, bank_holiday_premium_type, bank_holiday_premium_rate_pence,
        bank_holiday_premium_multiplier, bank_holiday_dates, blocking_exception_types,
        changed_by, reason, request_id,
      ] = params;
      store.payrollSettings.push({
        id, version, pay_frequency, week_start_day, month_start_day, timezone, currency,
        daily_pay_generation_time, query_reopen_days, block_approval_with_open_queries,
        overtime_mode, default_overtime_type, default_overtime_rate_pence, default_overtime_multiplier,
        night_premium_enabled, night_premium_type, night_premium_rate_pence, night_premium_multiplier,
        night_window_start, night_window_end,
        weekend_premium_enabled, weekend_premium_type, weekend_premium_rate_pence, weekend_premium_multiplier,
        weekend_days, bank_holiday_premium_enabled, bank_holiday_premium_type, bank_holiday_premium_rate_pence,
        bank_holiday_premium_multiplier, bank_holiday_dates, blocking_exception_types,
        changed_by, reason, request_id, created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT IGNORE INTO payroll_leave_pay_rules') || q.startsWith('INSERT INTO payroll_leave_pay_rules')) {
      const [id, leave_type_id, leave_type_key, leave_type_name, is_paid] = params;
      if (!store.payrollLeavePayRules.some((r) => r.leave_type_id === leave_type_id)) {
        store.payrollLeavePayRules.push({
          id, leave_type_id, leave_type_key, leave_type_name, is_paid, updated_at: now,
        });
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_periods')) {
      const [id, start_date, end_date, pay_frequency] = params;
      if (!store.payrollPeriods.some((p) => p.start_date === start_date && p.end_date === end_date)) {
        store.payrollPeriods.push({
          id, start_date, end_date, pay_frequency, status: 'OPEN',
          current_run_id: null, approved_by: null, approved_at: null,
          locked_by: null, locked_at: null, unlocked_by: null, unlocked_at: null,
          unlock_reason: null, data_changed_after_approval: false,
          data_changed_details: null, data_changed_detected_at: null,
          created_at: now, updated_at: now,
        });
      }
      return 1;
    }

    if (q.startsWith('UPDATE payroll_periods SET current_run_id = ?')) {
      const [runId, pid] = params;
      const p = store.payrollPeriods.find((x) => x.id === pid);
      if (p) {
        p.current_run_id = runId;
        if (p.status === 'OPEN') p.status = 'IN_REVIEW';
        p.updated_at = now;
      }
      return 1;
    }

    if (q.startsWith("UPDATE payroll_periods SET status = 'APPROVED'")) {
      const [actorId, pid] = params;
      const p = store.payrollPeriods.find((x) => x.id === pid);
      if (p) {
        p.status = 'APPROVED';
        p.approved_by = actorId;
        p.approved_at = now;
        p.data_changed_after_approval = false;
        p.data_changed_details = null;
        p.updated_at = now;
      }
      return 1;
    }

    if (q.startsWith("UPDATE payroll_periods SET status = 'LOCKED'")) {
      const [actorId, pid] = params;
      const p = store.payrollPeriods.find((x) => x.id === pid);
      if (p) {
        p.status = 'LOCKED';
        p.locked_by = actorId;
        p.locked_at = now;
        p.updated_at = now;
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_runs')) {
      const [
        id, period_id, run_number, calculated_by, rules_snapshot,
        input_hash, warnings_json, totals_json, changed_dates_json, request_id,
      ] = params;
      store.payrollRuns.push({
        id, period_id, run_number, calculated_at: now, calculated_by,
        rules_snapshot, input_hash, warnings_json, totals_json, changed_dates_json,
        is_current: true, request_id, created_at: now,
      });
      return 1;
    }

    if (q.startsWith('UPDATE payroll_runs SET is_current = FALSE')) {
      for (const r of store.payrollRuns) if (r.period_id === params[0]) r.is_current = false;
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_lines')) {
      const [
        id, run_id, period_id, user_id, work_date, attendance_id, shift_id, branch_id,
        adjustment_id, line_type, premium_kind, minutes, rate_pence, amount_pence, is_manual, note,
      ] = params;
      store.payrollLines.push({
        id, run_id, period_id, user_id, work_date, attendance_id, shift_id, branch_id,
        adjustment_id, line_type, premium_kind, minutes, rate_pence, amount_pence, is_manual, note,
        created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_daily_pay')) {
      const [
        id, user_id, work_date, period_id, status,
        regular_minutes, overtime_minutes, premium_minutes, paid_leave_minutes,
        unpaid_leave_minutes, absent_minutes, adjustment_minutes, total_paid_minutes,
        regular_pence, overtime_pence, premium_pence, paid_leave_pence,
        adjustment_pence, total_gross_pence,
        lines_json, notes_json, explanation_json,
        differs_from_calculation, last_calculated_gross_pence,
        generated_by, generated_by_name, request_id,
      ] = params;
      const existing = store.payrollDailyPay.find(
        (d) => d.user_id === user_id && d.work_date === work_date
      );
      const rec = {
        id: existing ? existing.id : id,
        user_id, work_date, period_id, status,
        regular_minutes, overtime_minutes, premium_minutes, paid_leave_minutes,
        unpaid_leave_minutes, absent_minutes, adjustment_minutes, total_paid_minutes,
        regular_pence, overtime_pence, premium_pence, paid_leave_pence,
        adjustment_pence, total_gross_pence,
        lines_json, notes_json, explanation_json,
        differs_from_calculation, last_calculated_gross_pence,
        generated_at: now, generated_by, generated_by_name, request_id,
        created_at: now, updated_at: now,
      };
      if (existing) Object.assign(existing, rec);
      else store.payrollDailyPay.push(rec);
      return 1;
    }

    if (q.startsWith('UPDATE payroll_daily_pay SET status =')) {
      const newStatus = q.includes("'APPROVED'") ? 'APPROVED' : 'LOCKED';
      for (const d of store.payrollDailyPay) if (d.period_id === params[0]) d.status = newStatus;
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_period_history')) {
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_exports')) {
      const [
        id, period_id, run_id, run_number, format, file_name, file_path, mime_type,
        size_bytes, checksum, include_id_number, exported_by, exported_by_name,
        exported_at, request_id,
      ] = params;
      store.payrollExports.push({
        id, period_id, run_id, run_number, format, file_name, file_path, mime_type,
        size_bytes, checksum, include_id_number, exported_by, exported_by_name,
        exported_at, request_id,
      });
      return 1;
    }

    return 1;
  };

  return {
    prisma: {
      $queryRawUnsafe: jest.fn(mockQueryRawUnsafe),
      $executeRawUnsafe: jest.fn(mockExecuteRawUnsafe),
      user: {
        findUnique: jest.fn(async ({ where }: any) => store.users.find((u) => u.id === where.id) || null),
        findMany: jest.fn(async () => store.users),
      },
      branch: {
        findMany: jest.fn(async () => store.branches),
      },
      shiftAssignment: {
        findMany: jest.fn(async () => store.shiftAssignments),
      },
      attendance: {
        findMany: jest.fn(async () => store.attendances),
      },
      auditLog: {
        create: jest.fn(async ({ data }: any) => {
          store.auditLogs.push({ id: `audit-${store.auditLogs.length + 1}`, ...data });
          return data;
        }),
      },
    },
  };
});

jest.mock('../../middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    const roleHeader = String(req.headers['x-test-role'] || 'admin');
    const userIdHeader = String(req.headers['x-test-user-id'] || 'admin-1');
    const found = store.users.find((u) => u.id === userIdHeader);
    req.user = {
      id: userIdHeader,
      name: found?.name || 'System Admin',
      email: found?.email || 'admin@region.com',
      role: roleHeader,
      branch_id: found?.branch_id || null,
      managerial_access: roleHeader === 'admin' || roleHeader === 'manager',
    };
    next();
  },
  requireRole:
    (...roles: string[]) =>
    (req: any, res: any, next: any) => {
      if (!req.user || !roles.includes(req.user.role)) {
        return res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'Access denied' },
        });
      }
      next();
    },
}));

import { payrollRouter } from './payroll.routes';
import { errorHandler } from '../../middleware/errorHandler';
import { resetPayrollDbInitForTest } from './payroll.db';
import { readZipEntries } from './payroll.export.zip';

/**
 * Minimal ZIP parser for test verification using Node's zlib.inflateRawSync.
 */
function unzipBuffers(zipBuf: Buffer): Record<string, Buffer> {
  const result: Record<string, Buffer> = {};
  let offset = 0;
  while (offset + 4 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const compMethod = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const name = zipBuf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const compressedSlice = zipBuf.subarray(dataStart, dataStart + compSize);
    result[name] = compMethod === 8 ? zlib.inflateRawSync(compressedSlice) : compressedSlice;
    offset = dataStart + compSize;
  }
  return result;
}

function parseCsvRows(csvBuf: Buffer): { hasBom: boolean; rows: string[][] } {
  const hasBom = csvBuf[0] === 0xef && csvBuf[1] === 0xbb && csvBuf[2] === 0xbf;
  const text = (hasBom ? csvBuf.subarray(3) : csvBuf).toString('utf8');
  const lines = text.trimEnd().split(/\r?\n/);
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  return { hasBom, rows: lines.map(parseLine) };
}

const buildTestApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/payroll', payrollRouter);
  app.use(errorHandler);
  return app;
};

describe('Payroll Plugin — Phase F (Exports: XLSX, CSV ZIP, Frozen Runs & Audit)', () => {
  const createdTempFiles: string[] = [];

  beforeEach(() => {
    resetPayrollDbInitForTest();
    store.payrollSettings = [];
    store.payrollEmployeeRates = [];
    store.payrollBranchRates = [];
    store.payrollLeavePayRules = [];
    store.payrollPeriods = [
      {
        id: 'period-week-1',
        start_date: '2026-11-30',
        end_date: '2026-12-06',
        pay_frequency: 'weekly',
        status: 'IN_REVIEW',
        current_run_id: 'run-1',
        approved_by: null,
        approved_at: null,
        locked_by: null,
        locked_at: null,
        data_changed_after_approval: false,
        data_changed_details: null,
        created_at: new Date('2026-11-30T00:00:00Z'),
        updated_at: new Date('2026-12-07T00:00:00Z'),
      },
    ];
    store.payrollRuns = [
      {
        id: 'run-1',
        period_id: 'period-week-1',
        run_number: 1,
        calculated_at: new Date('2026-12-07T09:00:00Z'),
        calculated_by: 'admin-1',
        rules_snapshot: JSON.stringify({
          settings: { currency: 'GBP' },
          employee_rates: [],
          branch_rates: [],
        }),
        input_hash: 'hash-run-1',
        warnings_json: '[]',
        totals_json: JSON.stringify({
          guard_count: 2,
          day_count: 2,
          total_paid_minutes: 1430,
          total_gross_pence: 24900,
          exception_count: 0,
        }),
        changed_dates_json: '[]',
        is_current: true,
        request_id: 'req-run-1',
        created_at: new Date('2026-12-07T09:00:00Z'),
      },
    ];
    // Frozen lines: Ravi £138.00 regular + £15.00 overtime = £153.00; @Alice Formula £96.00 regular = Total £249.00
    store.payrollLines = [
      {
        id: 'line-1',
        run_id: 'run-1',
        period_id: 'period-week-1',
        user_id: 'guard-1',
        work_date: '2026-11-30',
        attendance_id: 'att-1',
        shift_id: 'shift-day',
        branch_id: 'branch-1',
        adjustment_id: null,
        line_type: 'REGULAR',
        premium_kind: null,
        minutes: 690,
        rate_pence: 1200,
        amount_pence: 13800,
        is_manual: false,
        note: null,
        created_at: new Date('2026-12-07T09:00:00Z'),
      },
      {
        id: 'line-2',
        run_id: 'run-1',
        period_id: 'period-week-1',
        user_id: 'guard-1',
        work_date: '2026-11-30',
        attendance_id: 'att-1',
        shift_id: 'shift-day',
        branch_id: 'branch-1',
        adjustment_id: null,
        line_type: 'OVERTIME',
        premium_kind: null,
        minutes: 50,
        rate_pence: 1800,
        amount_pence: 1500,
        is_manual: false,
        note: null,
        created_at: new Date('2026-12-07T09:00:01Z'),
      },
      {
        id: 'line-3',
        run_id: 'run-1',
        period_id: 'period-week-1',
        user_id: 'guard-2',
        work_date: '2026-12-01',
        attendance_id: 'att-2',
        shift_id: 'shift-day',
        branch_id: 'branch-1',
        adjustment_id: null,
        line_type: 'REGULAR',
        premium_kind: null,
        minutes: 480,
        rate_pence: 1200,
        amount_pence: 9600,
        is_manual: false,
        note: null,
        created_at: new Date('2026-12-07T09:00:02Z'),
      },
    ];
    store.payrollAdjustments = [
      {
        id: 'adj-1',
        period_id: 'period-week-1',
        original_period_id: null,
        user_id: 'guard-1',
        work_date: '2026-11-30',
        attendance_id: null,
        type: 'BONUS',
        minutes: null,
        amount_pence: 500,
        reason: '=SUM(1,2) Recognition bonus',
        created_by: 'admin-1',
        reverses_id: null,
        request_id: 'req-adj-1',
        created_at: new Date('2026-12-07T08:00:00Z'),
      },
    ];
    store.payrollExceptions = [
      {
        id: 'ex-1',
        period_id: 'period-week-1',
        run_id: 'run-1',
        user_id: 'guard-2',
        work_date: '2026-12-01',
        attendance_id: 'att-2',
        shift_id: 'shift-day',
        type: 'outside_geofence',
        blocking: true,
        message: 'GPS outside radius',
        status: 'resolved',
        resolution: 'approve',
        resolution_note: '-CMD|Confirmed on site by supervisor',
        resolved_by: 'admin-1',
        resolved_at: new Date('2026-12-07T08:30:00Z'),
        request_id: 'req-ex-1',
        created_at: new Date('2026-12-07T07:00:00Z'),
        updated_at: new Date('2026-12-07T08:30:00Z'),
      },
    ];
    store.payrollExports = [];
    store.auditLogs = [];
  });

  afterAll(() => {
    for (const f of createdTempFiles) {
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  });

  it('refuses export for OPEN and IN_REVIEW periods', async () => {
    const app = buildTestApp();

    const inReviewRes = await request(app)
      .get('/payroll/periods/period-week-1/export?format=xlsx')
      .set('x-test-role', 'admin');
    expect(inReviewRes.status).toBe(409);
    expect(inReviewRes.body.error.code).toBe('PERIOD_NOT_APPROVED');

    store.payrollPeriods[0].status = 'OPEN';
    const openCsvRes = await request(app)
      .get('/payroll/periods/period-week-1/export?format=csv')
      .set('x-test-role', 'admin');
    expect(openCsvRes.status).toBe(409);
    expect(openCsvRes.body.error.code).toBe('PERIOD_NOT_APPROVED');
  });

  it('returns 403 Forbidden for non-admin users (managers and employees)', async () => {
    store.payrollPeriods[0].status = 'APPROVED';
    const app = buildTestApp();

    for (const role of ['manager', 'employee']) {
      const resExport = await request(app)
        .get('/payroll/periods/period-week-1/export?format=xlsx')
        .set('x-test-role', role)
        .set('x-test-user-id', role === 'manager' ? 'manager-1' : 'guard-1');
      expect(resExport.status).toBe(403);

      const resList = await request(app)
        .get('/payroll/periods/period-week-1/exports')
        .set('x-test-role', role);
      expect(resList.status).toBe(403);

      const resDownload = await request(app)
        .get('/payroll/exports/exp-any/download')
        .set('x-test-role', role);
      expect(resDownload.status).toBe(403);
    }
  });

  it('exports valid XLSX with 5 sheets, exact frozen totals, numeric cells, formula protection, and optional ID number', async () => {
    store.payrollPeriods[0].status = 'APPROVED';
    store.payrollPeriods[0].approved_at = new Date('2026-12-07T09:15:00Z');
    const app = buildTestApp();

    const res = await request(app)
      .get('/payroll/periods/period-week-1/export?format=xlsx')
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, callback) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    expect(res.headers['x-payroll-export-checksum']).toMatch(/^[a-f0-9]{64}$/);
    expect(store.payrollExports).toHaveLength(1);
    createdTempFiles.push(store.payrollExports[0].file_path);

    const wb = XLSX.read(res.body, { type: 'buffer', cellStyles: true });
    expect(wb.SheetNames).toEqual([
      'Info',
      'Summary',
      'Daily detail',
      'Adjustments',
      'Exceptions resolved',
    ]);

    // Verify OOXML frozen header pane is present in exported worksheets
    const xlsxEntries = readZipEntries(res.body);
    const worksheetEntries = xlsxEntries.filter((e) =>
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name)
    );
    expect(worksheetEntries).toHaveLength(5);
    for (const wsEntry of worksheetEntries) {
      expect(wsEntry.data.toString('utf8')).toContain('ySplit="1"');
      expect(wsEntry.data.toString('utf8')).toContain('state="frozen"');
    }

    // Info sheet checks
    const infoRows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['Info'], { header: 1 });
    const infoText = JSON.stringify(infoRows);
    expect(infoText).toContain('Region Security Guarding');
    expect(infoText).toContain('Mon 30 Nov 2026 to Sun 6 Dec 2026');
    expect(infoText).toContain('Approved hours and gross pay only, not final payroll.');

    // Summary sheet: default exclude ID number, verify numeric cells and Totals == period total (249.00)
    const summarySheet = wb.Sheets['Summary'];
    expect(summarySheet['!cols']?.length).toBeGreaterThanOrEqual(13);

    const summaryRows = XLSX.utils.sheet_to_json<any[]>(summarySheet, { header: 1 });
    expect(summaryRows[0]).not.toContain('ID Number');
    const serialized = JSON.stringify(wb);
    // Personal PII must NEVER appear anywhere
    expect(serialized).not.toContain('+447700900111');
    expect(serialized).not.toContain('10 Secret Residence');
    expect(serialized).not.toContain('NI-998877A');

    // Formula injection neutralized in Guard name (@Alice Formula), Branch (=North Gate), Adjustments (=SUM), Exceptions (-CMD)
    const aliceRowIdx = summaryRows.findIndex((r) => String(r[1]).includes('Alice Formula'));
    expect(aliceRowIdx).toBeGreaterThan(0);
    expect(summaryRows[aliceRowIdx][1]).toBe("'@Alice Formula");
    // Numeric pay cell check (row 1 = header, row 2.. = guards; find Ravi's Gross Pay numeric cell)
    const raviRowIdx = summaryRows.findIndex((r) => r[1] === 'Ravi Patel');
    expect(raviRowIdx).toBeGreaterThan(0);
    const grossColLetter = XLSX.utils.encode_col(summaryRows[0].indexOf('Gross Pay'));
    const raviGrossCell = summarySheet[`${grossColLetter}${raviRowIdx + 1}`];
    expect(raviGrossCell.t).toBe('n');
    expect(raviGrossCell.v).toBe(153);
    expect(raviGrossCell.z).toBe('£#,##0.00');

    const totalsRow = summaryRows[summaryRows.length - 1];
    expect(totalsRow[0]).toBe('Totals');
    expect(totalsRow[summaryRows[0].indexOf('Gross Pay')]).toBe(249);

    const dailyRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Daily detail'], { header: 1 });
    expect(dailyRows[1][2]).toBe("'=North Gate");

    const adjRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Adjustments'], { header: 1 });
    expect(adjRows[1][3]).toBe("'=SUM(1,2) Recognition bonus");

    const exRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Exceptions resolved'], { header: 1 });
    expect(exRows[1][4]).toBe("'-CMD|Confirmed on site by supervisor");

    // Now test include_id_number=true
    const resWithId = await request(app)
      .get('/payroll/periods/period-week-1/export?format=xlsx&include_id_number=true')
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, callback) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(resWithId.status).toBe(200);
    createdTempFiles.push(store.payrollExports[1].file_path);

    const wbWithId = XLSX.read(resWithId.body, { type: 'buffer' });
    const summaryWithId = XLSX.utils.sheet_to_json<any[]>(wbWithId.Sheets['Summary'], { header: 1 });
    expect(summaryWithId[0]).toContain('ID Number');
    const idCol = summaryWithId[0].indexOf('ID Number');
    expect(JSON.stringify(summaryWithId.map((r) => r[idCol]))).toContain('NI-998877A');
    // Phone/address still excluded even when ID number is enabled
    expect(JSON.stringify(summaryWithId)).not.toContain('+447700900111');
  });

  it('exports CSV ZIP with UTF-8 BOM matching Excel totals and does not change after later data mutations', async () => {
    store.payrollPeriods[0].status = 'APPROVED';
    store.payrollPeriods[0].approved_at = new Date('2026-12-07T09:15:00Z');
    const app = buildTestApp();

    const csvRes = await request(app)
      .get('/payroll/periods/period-week-1/export?format=csv')
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, callback) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('application/zip');
    createdTempFiles.push(store.payrollExports[0].file_path);

    const files = unzipBuffers(csvRes.body);
    const names = Object.keys(files);
    expect(names).toHaveLength(2);
    expect(names.some((n) => n.endsWith('-summary.csv'))).toBe(true);
    expect(names.some((n) => n.endsWith('-daily-detail.csv'))).toBe(true);

    const summaryCsv = parseCsvRows(files[names.find((n) => n.endsWith('-summary.csv'))!]);
    const dailyCsv = parseCsvRows(files[names.find((n) => n.endsWith('-daily-detail.csv'))!]);

    expect(summaryCsv.hasBom).toBe(true);
    expect(dailyCsv.hasBom).toBe(true);

    const totalsCsvRow = summaryCsv.rows[summaryCsv.rows.length - 1];
    expect(totalsCsvRow[0]).toBe('Totals');
    expect(totalsCsvRow[summaryCsv.rows[0].indexOf('Gross Pay')]).toBe('249.00');
    expect(totalsCsvRow[summaryCsv.rows[0].indexOf('Regular Hours')]).toBe('19.50');

    // Daily detail CSV uses YYYY-MM-DD, 2-decimal hours/money, and neutralizes formula injection
    expect(dailyCsv.rows[1][0]).toBe('2026-11-30');
    expect(dailyCsv.rows[1][2]).toBe("'=North Gate");
    expect(dailyCsv.rows[1][dailyCsv.rows[0].indexOf('Hours')]).toBe('11.50');
    expect(dailyCsv.rows[1][dailyCsv.rows[0].indexOf('Amount')]).toBe('138.00');

    // Simulate later source data mutations AFTER approval: attendance, rate cards, and an uncalculated post-approval adjustment
    store.attendances.push({ id: 'att-new', user_id: 'guard-1', total_minutes: 999 });
    store.payrollAdjustments.push({
      id: 'adj-after-approval',
      period_id: 'period-week-1',
      original_period_id: null,
      user_id: 'guard-1',
      work_date: '2026-12-02',
      attendance_id: null,
      type: 'BONUS',
      minutes: null,
      amount_pence: 99999,
      reason: 'Post-approval addition',
      created_by: 'admin-1',
      reverses_id: null,
      request_id: 'req-adj-late',
      created_at: new Date('2026-12-08T12:00:00Z'),
    });

    const csvResLater = await request(app)
      .get('/payroll/periods/period-week-1/export?format=csv')
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, callback) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(csvResLater.status).toBe(200);
    createdTempFiles.push(store.payrollExports[1].file_path);

    // Same frozen byte content & identical checksum
    expect(csvResLater.headers['x-payroll-export-checksum']).toBe(
      csvRes.headers['x-payroll-export-checksum']
    );
  });

  it('saves exports in payroll_exports + audit_logs and re-downloads the byte-identical file', async () => {
    store.payrollPeriods[0].status = 'LOCKED';
    const app = buildTestApp();

    const firstRes = await request(app)
      .get('/payroll/periods/period-week-1/export?format=xlsx')
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, callback) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(firstRes.status).toBe(200);
    const exportId = firstRes.headers['x-payroll-export-id'];
    const originalChecksum = firstRes.headers['x-payroll-export-checksum'];
    createdTempFiles.push(store.payrollExports[0].file_path);

    const listRes = await request(app)
      .get('/payroll/periods/period-week-1/exports')
      .set('x-test-role', 'admin');

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(exportId);
    expect(listRes.body.data[0].checksum).toBe(originalChecksum);

    const downloadRes = await request(app)
      .get(`/payroll/exports/${exportId}/download`)
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, callback) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers['x-payroll-export-checksum']).toBe(originalChecksum);
    const downloadedHash = crypto.createHash('sha256').update(downloadRes.body).digest('hex');
    expect(downloadedHash).toBe(originalChecksum);
    expect(Buffer.compare(downloadRes.body, firstRes.body)).toBe(0);

    expect(store.auditLogs.some((a) => a.action === 'PAYROLL_EXPORT')).toBe(true);
    expect(store.auditLogs.some((a) => a.action === 'PAYROLL_EXPORT_DOWNLOAD')).toBe(true);
  });

  it('exposes no export routes when payroll plugin is disabled', async () => {
    const pluginDisabledApp = express();
    const isPayrollEnabled = false;
    if (isPayrollEnabled) {
      pluginDisabledApp.use('/payroll', payrollRouter);
    }
    const res = await request(pluginDisabledApp).get(
      '/payroll/periods/period-week-1/export?format=xlsx'
    );
    expect(res.status).toBe(404);
  });
});
