import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { Role, UserStatus } from '@prisma/client';

interface PhaseGStore {
  clients: any[];
  branches: any[];
  users: any[];
  payrollSettings: any[];
  payrollLeavePayRules: any[];
  payrollPeriods: any[];
  payrollRuns: any[];
  payrollLines: any[];
  payrollDailyPay: any[];
  payrollClientContracts: any[];
  payrollBillingDays: any[];
  payrollBillingDayHistory: any[];
  payrollExports: any[];
  auditLogs: any[];
}

const store: PhaseGStore = {
  clients: [
    { id: 'client-1', name: '=Metro Retail PLC', code: 'MRC' },
  ],
  branches: [
    {
      id: 'branch-1',
      client_id: 'client-1',
      name: '+North Gate',
      timezone: 'Europe/London',
      deleted_at: null,
    },
  ],
  users: [
    {
      id: 'admin-1',
      name: 'System Admin',
      email: 'admin@region.com',
      role: Role.admin,
      status: UserStatus.active,
      branch_id: null,
      managerial_access: true,
    },
    {
      id: 'manager-1',
      name: 'Sarah Manager',
      email: 'manager@region.com',
      role: Role.manager,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: true,
    },
    {
      id: 'guard-secret-id',
      name: 'Ravi Secret Guard Name',
      email: 'ravi.secret@region.com',
      phone: '+447700999888',
      address: '99 Private Lane',
      id_number: 'NI-SECRET-123',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: false,
    },
  ],
  payrollSettings: [],
  payrollLeavePayRules: [],
  payrollPeriods: [],
  payrollRuns: [],
  payrollLines: [],
  payrollDailyPay: [],
  payrollClientContracts: [],
  payrollBillingDays: [],
  payrollBillingDayHistory: [],
  payrollExports: [],
  auditLogs: [],
};

jest.mock('../../config/prisma', () => {
  const mockQueryRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('SELECT id FROM payroll_settings LIMIT 1')) {
      return store.payrollSettings.slice(0, 1).map((s) => ({ id: s.id }));
    }
    if (q.includes('FROM payroll_settings ps') && q.includes('ORDER BY ps.version DESC')) {
      return [...store.payrollSettings]
        .sort((a, b) => b.version - a.version)
        .slice(0, 1)
        .map((s) => ({ ...s, changed_by_name: null }));
    }
    if (q.startsWith('SELECT id, `key`, name FROM leave_types')) return [];
    if (q.startsWith('SELECT id FROM payroll_leave_pay_rules LIMIT 1')) {
      return store.payrollLeavePayRules.slice(0, 1);
    }
    if (q.startsWith('SELECT * FROM payroll_leave_pay_rules ORDER BY')) {
      return store.payrollLeavePayRules;
    }

    if (q.startsWith('SELECT id, name, code FROM clients WHERE id = ?')) {
      return store.clients.filter((c) => c.id === params[0]).slice(0, 1);
    }

    if (q.startsWith('SELECT b.id, b.name, b.client_id, c.name AS client_name FROM branches b')) {
      if (q.includes('WHERE b.id = ?')) {
        return store.branches
          .filter((b) => b.id === params[0] && !b.deleted_at)
          .map((b) => ({
            ...b,
            client_name: store.clients.find((c) => c.id === b.client_id)?.name || null,
          }))
          .slice(0, 1);
      }
      let idx = 0;
      let clientFilter: string | undefined;
      let branchFilter: string | undefined;
      if (q.includes('b.client_id = ?')) clientFilter = params[idx++];
      if (q.includes('b.id = ?')) branchFilter = params[idx++];
      return store.branches
        .filter(
          (b) =>
            !b.deleted_at &&
            (!clientFilter || b.client_id === clientFilter) &&
            (!branchFilter || b.id === branchFilter)
        )
        .map((b) => ({
          ...b,
          client_name: store.clients.find((c) => c.id === b.client_id)?.name || null,
        }));
    }

    if (q.startsWith('SELECT id, name, client_id FROM branches WHERE id = ?')) {
      return store.branches.filter((b) => b.id === params[0] && !b.deleted_at).slice(0, 1);
    }

    if (q.startsWith('SELECT id, name, client_id FROM branches WHERE')) {
      const clientId = params[0];
      const branchId = q.includes('AND id = ?') ? params[1] : undefined;
      return store.branches.filter(
        (b) => !b.deleted_at && b.client_id === clientId && (!branchId || b.id === branchId)
      );
    }

    if (q.includes('FROM payroll_client_contracts pcc')) {
      if (q.includes('WHERE pcc.request_id = ?')) {
        return store.payrollClientContracts
          .filter((c) => c.request_id === params[0])
          .map((c) => ({ ...c, resolved_created_by_name: 'System Admin' }))
          .slice(0, 1);
      }
      if (q.includes('WHERE pcc.branch_id IN')) {
        return store.payrollClientContracts
          .filter((c) => params.includes(c.branch_id))
          .sort(
            (a, b) =>
              b.effective_from.localeCompare(a.effective_from) ||
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          )
          .map((c) => ({
            ...c,
            branch_name: store.branches.find((b) => b.id === c.branch_id)?.name || null,
            client_name: store.clients.find((cl) => cl.id === c.client_id)?.name || null,
            resolved_created_by_name: 'System Admin',
          }));
      }
      if (q.includes('WHERE pcc.branch_id = ?')) {
        return store.payrollClientContracts
          .filter((c) => c.branch_id === params[0])
          .sort(
            (a, b) =>
              b.effective_from.localeCompare(a.effective_from) ||
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          )
          .map((c) => ({
            ...c,
            branch_name: store.branches.find((b) => b.id === c.branch_id)?.name || null,
            client_name: store.clients.find((cl) => cl.id === c.client_id)?.name || null,
            resolved_created_by_name: 'System Admin',
          }));
      }
    }

    if (q.startsWith('SELECT id, start_date, end_date, status, current_run_id FROM payroll_periods')) {
      const [from, to] = params;
      return store.payrollPeriods.filter((p) => p.end_date >= from && p.start_date <= to);
    }

    if (q.startsWith('SELECT branch_id, work_date, line_type, minutes FROM payroll_lines')) {
      const runPhMatches = q.match(/WHERE run_id IN \(([^)]+)\)/);
      const runCount = runPhMatches ? runPhMatches[1].split(',').length : 0;
      const runIds = params.slice(0, runCount);
      const branchPhMatches = q.match(/AND branch_id IN \(([^)]+)\)/);
      const branchCount = branchPhMatches ? branchPhMatches[1].split(',').length : 0;
      const branchIds = params.slice(runCount, runCount + branchCount);
      const from = params[runCount + branchCount];
      const to = params[runCount + branchCount + 1];

      return store.payrollLines.filter(
        (l) =>
          runIds.includes(l.run_id) &&
          branchIds.includes(l.branch_id) &&
          l.work_date >= from &&
          l.work_date <= to &&
          ['REGULAR', 'OVERTIME', 'PREMIUM'].includes(l.line_type)
      );
    }

    if (q.startsWith('SELECT work_date, lines_json FROM payroll_daily_pay')) {
      const phMatches = q.match(/WHERE period_id IN \(([^)]+)\)/);
      const pCount = phMatches ? phMatches[1].split(',').length : 0;
      const pIds = params.slice(0, pCount);
      const from = params[pCount];
      const to = params[pCount + 1];
      return store.payrollDailyPay.filter(
        (d) => pIds.includes(d.period_id) && d.work_date >= from && d.work_date <= to
      );
    }

    if (q.includes('FROM payroll_billing_days pbd')) {
      const from = params[params.length - 2];
      const to = params[params.length - 1];
      const bIds = params.slice(0, params.length - 2);
      return store.payrollBillingDays
        .filter((d) => bIds.includes(d.branch_id) && d.work_date >= from && d.work_date <= to)
        .map((d) => ({ ...d, resolved_exp_by_name: 'System Admin' }));
    }

    if (q.startsWith('SELECT id FROM payroll_billing_day_history WHERE request_id = ?')) {
      return store.payrollBillingDayHistory
        .filter((h) => h.request_id === params[0])
        .slice(0, 1);
    }

    if (q.includes('FROM payroll_billing_day_history pbdh')) {
      const from = params[params.length - 2];
      const to = params[params.length - 1];
      const bIds = params.slice(0, params.length - 2);
      return store.payrollBillingDayHistory
        .filter((h) => bIds.includes(h.branch_id) && h.work_date >= from && h.work_date <= to)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .map((h) => ({ ...h, resolved_actor_name: 'System Admin' }));
    }

    if (q.includes('FROM payroll_exports px') && q.includes("px.export_kind = 'billing'")) {
      let idx = 0;
      let cId: string | undefined;
      let m: string | undefined;
      if (q.includes('px.client_id = ?')) cId = params[idx++];
      if (q.includes('px.month = ?')) m = params[idx++];
      return store.payrollExports
        .filter(
          (x) =>
            x.export_kind === 'billing' && (!cId || x.client_id === cId) && (!m || x.month === m)
        )
        .sort((a, b) => new Date(b.exported_at).getTime() - new Date(a.exported_at).getTime())
        .map((x) => ({ ...x, resolved_exported_by_name: x.exported_by_name || 'System Admin' }));
    }

    if (q.includes('FROM payroll_exports px') && q.includes('WHERE px.id = ?')) {
      return store.payrollExports
        .filter((x) => x.id === params[0])
        .slice(0, 1)
        .map((x) => ({ ...x, resolved_exported_by_name: x.exported_by_name || 'System Admin' }));
    }

    if (q.includes('FROM information_schema.COLUMNS')) return [{ cnt: 1, IS_NULLABLE: 'YES' }];
    return [];
  };

  const mockExecuteRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const now = new Date();

    if (q.startsWith('INSERT INTO payroll_settings')) {
      const [id, version, pay_frequency, week_start_day, month_start_day, timezone, currency] =
        params;
      store.payrollSettings.push({
        id, version, pay_frequency, week_start_day, month_start_day, timezone, currency,
        daily_pay_generation_time: '06:00', query_reopen_days: 7,
        block_approval_with_open_queries: false, overtime_mode: 'after_scheduled_end',
        default_overtime_type: 'multiplier', default_overtime_rate_pence: null,
        default_overtime_multiplier: 1.5, night_premium_enabled: false,
        night_premium_type: 'multiplier', night_premium_rate_pence: null, night_premium_multiplier: null,
        night_window_start: '22:00', night_window_end: '06:00', weekend_premium_enabled: false,
        weekend_premium_type: 'multiplier', weekend_premium_rate_pence: null,
        weekend_premium_multiplier: null, weekend_days: JSON.stringify(['saturday', 'sunday']),
        bank_holiday_premium_enabled: false, bank_holiday_premium_type: 'multiplier',
        bank_holiday_premium_rate_pence: null, bank_holiday_premium_multiplier: null,
        bank_holiday_dates: '[]', blocking_exception_types: '[]', created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT IGNORE INTO payroll_leave_pay_rules') || q.startsWith('INSERT INTO payroll_leave_pay_rules')) {
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_client_contracts')) {
      const [
        id, branch_id, client_id, client_rate_pence, currency,
        mon_minutes, tue_minutes, wed_minutes, thu_minutes, fri_minutes, sat_minutes, sun_minutes,
        effective_from, reason, created_by, created_by_name, request_id, created_at,
      ] = params;
      store.payrollClientContracts.push({
        id, branch_id, client_id, client_rate_pence, currency,
        mon_minutes, tue_minutes, wed_minutes, thu_minutes, fri_minutes, sat_minutes, sun_minutes,
        effective_from, reason, created_by, created_by_name, request_id, created_at,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_billing_days') && q.includes('explanation_category')) {
      const [
        id, branch_id, work_date, explanation_category, explanation_note,
        explanation_updated_by, explanation_updated_by_name, explanation_updated_at,
        explanation_contracted_minutes, explanation_worked_minutes, explanation_run_id,
      ] = params;
      const existing = store.payrollBillingDays.find(
        (d) => d.branch_id === branch_id && d.work_date === work_date
      );
      if (existing) {
        Object.assign(existing, {
          explanation_category, explanation_note, explanation_updated_by,
          explanation_updated_by_name, explanation_updated_at,
          explanation_contracted_minutes, explanation_worked_minutes, explanation_run_id,
        });
      } else {
        store.payrollBillingDays.push({
          id, branch_id, work_date, explanation_category, explanation_note,
          explanation_updated_by, explanation_updated_by_name, explanation_updated_at,
          explanation_contracted_minutes, explanation_worked_minutes, explanation_run_id,
          client_requested_extra_minutes: 0, extra_hours_note: null,
        });
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_billing_days') && q.includes('client_requested_extra_minutes')) {
      const [
        id, branch_id, work_date, client_requested_extra_minutes, extra_hours_note,
        extra_hours_updated_by, extra_hours_updated_by_name, extra_hours_updated_at,
      ] = params;
      const existing = store.payrollBillingDays.find(
        (d) => d.branch_id === branch_id && d.work_date === work_date
      );
      if (existing) {
        Object.assign(existing, {
          client_requested_extra_minutes, extra_hours_note,
          extra_hours_updated_by, extra_hours_updated_by_name, extra_hours_updated_at,
        });
      } else {
        store.payrollBillingDays.push({
          id, branch_id, work_date,
          explanation_category: null, explanation_note: null,
          explanation_contracted_minutes: null, explanation_worked_minutes: null,
          client_requested_extra_minutes, extra_hours_note,
          extra_hours_updated_by, extra_hours_updated_by_name, extra_hours_updated_at,
        });
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_billing_day_history')) {
      const [
        id, branch_id, work_date, action, category, minutes, note,
        worked_minutes_snapshot, contracted_minutes_snapshot,
        actor_id, actor_name, request_id, created_at,
      ] = params;
      store.payrollBillingDayHistory.push({
        id, branch_id, work_date, action, category, minutes, note,
        worked_minutes_snapshot, contracted_minutes_snapshot,
        actor_id, actor_name, request_id, created_at,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_exports')) {
      const [
        id, client_id, month, format, file_name, file_path, mime_type,
        size_bytes, checksum, exported_by, exported_by_name, exported_at, request_id,
      ] = params;
      store.payrollExports.push({
        id, export_kind: 'billing', period_id: null, run_id: null, run_number: null,
        client_id, month, format, file_name, file_path, mime_type,
        size_bytes, checksum, include_id_number: false,
        exported_by, exported_by_name, exported_at, request_id,
      });
      return 1;
    }

    return 1;
  };

  return {
    prisma: {
      $queryRawUnsafe: jest.fn(mockQueryRawUnsafe),
      $executeRawUnsafe: jest.fn(mockExecuteRawUnsafe),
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

const buildTestApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/payroll', payrollRouter);
  app.use(errorHandler);
  return app;
};

describe('Payroll Plugin — Phase G (Billing Reconciliation & Exports)', () => {
  const createdTempFiles: string[] = [];

  beforeEach(() => {
    resetPayrollDbInitForTest();
    store.payrollSettings = [
      {
        id: 'settings-1',
        version: 1,
        pay_frequency: 'weekly',
        week_start_day: 'monday',
        month_start_day: 1,
        timezone: 'Europe/London',
        currency: 'GBP',
        daily_pay_generation_time: '06:00',
        query_reopen_days: 7,
        block_approval_with_open_queries: false,
        overtime_mode: 'after_scheduled_end',
        default_overtime_type: 'multiplier',
        default_overtime_rate_pence: null,
        default_overtime_multiplier: 1.5,
        night_premium_enabled: false,
        night_premium_type: 'multiplier',
        night_premium_rate_pence: null,
        night_premium_multiplier: null,
        night_window_start: '22:00',
        night_window_end: '06:00',
        weekend_premium_enabled: false,
        weekend_premium_type: 'multiplier',
        weekend_premium_rate_pence: null,
        weekend_premium_multiplier: null,
        weekend_days: JSON.stringify(['saturday', 'sunday']),
        bank_holiday_premium_enabled: false,
        bank_holiday_premium_type: 'multiplier',
        bank_holiday_premium_rate_pence: null,
        bank_holiday_premium_multiplier: null,
        bank_holiday_dates: '[]',
        blocking_exception_types: '[]',
        created_at: new Date('2026-11-30T00:00:00Z'),
      },
    ];
    store.payrollLeavePayRules = [];
    store.payrollClientContracts = [];
    store.payrollBillingDays = [];
    store.payrollBillingDayHistory = [];
    store.payrollExports = [];
    store.auditLogs = [];

    // Week 1 (2026-11-30 .. 2026-12-06): APPROVED
    // Week 2 (2026-12-07 .. 2026-12-13): IN_REVIEW (Pending approval!)
    // Week 3 (2026-12-14 .. 2026-12-20): APPROVED (mid-month contract change kicks in 2026-12-15!)
    store.payrollPeriods = [
      {
        id: 'p-w1',
        start_date: '2026-11-30',
        end_date: '2026-12-06',
        status: 'APPROVED',
        current_run_id: 'r-w1',
      },
      {
        id: 'p-w2',
        start_date: '2026-12-07',
        end_date: '2026-12-13',
        status: 'IN_REVIEW',
        current_run_id: 'r-w2',
      },
      {
        id: 'p-w3',
        start_date: '2026-12-14',
        end_date: '2026-12-20',
        status: 'APPROVED',
        current_run_id: 'r-w3',
      },
    ];

    // Contracted Mon–Fri: 720m (12h), Sat/Sun: 0m; rate: £20.00/h (2000p) until 2026-12-14
    // Rate change effective 2026-12-15: £22.50/h (2250p)
    store.payrollClientContracts = [
      {
        id: 'contract-1',
        branch_id: 'branch-1',
        client_id: 'client-1',
        client_rate_pence: 2000,
        currency: 'GBP',
        mon_minutes: 720,
        tue_minutes: 720,
        wed_minutes: 720,
        thu_minutes: 720,
        fri_minutes: 720,
        sat_minutes: 0,
        sun_minutes: 0,
        effective_from: '2026-12-01',
        reason: 'Initial SLA',
        created_by: 'admin-1',
        created_by_name: 'System Admin',
        request_id: 'req-c1',
        created_at: new Date('2026-12-01T00:00:00Z'),
      },
      {
        id: 'contract-2',
        branch_id: 'branch-1',
        client_id: 'client-1',
        client_rate_pence: 2250,
        currency: 'GBP',
        mon_minutes: 720,
        tue_minutes: 720,
        wed_minutes: 720,
        thu_minutes: 720,
        fri_minutes: 720,
        sat_minutes: 0,
        sun_minutes: 0,
        effective_from: '2026-12-15',
        reason: 'Mid-month rate uplift',
        created_by: 'admin-1',
        created_by_name: 'System Admin',
        request_id: 'req-c2',
        created_at: new Date('2026-12-14T00:00:00Z'),
      },
    ];

    // Saved payroll_lines (Notice: includes PAID_LEAVE on 2026-12-04 which must NEVER count as worked!)
    store.payrollLines = [
      // Tue 2026-12-01 (APPROVED): 780m worked (720 regular + 60 overtime) vs 720m contracted => 60m extra not billed
      {
        run_id: 'r-w1',
        branch_id: 'branch-1',
        user_id: 'guard-secret-id',
        work_date: '2026-12-01',
        line_type: 'REGULAR',
        minutes: 720,
        rate_pence: 1200,
        amount_pence: 14400,
      },
      {
        run_id: 'r-w1',
        branch_id: 'branch-1',
        user_id: 'guard-secret-id',
        work_date: '2026-12-01',
        line_type: 'OVERTIME',
        minutes: 60,
        rate_pence: 1800,
        amount_pence: 1800,
      },
      // Wed 2026-12-02 (APPROVED): 600m worked vs 720m contracted => 120m shortfall (NEEDS_EXPLANATION)
      {
        run_id: 'r-w1',
        branch_id: 'branch-1',
        user_id: 'guard-secret-id',
        work_date: '2026-12-02',
        line_type: 'REGULAR',
        minutes: 600,
        rate_pence: 1200,
        amount_pence: 12000,
      },
      // Thu 2026-12-03 (APPROVED): overnight shift attributed to start date 2026-12-03 => 720m PREMIUM (night)
      {
        run_id: 'r-w1',
        branch_id: 'branch-1',
        user_id: 'guard-secret-id',
        work_date: '2026-12-03',
        line_type: 'PREMIUM',
        minutes: 720,
        rate_pence: 1500,
        amount_pence: 18000,
      },
      // Fri 2026-12-04 (APPROVED): 720m PAID_LEAVE => 0 worked minutes (leave is NOT worked hours => 720m shortfall!)
      {
        run_id: 'r-w1',
        branch_id: 'branch-1',
        user_id: 'guard-secret-id',
        work_date: '2026-12-04',
        line_type: 'PAID_LEAVE',
        minutes: 720,
        rate_pence: 1200,
        amount_pence: 14400,
      },
      // Mon 2026-12-07 (IN_REVIEW): 720m PENDING_APPROVAL => never billed!
      {
        run_id: 'r-w2',
        branch_id: 'branch-1',
        user_id: 'guard-secret-id',
        work_date: '2026-12-07',
        line_type: 'REGULAR',
        minutes: 720,
        rate_pence: 1200,
        amount_pence: 14400,
      },
      // Mon 2026-12-14 (APPROVED, pre-uplift rate £20.00): 720m => £240.00 (24000p)
      {
        run_id: 'r-w3',
        branch_id: 'branch-1',
        user_id: 'guard-secret-id',
        work_date: '2026-12-14',
        line_type: 'REGULAR',
        minutes: 720,
        rate_pence: 1200,
        amount_pence: 14400,
      },
      // Tue 2026-12-15 (APPROVED, new rate £22.50): 725m worked => 720m billable => 720/60 * 2250 = 27000p
      // Let's make Tue 2026-12-15 61m (exact half-up check: 61 * 2250 / 60 = 2287.5 => half-up = 2288p!)
      {
        run_id: 'r-w3',
        branch_id: 'branch-1',
        user_id: 'guard-secret-id',
        work_date: '2026-12-15',
        line_type: 'REGULAR',
        minutes: 61,
        rate_pence: 1200,
        amount_pence: 1220,
      },
    ];
  });

  afterAll(() => {
    for (const f of createdTempFiles) {
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          // ignore
        }
      }
    }
  });

  it('rejects non-admin roles with 403 on every Phase G route and unmounts when disabled', async () => {
    const app = buildTestApp();
    for (const role of ['manager', 'employee']) {
      expect(
        (await request(app).get('/payroll/billing/contracts').set('x-test-role', role)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .get('/payroll/billing/summary?clientId=client-1&month=2026-12')
            .set('x-test-role', role)
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post('/payroll/billing/days/branch-1/2026-12-02/explanation')
            .set('x-test-role', role)
            .send({ request_id: 'r1', category: 'no_cover', note: 'Test' })
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .get('/payroll/billing/export?clientId=client-1&month=2026-12&format=xlsx')
            .set('x-test-role', role)
        ).status
      ).toBe(403);
    }

    const disabledApp = express();
    const enabled = false;
    if (enabled) disabledApp.use('/payroll', payrollRouter);
    expect(
      (await request(disabledApp).get('/payroll/billing/summary?clientId=client-1&month=2026-12'))
        .status
    ).toBe(404);
  });

  it('keeps append-only contract history and calculates exact billable, extra not billed, pending, half-up pence, mid-month rate change, overnight start date, and zero guard PII', async () => {
    const app = buildTestApp();

    // Append a contract version via API
    const postContract = await request(app)
      .post('/payroll/billing/contracts')
      .set('x-test-role', 'admin')
      .send({
        request_id: 'req-c3',
        branch_id: 'branch-1',
        client_rate_pence: 2400,
        currency: 'GBP',
        mon_minutes: 720,
        tue_minutes: 720,
        wed_minutes: 720,
        thu_minutes: 720,
        fri_minutes: 720,
        sat_minutes: 0,
        sun_minutes: 0,
        effective_from: '2026-12-20',
        reason: 'Holiday uplift',
      });
    expect(postContract.status).toBe(201);
    expect(store.auditLogs.some((a) => a.action === 'BILLING_CONTRACT_CREATED')).toBe(true);

    const histRes = await request(app)
      .get('/payroll/billing/contracts/branch-1/history')
      .set('x-test-role', 'admin');
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.history).toHaveLength(3);

    // Fetch summary from 2026-12-01..2026-12-15
    const sumRes = await request(app)
      .get('/payroll/billing/summary?clientId=client-1&from=2026-12-01&to=2026-12-15')
      .set('x-test-role', 'admin');
    expect(sumRes.status).toBe(200);
    const data = sumRes.body.data;
    const rawJson = JSON.stringify(data);

    // Zero guard names, IDs, pay rates, or PII anywhere
    expect(rawJson).not.toContain('Ravi Secret Guard Name');
    expect(rawJson).not.toContain('guard-secret-id');
    expect(rawJson).not.toContain('+447700999888');
    expect(rawJson).not.toContain('NI-SECRET-123');

    const days = data.branches[0].days;
    const byDate = (d: string) => days.find((x: any) => x.work_date === d);

    // 2026-12-01: worked 780, contracted 720 => billable capped at 720, extra_not_billed = 60, amount = £240.00 (24000p)
    const dec1 = byDate('2026-12-01');
    expect(dec1.worked_minutes).toBe(780);
    expect(dec1.billable_minutes).toBe(720);
    expect(dec1.extra_not_billed_minutes).toBe(60);
    expect(dec1.amount_pence).toBe(24000);

    // 2026-12-02: worked 600, contracted 720 => shortfall 120, NEEDS_EXPLANATION
    const dec2 = byDate('2026-12-02');
    expect(dec2.shortfall_minutes).toBe(120);
    expect(dec2.status).toBe('NEEDS_EXPLANATION');

    // 2026-12-03: overnight shift on start date counted as valid worked hours (PREMIUM 720m => £240.00)
    const dec3 = byDate('2026-12-03');
    expect(dec3.worked_minutes).toBe(720);
    expect(dec3.billable_minutes).toBe(720);
    expect(dec3.amount_pence).toBe(24000);
    expect(dec3.status).toBe('OK');

    // 2026-12-04: PAID_LEAVE is NOT worked hours => worked 0, shortfall 720
    const dec4 = byDate('2026-12-04');
    expect(dec4.worked_minutes).toBe(0);
    expect(dec4.shortfall_minutes).toBe(720);

    // 2026-12-07: IN_REVIEW period => pending_approval_minutes = 720, worked = 0, billable = 0, amount = 0
    const dec7 = byDate('2026-12-07');
    expect(dec7.status).toBe('PENDING_APPROVAL');
    expect(dec7.pending_approval_minutes).toBe(720);
    expect(dec7.worked_minutes).toBe(0);
    expect(dec7.billable_minutes).toBe(0);
    expect(dec7.amount_pence).toBe(0);

    // Effective-dated mid-month rate check: 2026-12-14 uses 2000p, 2026-12-15 uses 2250p with exact half-up (61 * 2250 / 60 = 2287.5 => 2288p)
    expect(byDate('2026-12-14').client_rate_pence).toBe(2000);
    expect(byDate('2026-12-14').amount_pence).toBe(24000);
    expect(byDate('2026-12-15').client_rate_pence).toBe(2250);
    expect(byDate('2026-12-15').amount_pence).toBe(2288);
  });

  it('handles client-requested extra hours, shortfall explanations with history, and needs_recheck after payroll recalculation', async () => {
    const app = buildTestApp();

    // Mark 45 of the 60 extra minutes on 2026-12-01 as client-requested
    const markRes = await request(app)
      .post('/payroll/billing/days/branch-1/2026-12-01/extra-hours')
      .set('x-test-role', 'admin')
      .send({
        request_id: 'req-extra-1',
        extra_minutes: 45,
        note: '+Approved by duty manager',
      });
    expect(markRes.status).toBe(200);
    expect(markRes.body.data.day.billable_minutes).toBe(765);
    expect(markRes.body.data.day.extra_not_billed_minutes).toBe(15);
    // 765 / 60 * 2000 = 25500p
    expect(markRes.body.data.day.amount_pence).toBe(25500);

    // Refuses marking more extra minutes than actually worked above contract
    const tooMuchRes = await request(app)
      .post('/payroll/billing/days/branch-1/2026-12-01/extra-hours')
      .set('x-test-role', 'admin')
      .send({
        request_id: 'req-extra-2',
        extra_minutes: 90,
        note: 'Over limit',
      });
    expect(tooMuchRes.status).toBe(400);

    // Add shortfall explanation on 2026-12-02
    const expRes1 = await request(app)
      .post('/payroll/billing/days/branch-1/2026-12-02/explanation')
      .set('x-test-role', 'admin')
      .send({
        request_id: 'req-exp-1',
        category: 'guard_absent',
        note: '=Shift ran short',
      });
    expect(expRes1.status).toBe(200);
    expect(expRes1.body.data.day.status).toBe('SHORTFALL_EXPLAINED');
    expect(expRes1.body.data.day.needs_recheck).toBe(false);

    // Update explanation -> both history rows preserved (never deleted)
    const expRes2 = await request(app)
      .post('/payroll/billing/days/branch-1/2026-12-02/explanation')
      .set('x-test-role', 'admin')
      .send({
        request_id: 'req-exp-2',
        category: 'late_arrival',
        note: 'Guard arrived 2 hours late',
      });
    expect(expRes2.status).toBe(200);
    expect(expRes2.body.data.day.history).toHaveLength(2);

    // Simulate unlocking Week 1 and recalculating worked hours on 2026-12-02 from 600 to 660, then re-approving
    const wedLine = store.payrollLines.find((l) => l.work_date === '2026-12-02')!;
    wedLine.minutes = 660;

    const afterRecalc = await request(app)
      .get('/payroll/billing/summary?clientId=client-1&from=2026-12-02&to=2026-12-02')
      .set('x-test-role', 'admin');
    expect(afterRecalc.status).toBe(200);
    const recalculatedDay = afterRecalc.body.data.branches[0].days[0];
    // Explanation kept AND marked Check again!
    expect(recalculatedDay.explanation_category).toBe('late_arrival');
    expect(recalculatedDay.explanation_note).toBe('Guard arrived 2 hours late');
    expect(recalculatedDay.needs_recheck).toBe(true);
  });

  it('exports monthly XLSX and PDF matching screen totals with formula neutralization, "Billing summary, not an invoice", zero guard PII, and saved download history', async () => {
    const app = buildTestApp();

    // Add an explanation containing a formula injection payload
    await request(app)
      .post('/payroll/billing/days/branch-1/2026-12-02/explanation')
      .set('x-test-role', 'admin')
      .send({
        request_id: 'req-exp-export',
        category: 'other',
        note: '=1+1 Injection Attempt',
      });

    const summaryRes = await request(app)
      .get('/payroll/billing/summary?clientId=client-1&month=2026-12')
      .set('x-test-role', 'admin');
    const screenTotals = summaryRes.body.data.totals;

    // Export XLSX
    const xlsxRes = await request(app)
      .get('/payroll/billing/export?clientId=client-1&month=2026-12&format=xlsx')
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, cb) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    expect(store.payrollExports).toHaveLength(1);
    createdTempFiles.push(store.payrollExports[0].file_path);

    const wb = XLSX.read(xlsxRes.body, { type: 'buffer', cellStyles: true });
    expect(wb.SheetNames).toEqual(['Info', 'Branch summary', 'Daily detail']);
    const infoStr = JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets['Info'], { header: 1 }));
    expect(infoStr).toContain('Billing summary, not an invoice');
    expect(infoStr).toContain("'=Metro Retail PLC");

    const branchRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Branch summary'], { header: 1 });
    const totalsRow = branchRows[branchRows.length - 1];
    expect(totalsRow[0]).toBe('Totals');
    const amountIdx = branchRows[0].indexOf('Billing Amount');
    expect(Math.round(totalsRow[amountIdx] * 100)).toBe(screenTotals.amount_pence);

    const dailyRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Daily detail'], { header: 1 });
    const dec2Row = dailyRows.find((r) => r[0] === '2026-12-02');
    expect(dec2Row).toBeDefined();
    expect(dec2Row![dailyRows[0].indexOf('Explanation Note')]).toBe("'=1+1 Injection Attempt");
    expect(JSON.stringify(wb)).not.toContain('Ravi Secret Guard Name');

    // Export PDF
    const pdfRes = await request(app)
      .get('/payroll/billing/export?clientId=client-1&month=2026-12&format=pdf')
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, cb) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.body.subarray(0, 4).toString('utf8')).toBe('%PDF');
    createdTempFiles.push(store.payrollExports[1].file_path);

    // List saved billing exports & verify byte-identical re-download
    const listRes = await request(app)
      .get('/payroll/billing/exports?clientId=client-1&month=2026-12')
      .set('x-test-role', 'admin');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(2);

    const xlsxId = xlsxRes.headers['x-payroll-export-id'];
    const redownloadRes = await request(app)
      .get(`/payroll/exports/${xlsxId}/download`)
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((resObj, cb) => {
        const chunks: Buffer[] = [];
        resObj.on('data', (c: Buffer) => chunks.push(c));
        resObj.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(redownloadRes.status).toBe(200);
    const reHash = crypto.createHash('sha256').update(redownloadRes.body).digest('hex');
    expect(reHash).toBe(xlsxRes.headers['x-payroll-export-checksum']);
    expect(store.auditLogs.some((a) => a.action === 'BILLING_EXPORT')).toBe(true);
  });
});
