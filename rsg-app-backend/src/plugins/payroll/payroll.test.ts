import request from 'supertest';
import { Role, UserStatus } from '@prisma/client';

interface MockPayrollStore {
  clients: any[];
  branches: any[];
  shifts: any[];
  shiftAssignments: any[];
  users: any[];
  leaveTypes: any[];
  payrollSettings: any[];
  payrollEmployeeRates: any[];
  payrollBranchRates: any[];
  payrollLeavePayRules: any[];
  auditLogs: any[];
}

const store: MockPayrollStore = {
  clients: [
    { id: 'client-1', name: 'Acme Retail' },
    { id: 'client-2', name: 'Beta Logistics' },
  ],
  branches: [
    {
      id: 'branch-1',
      name: 'London HQ',
      client_id: 'client-1',
      client: { id: 'client-1', name: 'Acme Retail' },
      deleted_at: null,
      timezone: 'Europe/London',
    },
    {
      id: 'branch-2',
      name: 'Manchester Site',
      client_id: 'client-2',
      client: { id: 'client-2', name: 'Beta Logistics' },
      deleted_at: null,
      timezone: 'Europe/London',
    },
    {
      id: 'branch-3',
      name: 'Heathrow Gate',
      client_id: 'client-1',
      client: { id: 'client-1', name: 'Acme Retail' },
      deleted_at: null,
      timezone: 'Europe/London',
    },
    {
      id: 'branch-4',
      name: 'Leeds Depot',
      client_id: 'client-2',
      client: { id: 'client-2', name: 'Beta Logistics' },
      deleted_at: null,
      timezone: 'Europe/London',
    },
  ],
  shifts: [
    { id: 'shift-1', branch_id: 'branch-1', deleted_at: null },
    { id: 'shift-2', branch_id: 'branch-2', deleted_at: null },
    { id: 'shift-3', branch_id: 'branch-3', deleted_at: null },
    { id: 'shift-4', branch_id: 'branch-4', deleted_at: null },
  ],
  shiftAssignments: [
    // guard-1 currently works at branch-1 (Acme Retail) AND branch-2 (Beta Logistics)
    {
      id: 'sa-1',
      user_id: 'guard-1',
      shift_id: 'shift-1',
      start_date: new Date('2026-11-01T00:00:00.000Z'),
      end_date: null,
    },
    {
      id: 'sa-2',
      user_id: 'guard-1',
      shift_id: 'shift-2',
      start_date: new Date('2026-11-15T00:00:00.000Z'),
      end_date: null,
    },
    // guard-2 worked at branch-3 (Acme Retail) 15 days ago (ended 2026-11-18, within 30 days of 2026-12-03), not currently active
    {
      id: 'sa-3',
      user_id: 'guard-2',
      shift_id: 'shift-3',
      start_date: new Date('2026-11-01T00:00:00.000Z'),
      end_date: new Date('2026-11-18T00:00:00.000Z'),
    },
    // guard-2 worked at branch-4 (Beta Logistics) 45 days ago (ended 2026-10-19, outside 30-day window of 2026-12-03)
    {
      id: 'sa-4',
      user_id: 'guard-2',
      shift_id: 'shift-4',
      start_date: new Date('2026-10-01T00:00:00.000Z'),
      end_date: new Date('2026-10-19T00:00:00.000Z'),
    },
  ],
  users: [
    {
      id: 'admin-1',
      name: 'System Admin',
      email: 'admin@region.com',
      role: Role.admin,
      status: UserStatus.active,
      position: 'Director',
      branch_id: null,
      managerial_access: true,
      branch: null,
    },
    {
      id: 'manager-1',
      name: 'Sarah Connor',
      email: 'manager1@region.com',
      role: Role.manager,
      status: UserStatus.active,
      position: 'Operations Manager',
      branch_id: null,
      managerial_access: true,
      branch: null,
    },
    {
      id: 'guard-1',
      name: 'Ravi Patel',
      email: 'ravi@region.com',
      role: Role.employee,
      status: UserStatus.active,
      position: 'SIA Guard',
      branch_id: null,
      managerial_access: false,
      branch: null,
    },
    {
      id: 'guard-2',
      name: 'Alice Brown',
      email: 'alice@region.com',
      role: Role.employee,
      status: UserStatus.active,
      position: 'Control Room Operator',
      branch_id: null,
      managerial_access: false,
      branch: null,
    },
    {
      id: 'admin-suspended',
      name: 'Suspended Admin',
      email: 'suspended-admin@region.com',
      role: Role.admin,
      status: UserStatus.suspended,
      position: 'Former Admin',
      branch_id: null,
      managerial_access: true,
      branch: null,
    },
  ],
  leaveTypes: [
    { id: 'lt-annual', key: 'annual', name: 'Annual Leave', sort_order: 1 },
    { id: 'lt-casual', key: 'casual', name: 'Casual Leave', sort_order: 2 },
    { id: 'lt-medical', key: 'medical', name: 'Medical / Sick Leave', sort_order: 3 },
    { id: 'lt-unpaid', key: 'unpaid', name: 'Unpaid Leave', sort_order: 4 },
  ],
  payrollSettings: [],
  payrollEmployeeRates: [],
  payrollBranchRates: [],
  payrollLeavePayRules: [],
  auditLogs: [],
};

jest.mock('../../config/prisma', () => {
  const mockQueryRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('SELECT id FROM payroll_settings LIMIT 1')) {
      return store.payrollSettings.slice(0, 1).map((s) => ({ id: s.id }));
    }
    if (q.startsWith('SELECT id FROM payroll_leave_pay_rules LIMIT 1')) {
      return store.payrollLeavePayRules.slice(0, 1).map((r) => ({ id: r.id }));
    }
    if (q.startsWith('SELECT id, `key`, name FROM leave_types')) {
      return store.leaveTypes;
    }
    if (q.startsWith('SELECT * FROM payroll_leave_pay_rules ORDER BY')) {
      return [...store.payrollLeavePayRules].sort((a, b) =>
        a.leave_type_name.localeCompare(b.leave_type_name)
      );
    }
    if (q.startsWith('SELECT id FROM payroll_leave_pay_rules WHERE request_id = ?')) {
      return store.payrollLeavePayRules
        .filter((r) => r.request_id === params[0])
        .slice(0, 1)
        .map((r) => ({ id: r.id }));
    }
    if (q.startsWith('SELECT id FROM payroll_leave_pay_rules WHERE leave_type_id = ?')) {
      return store.payrollLeavePayRules
        .filter((r) => r.leave_type_id === params[0])
        .slice(0, 1)
        .map((r) => ({ id: r.id }));
    }
    if (q.includes('FROM payroll_settings ps') && q.includes('WHERE ps.request_id = ?')) {
      return store.payrollSettings
        .filter((s) => s.request_id === params[0])
        .slice(0, 1)
        .map((s) => {
          const u = s.changed_by ? store.users.find((x) => x.id === s.changed_by) : null;
          return { ...s, changed_by_name: u?.name || null };
        });
    }
    if (q.includes('FROM payroll_settings ps') && q.includes('ORDER BY ps.version DESC')) {
      return [...store.payrollSettings]
        .sort((a, b) => b.version - a.version)
        .slice(0, 1)
        .map((s) => {
          const u = s.changed_by ? store.users.find((x) => x.id === s.changed_by) : null;
          return { ...s, changed_by_name: u?.name || null };
        });
    }
    if (q.startsWith('SELECT COALESCE(MAX(version), 0) AS max_version FROM payroll_settings')) {
      const maxVersion = store.payrollSettings.reduce(
        (max, s) => Math.max(max, Number(s.version)),
        0
      );
      return [{ max_version: maxVersion }];
    }
    if (q.includes('FROM payroll_employee_rates per') && q.includes('WHERE per.request_id = ?')) {
      return store.payrollEmployeeRates
        .filter((r) => r.request_id === params[0])
        .slice(0, 1)
        .map((r) => {
          const u = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return { ...r, created_by_name: u?.name || null };
        });
    }
    if (q.includes('FROM payroll_employee_rates per') && q.includes('WHERE per.id = ?')) {
      return store.payrollEmployeeRates
        .filter((r) => r.id === params[0])
        .slice(0, 1)
        .map((r) => {
          const u = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return { ...r, created_by_name: u?.name || null };
        });
    }
    if (q.includes('FROM payroll_employee_rates per') && q.includes('WHERE per.user_id = ?')) {
      return store.payrollEmployeeRates
        .filter((r) => r.user_id === params[0])
        .sort((a, b) =>
          b.effective_from !== a.effective_from
            ? b.effective_from.localeCompare(a.effective_from)
            : new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        )
        .map((r) => {
          const u = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return { ...r, created_by_name: u?.name || null };
        });
    }
    if (q.includes('FROM payroll_employee_rates per')) {
      return [...store.payrollEmployeeRates]
        .sort((a, b) =>
          b.effective_from !== a.effective_from
            ? b.effective_from.localeCompare(a.effective_from)
            : new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        )
        .map((r) => {
          const u = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return { ...r, created_by_name: u?.name || null };
        });
    }
    if (q.startsWith('SELECT * FROM payroll_employee_rates WHERE user_id = ?')) {
      const [userId, d1, d2] = params;
      return store.payrollEmployeeRates
        .filter(
          (r) =>
            r.user_id === userId &&
            r.effective_from <= d1 &&
            (r.effective_to === null || r.effective_to >= d2)
        )
        .sort((a, b) =>
          b.effective_from !== a.effective_from
            ? b.effective_from.localeCompare(a.effective_from)
            : new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
    }
    if (q.includes('FROM payroll_branch_rates pbr') && q.includes('WHERE pbr.request_id = ?')) {
      return store.payrollBranchRates
        .filter((r) => r.request_id === params[0])
        .slice(0, 1)
        .map((r) => {
          const b = store.branches.find((x) => x.id === r.branch_id);
          const tu = r.user_id ? store.users.find((x) => x.id === r.user_id) : null;
          const cu = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return {
            ...r,
            branch_name: b?.name || null,
            branch_client_name: b?.client?.name || null,
            user_name: tu?.name || null,
            created_by_name: cu?.name || null,
          };
        });
    }
    if (q.includes('FROM payroll_branch_rates pbr') && q.includes('WHERE pbr.id = ?')) {
      return store.payrollBranchRates
        .filter((r) => r.id === params[0])
        .slice(0, 1)
        .map((r) => {
          const b = store.branches.find((x) => x.id === r.branch_id);
          const tu = r.user_id ? store.users.find((x) => x.id === r.user_id) : null;
          const cu = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return {
            ...r,
            branch_name: b?.name || null,
            branch_client_name: b?.client?.name || null,
            user_name: tu?.name || null,
            created_by_name: cu?.name || null,
          };
        });
    }
    if (q.includes('FROM payroll_branch_rates pbr') && q.includes('WHERE pbr.user_id = ?')) {
      return store.payrollBranchRates
        .filter((r) => r.user_id === params[0])
        .map((r) => {
          const b = store.branches.find((x) => x.id === r.branch_id);
          const tu = r.user_id ? store.users.find((x) => x.id === r.user_id) : null;
          const cu = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return {
            ...r,
            branch_name: b?.name || null,
            branch_client_name: b?.client?.name || null,
            user_name: tu?.name || null,
            created_by_name: cu?.name || null,
          };
        });
    }
    if (q.includes('FROM payroll_branch_rates pbr') && q.includes('WHERE pbr.user_id IS NOT NULL')) {
      return store.payrollBranchRates
        .filter((r) => r.user_id !== null)
        .map((r) => {
          const b = store.branches.find((x) => x.id === r.branch_id);
          const cu = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return { ...r, branch_name: b?.name || null, created_by_name: cu?.name || null };
        });
    }
    if (q.includes('FROM payroll_branch_rates pbr')) {
      let idx = 0;
      let branchId: string | undefined;
      let userId: string | undefined;
      if (q.includes('pbr.branch_id = ?')) branchId = params[idx++];
      if (q.includes('pbr.user_id = ?')) userId = params[idx++];
      return store.payrollBranchRates
        .filter((r) => (!branchId || r.branch_id === branchId) && (!userId || r.user_id === userId))
        .map((r) => {
          const b = store.branches.find((x) => x.id === r.branch_id);
          const tu = r.user_id ? store.users.find((x) => x.id === r.user_id) : null;
          const cu = r.created_by ? store.users.find((x) => x.id === r.created_by) : null;
          return {
            ...r,
            branch_name: b?.name || null,
            branch_client_name: b?.client?.name || null,
            user_name: tu?.name || null,
            created_by_name: cu?.name || null,
          };
        });
    }
    if (q.startsWith('SELECT * FROM payroll_branch_rates WHERE branch_id = ? AND user_id = ?')) {
      const [branchId, userId, d1, d2] = params;
      return store.payrollBranchRates
        .filter(
          (r) =>
            r.branch_id === branchId &&
            r.user_id === userId &&
            r.effective_from <= d1 &&
            (r.effective_to === null || r.effective_to >= d2)
        )
        .sort((a, b) =>
          b.effective_from !== a.effective_from
            ? b.effective_from.localeCompare(a.effective_from)
            : new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
    }
    if (q.startsWith('SELECT * FROM payroll_branch_rates WHERE branch_id = ? AND user_id IS NULL')) {
      const [branchId, d1, d2] = params;
      return store.payrollBranchRates
        .filter(
          (r) =>
            r.branch_id === branchId &&
            r.user_id === null &&
            r.effective_from <= d1 &&
            (r.effective_to === null || r.effective_to >= d2)
        )
        .sort((a, b) =>
          b.effective_from !== a.effective_from
            ? b.effective_from.localeCompare(a.effective_from)
            : new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
    }

    return [];
  };

  const mockExecuteRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const now = new Date(Date.now() + store.payrollEmployeeRates.length + store.payrollBranchRates.length);

    if (q.startsWith('INSERT INTO payroll_settings') && q.includes("'seed-payroll-settings-v1'")) {
      const [id, weekendDays, bankHolidayDates, blockingExceptions] = params;
      store.payrollSettings.push({
        id,
        version: 1,
        pay_frequency: 'weekly',
        week_start_day: 'monday',
        month_start_day: 1,
        timezone: 'Europe/London',
        currency: 'GBP',
        daily_pay_generation_time: '06:00',
        live_update_mode: 'HOURLY',
        query_reopen_days: 7,
        block_approval_with_open_queries: false,
        overtime_mode: 'after_scheduled_end',
        default_overtime_type: 'multiplier',
        default_overtime_rate_pence: null,
        default_overtime_multiplier: 1.5,
        night_premium_enabled: true,
        night_premium_type: 'multiplier',
        night_premium_rate_pence: null,
        night_premium_multiplier: 1.0,
        night_window_start: '22:00',
        night_window_end: '06:00',
        weekend_premium_enabled: true,
        weekend_premium_type: 'multiplier',
        weekend_premium_rate_pence: null,
        weekend_premium_multiplier: 1.0,
        weekend_days: weekendDays,
        bank_holiday_premium_enabled: true,
        bank_holiday_premium_type: 'multiplier',
        bank_holiday_premium_rate_pence: null,
        bank_holiday_premium_multiplier: 1.0,
        bank_holiday_dates: bankHolidayDates,
        blocking_exception_types: blockingExceptions,
        changed_by: null,
        reason: 'Initial default payroll settings',
        request_id: 'seed-payroll-settings-v1',
        created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_settings')) {
      const [
        id,
        version,
        pay_frequency,
        week_start_day,
        month_start_day,
        timezone,
        currency,
        daily_pay_generation_time,
        live_update_mode,
        query_reopen_days,
        block_approval_with_open_queries,
        overtime_mode,
        default_overtime_type,
        default_overtime_rate_pence,
        default_overtime_multiplier,
        night_premium_enabled,
        night_premium_type,
        night_premium_rate_pence,
        night_premium_multiplier,
        night_window_start,
        night_window_end,
        weekend_premium_enabled,
        weekend_premium_type,
        weekend_premium_rate_pence,
        weekend_premium_multiplier,
        weekend_days,
        bank_holiday_premium_enabled,
        bank_holiday_premium_type,
        bank_holiday_premium_rate_pence,
        bank_holiday_premium_multiplier,
        bank_holiday_dates,
        blocking_exception_types,
        changed_by,
        reason,
        request_id,
      ] = params;
      store.payrollSettings.push({
        id,
        version,
        pay_frequency,
        week_start_day,
        month_start_day,
        timezone,
        currency,
        daily_pay_generation_time,
        live_update_mode,
        query_reopen_days,
        block_approval_with_open_queries,
        overtime_mode,
        default_overtime_type,
        default_overtime_rate_pence,
        default_overtime_multiplier,
        night_premium_enabled,
        night_premium_type,
        night_premium_rate_pence,
        night_premium_multiplier,
        night_window_start,
        night_window_end,
        weekend_premium_enabled,
        weekend_premium_type,
        weekend_premium_rate_pence,
        weekend_premium_multiplier,
        weekend_days,
        bank_holiday_premium_enabled,
        bank_holiday_premium_type,
        bank_holiday_premium_rate_pence,
        bank_holiday_premium_multiplier,
        bank_holiday_dates,
        blocking_exception_types,
        changed_by,
        reason,
        request_id,
        created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_leave_pay_rules') || q.startsWith('INSERT IGNORE INTO payroll_leave_pay_rules')) {
      const [id, leave_type_id, leave_type_key, leave_type_name, is_paid] = params;
      const existing = store.payrollLeavePayRules.find((r) => r.leave_type_id === leave_type_id);
      if (existing) {
        existing.leave_type_key = leave_type_key;
        existing.leave_type_name = leave_type_name;
      } else {
        store.payrollLeavePayRules.push({
          id,
          leave_type_id,
          leave_type_key,
          leave_type_name,
          is_paid,
          updated_by: null,
          request_id: null,
          created_at: now,
          updated_at: now,
        });
      }
      return 1;
    }

    if (q.startsWith('UPDATE payroll_leave_pay_rules')) {
      const [is_paid, updated_by, request_id, leave_type_id] = params;
      const rule = store.payrollLeavePayRules.find((r) => r.leave_type_id === leave_type_id);
      if (rule) {
        rule.is_paid = is_paid;
        rule.updated_by = updated_by;
        rule.request_id = request_id;
        rule.updated_at = now;
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_employee_rates')) {
      const [
        id,
        user_id,
        hourly_rate_pence,
        overtime_type,
        overtime_rate_pence,
        overtime_multiplier,
        effective_from,
        effective_from_time,
        effective_to,
        reason,
        created_by,
        request_id,
      ] = params;
      store.payrollEmployeeRates.push({
        id,
        user_id,
        hourly_rate_pence,
        overtime_type,
        overtime_rate_pence,
        overtime_multiplier,
        effective_from,
        effective_from_time,
        effective_to,
        reason,
        created_by,
        request_id,
        created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_branch_rates')) {
      const [
        id,
        branch_id,
        user_id,
        hourly_rate_pence,
        overtime_type,
        overtime_rate_pence,
        overtime_multiplier,
        effective_from,
        effective_from_time,
        effective_to,
        reason,
        created_by,
        request_id,
      ] = params;
      store.payrollBranchRates.push({
        id,
        branch_id,
        user_id,
        hourly_rate_pence,
        overtime_type,
        overtime_rate_pence,
        overtime_multiplier,
        effective_from,
        effective_from_time,
        effective_to,
        reason,
        created_by,
        request_id,
        created_at: now,
      });
      return 1;
    }

    return 1;
  };

  return {
    prisma: {
      user: {
        findUnique: async ({ where }: any) => store.users.find((u) => u.id === where.id) || null,
        findMany: async ({ where }: any) =>
          store.users.filter((u) => {
            if (where?.branch_id && u.branch_id !== where.branch_id) return false;
            if (where?.OR) {
              const search = String(where.OR[0]?.name?.contains || '').toLowerCase();
              const match =
                u.name.toLowerCase().includes(search) ||
                u.email.toLowerCase().includes(search) ||
                (u.position && u.position.toLowerCase().includes(search));
              if (!match) return false;
            }
            return true;
          }),
      },
      branch: {
        findUnique: async ({ where }: any) => store.branches.find((b) => b.id === where.id) || null,
      },
      shiftAssignment: {
        findMany: async ({ where }: any) =>
          store.shiftAssignments
            .map((a) => {
              const s = store.shifts.find((sh) => sh.id === a.shift_id);
              const b = s ? store.branches.find((br) => br.id === s.branch_id) : null;
              return {
                ...a,
                shift: s ? { ...s, branch: b || null } : null,
              };
            })
            .filter((a) => {
              if (!a.shift || a.shift.deleted_at !== null) return false;
              const lte = where?.start_date?.lte;
              if (lte && a.start_date > lte) return false;
              const orCond = where?.OR;
              if (Array.isArray(orCond)) {
                const gte = orCond.find((c: any) => c.end_date?.gte)?.end_date?.gte;
                if (gte && a.end_date !== null && a.end_date < gte) return false;
              }
              return true;
            }),
      },
      auditLog: {
        create: async ({ data }: any) => {
          store.auditLogs.push(data);
          return data;
        },
      },
      $queryRawUnsafe: mockQueryRawUnsafe,
      $executeRawUnsafe: mockExecuteRawUnsafe,
    },
  };
});

import app from '../../app';
import { signAccessToken } from '../../utils/jwt';
import { initPayrollDb, resetPayrollDbInitForTest } from './payroll.db';
import { payrollService } from './payroll.service';
import { payrollPlugin } from './index';

describe('Payroll Plugin — Phase A (Settings, Rates & Rules)', () => {
  const adminToken = signAccessToken({
    sub: 'admin-1',
    email: 'admin@region.com',
    role: Role.admin,
    branch_id: 'branch-1',
    managerial_access: true,
  });

  const managerToken = signAccessToken({
    sub: 'manager-1',
    email: 'manager1@region.com',
    role: Role.manager,
    branch_id: 'branch-1',
    managerial_access: true,
  });

  const guardToken = signAccessToken({
    sub: 'guard-1',
    email: 'ravi@region.com',
    role: Role.employee,
    branch_id: 'branch-1',
    managerial_access: false,
  });

  const suspendedAdminToken = signAccessToken({
    sub: 'admin-suspended',
    email: 'suspended-admin@region.com',
    role: Role.admin,
    branch_id: 'branch-1',
    managerial_access: true,
  });

  beforeAll(async () => {
    resetPayrollDbInitForTest();
    await initPayrollDb();
  });

  describe('1. Access Control (Admin Only — 403 for others)', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/payroll/settings');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects suspended admin accounts with 403 ACCOUNT_SUSPENDED', async () => {
      const res = await request(app)
        .get('/payroll/settings')
        .set('Authorization', `Bearer ${suspendedAdminToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });

    it('returns 403 FORBIDDEN for guards and managers on all payroll endpoints', async () => {
      for (const token of [guardToken, managerToken]) {
        const g1 = await request(app).get('/payroll/settings').set('Authorization', `Bearer ${token}`);
        expect(g1.status).toBe(403);
        expect(g1.body.error.code).toBe('FORBIDDEN');

        const p1 = await request(app)
          .put('/payroll/settings')
          .set('Authorization', `Bearer ${token}`)
          .send({});
        expect(p1.status).toBe(403);

        const g2 = await request(app).get('/payroll/rates').set('Authorization', `Bearer ${token}`);
        expect(g2.status).toBe(403);

        const p2 = await request(app)
          .post('/payroll/rates')
          .set('Authorization', `Bearer ${token}`)
          .send({});
        expect(p2.status).toBe(403);

        const g3 = await request(app).get('/payroll/branch-rates').set('Authorization', `Bearer ${token}`);
        expect(g3.status).toBe(403);
      }
    });
  });

  describe('2. Settings & Leave Pay Rules', () => {
    it('returns seeded default settings (weekly Mon-Sun, Europe/London, GBP, 06:00, 7 days, leave pay defaults)', async () => {
      const res = await request(app)
        .get('/payroll/settings')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const data = res.body.data;
      expect(data.version).toBe(1);
      expect(data.pay_frequency).toBe('weekly');
      expect(data.week_start_day).toBe('monday');
      expect(data.timezone).toBe('Europe/London');
      expect(data.currency).toBe('GBP');
      expect(data.daily_pay_generation_time).toBe('06:00');
      expect(data.query_reopen_days).toBe(7);
      expect(data.block_approval_with_open_queries).toBe(false);
      expect(data.default_overtime).toEqual({
        type: 'multiplier',
        rate_pence: null,
        multiplier: 1.5,
      });
      expect(data.night_premium.window_start).toBe('22:00');
      expect(data.night_premium.window_end).toBe('06:00');
      expect(data.weekend_premium.days).toEqual(['saturday', 'sunday']);
      expect(data.bank_holiday_premium.dates).toEqual([]);

      const unpaidRule = data.leave_pay_rules.find((r: any) => r.leave_type_key === 'unpaid');
      const annualRule = data.leave_pay_rules.find((r: any) => r.leave_type_key === 'annual');
      expect(unpaidRule.is_paid).toBe(false);
      expect(annualRule.is_paid).toBe(true);
    });

    it('rejects PUT /payroll/settings without request_id or with floating-point pence or invalid dates', async () => {
      const missingReqId = await request(app)
        .put('/payroll/settings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          pay_frequency: 'weekly',
          default_overtime: { type: 'fixed', rate_pence: 1800 },
          night_premium: { enabled: true, type: 'multiplier', multiplier: 1.25, window_start: '22:00', window_end: '06:00' },
          weekend_premium: { enabled: true, type: 'multiplier', multiplier: 1.5, days: ['saturday', 'sunday'] },
          bank_holiday_premium: { enabled: true, type: 'multiplier', multiplier: 2.0, dates: [] },
        });
      expect(missingReqId.status).toBe(400);
      expect(missingReqId.body.error.code).toBe('VALIDATION_ERROR');

      const floatPence = await request(app)
        .put('/payroll/settings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-bad-float',
          default_overtime: { type: 'fixed', rate_pence: 18.5 },
          night_premium: { enabled: true, type: 'multiplier', multiplier: 1.25, window_start: '22:00', window_end: '06:00' },
          weekend_premium: { enabled: true, type: 'multiplier', multiplier: 1.5, days: ['saturday', 'sunday'] },
          bank_holiday_premium: { enabled: true, type: 'multiplier', multiplier: 2.0, dates: ['2026-02-30'] },
        });
      expect(floatPence.status).toBe(400);
      expect(floatPence.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('updates settings, enforces request_id idempotency, and writes an audit log entry', async () => {
      const auditCountBefore = store.auditLogs.length;
      const payload = {
        request_id: 'req-settings-update-001',
        pay_frequency: 'fortnightly',
        week_start_day: 'monday',
        month_start_day: 1,
        timezone: 'Europe/London',
        currency: 'GBP',
        daily_pay_generation_time: '05:30',
        query_reopen_days: 10,
        block_approval_with_open_queries: true,
        overtime_mode: 'after_scheduled_end',
        default_overtime: { type: 'fixed', rate_pence: 1800, multiplier: null },
        night_premium: {
          enabled: true,
          type: 'multiplier',
          rate_pence: null,
          multiplier: 1.25,
          window_start: '22:00',
          window_end: '06:00',
        },
        weekend_premium: {
          enabled: true,
          type: 'fixed',
          rate_pence: 1500,
          multiplier: null,
          days: ['saturday', 'sunday'],
        },
        bank_holiday_premium: {
          enabled: true,
          type: 'multiplier',
          rate_pence: null,
          multiplier: 2.0,
          dates: ['2026-12-26', '2026-12-25'],
        },
        blocking_exception_types: ['missing_clock_out', 'no_pay_rate'],
        leave_pay_rules: [
          { leave_type_id: 'lt-casual', is_paid: false },
          { leave_type_id: 'lt-annual', is_paid: true },
        ],
        reason: 'Winter configuration update',
      };

      const res1 = await request(app)
        .put('/payroll/settings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);

      expect(res1.status).toBe(200);
      expect(res1.body.data.version).toBe(2);
      expect(res1.body.data.pay_frequency).toBe('fortnightly');
      expect(res1.body.data.daily_pay_generation_time).toBe('05:30');
      expect(res1.body.data.query_reopen_days).toBe(10);
      expect(res1.body.data.block_approval_with_open_queries).toBe(true);
      expect(res1.body.data.default_overtime).toEqual({
        type: 'fixed',
        rate_pence: 1800,
        multiplier: null,
      });
      expect(res1.body.data.bank_holiday_premium.dates).toEqual(['2026-12-25', '2026-12-26']);
      expect(res1.body.data.leave_pay_rules.find((r: any) => r.leave_type_key === 'casual').is_paid).toBe(false);
      expect(store.auditLogs.length).toBe(auditCountBefore + 1);
      expect(store.auditLogs[store.auditLogs.length - 1].action).toBe('PAYROLL_SETTINGS_UPDATED');

      // Idempotent retry with same request_id
      const res2 = await request(app)
        .put('/payroll/settings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);

      expect(res2.status).toBe(200);
      expect(res2.body.data.version).toBe(2);
      expect(store.payrollSettings.length).toBe(2);
      expect(store.auditLogs.length).toBe(auditCountBefore + 1);
    });

    it('updates leave pay rules via PUT /payroll/leave-pay-rules with idempotency and audit log', async () => {
      const auditCountBefore = store.auditLogs.length;
      const res1 = await request(app)
        .put('/payroll/leave-pay-rules')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-leave-rules-001',
          rules: [{ leave_type_id: 'lt-casual', is_paid: true }],
        });

      expect(res1.status).toBe(200);
      expect(res1.body.data.find((r: any) => r.leave_type_key === 'casual').is_paid).toBe(true);
      expect(store.auditLogs.length).toBe(auditCountBefore + 1);

      // Idempotent replay
      const res2 = await request(app)
        .put('/payroll/leave-pay-rules')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-leave-rules-001',
          rules: [{ leave_type_id: 'lt-casual', is_paid: false }],
        });
      expect(res2.status).toBe(200);
      expect(res2.body.data.find((r: any) => r.leave_type_key === 'casual').is_paid).toBe(true);
      expect(store.auditLogs.length).toBe(auditCountBefore + 1);
    });
  });

  describe('3. Employee Rate Cards & Immutable History', () => {
    it('flags employees without an active rate card', async () => {
      const res = await request(app)
        .get('/payroll/rates?as_of=2026-12-03')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.missing_rate_count).toBeGreaterThanOrEqual(4);
      const ravi = res.body.data.employees.find((e: any) => e.user_id === 'guard-1');
      expect(ravi.has_rate).toBe(false);
      expect(ravi.current_rate).toBeNull();
    });

    it('creates a new employee rate card, enforces pence & reason & request_id, and never overwrites history', async () => {
      const badRes = await request(app)
        .post('/payroll/rates')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-bad-rate',
          user_id: 'guard-1',
          hourly_rate_pence: 1200,
          effective_from: '2026-11-01',
          reason: '',
        });
      expect(badRes.status).toBe(400);

      // First rate: £12.00/hr, fixed overtime £18.00/hr from 2026-11-01
      const create1 = await request(app)
        .post('/payroll/rates')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-ravi-rate-1',
          user_id: 'guard-1',
          hourly_rate_pence: 1200,
          overtime_type: 'fixed',
          overtime_rate_pence: 1800,
          effective_from: '2026-11-01',
          reason: 'Initial SIA rate',
        });
      expect(create1.status).toBe(201);
      expect(create1.body.data.hourly_rate_pence).toBe(1200);

      // Idempotent replay with same request_id
      const replay1 = await request(app)
        .post('/payroll/rates')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-ravi-rate-1',
          user_id: 'guard-1',
          hourly_rate_pence: 9999,
          effective_from: '2026-11-01',
          reason: 'Duplicate attempt',
        });
      expect(replay1.status).toBe(201);
      expect(replay1.body.data.id).toBe(create1.body.data.id);
      expect(replay1.body.data.hourly_rate_pence).toBe(1200);

      // Second rate: £13.50/hr from 2026-12-01 (mid-period / new effective date)
      const create2 = await request(app)
        .post('/payroll/rates')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-ravi-rate-2',
          user_id: 'guard-1',
          hourly_rate_pence: 1350,
          overtime_type: null,
          effective_from: '2026-12-01',
          reason: 'December pay rise',
        });
      expect(create2.status).toBe(201);

      // History view preserves both rows without overwriting old row
      const hist = await request(app)
        .get('/payroll/rates/guard-1/history?as_of=2026-12-03')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(hist.status).toBe(200);
      expect(hist.body.data.employee_rates.length).toBe(2);
      expect(hist.body.data.current_rate.hourly_rate_pence).toBe(1350);
      expect(hist.body.data.employee_rates[0].status).toBe('active');
      expect(hist.body.data.employee_rates[1].hourly_rate_pence).toBe(1200);
      expect(hist.body.data.employee_rates[1].status).toBe('superseded');
      expect(hist.body.data.employee_rates[1].computed_effective_to).toBe('2026-11-30');
    });
  });

  describe('4. Branch Overrides & Section 5 Rate Resolution', () => {
    it('creates branch-wide and employee+branch overrides and resolves rates accurately per date', async () => {
      // Branch-wide overtime override on branch-1: 1.75x from 2026-11-15
      const br1 = await request(app)
        .post('/payroll/branch-rates')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-branch-ot-1',
          branch_id: 'branch-1',
          user_id: null,
          hourly_rate_pence: null,
          overtime_type: 'multiplier',
          overtime_multiplier: 1.75,
          effective_from: '2026-11-15',
          reason: 'Branch-1 overtime uplift',
        });
      expect(br1.status).toBe(201);

      // Employee+branch hourly override for guard-1 at branch-2: £15.00/hr from 2026-12-02
      const br2 = await request(app)
        .post('/payroll/branch-rates')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          request_id: 'req-branch-emp-2',
          branch_id: 'branch-2',
          user_id: 'guard-1',
          hourly_rate_pence: 1500,
          overtime_type: null,
          effective_from: '2026-12-02',
          reason: 'Manchester cover uplift',
        });
      expect(br2.status).toBe(201);

      // List branch rates
      const listBr = await request(app)
        .get('/payroll/branch-rates?as_of=2026-12-03')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(listBr.status).toBe(200);
      expect(listBr.body.data.branch_rates.length).toBe(2);

      // 2026-11-20 at branch-1 -> old hourly £12.00 (1200p), employee fixed OT £18.00 (1800p)
      const rNov = await payrollService.resolveRatesForDate('guard-1', 'branch-1', '2026-11-20');
      expect(rNov.hourly_rate_pence).toBe(1200);
      expect(rNov.hourly_rate_source).toBe('employee_rate');
      expect(rNov.overtime_rate_pence).toBe(1800);
      expect(rNov.overtime_source).toBe('employee_override');

      // 2026-12-03 at branch-1 -> new hourly £13.50 (1350p), no emp OT override -> branch-1 1.75x = 2363p
      const rDecB1 = await payrollService.resolveRatesForDate('guard-1', 'branch-1', '2026-12-03');
      expect(rDecB1.hourly_rate_pence).toBe(1350);
      expect(rDecB1.overtime_source).toBe('branch_override');
      expect(rDecB1.overtime_rate_pence).toBe(Math.round((1350 * 1750) / 1000));

      // 2026-12-03 at branch-2 -> employee+branch hourly override £15.00 (1500p), global default OT fixed £18.00 (1800p)
      const rDecB2 = await payrollService.resolveRatesForDate('guard-1', 'branch-2', '2026-12-03');
      expect(rDecB2.hourly_rate_pence).toBe(1500);
      expect(rDecB2.hourly_rate_source).toBe('employee_branch_override');
      expect(rDecB2.overtime_source).toBe('global_default');
      expect(rDecB2.overtime_rate_pence).toBe(1800);

      // Guard without rate card -> missing_rate = true
      const rMissing = await payrollService.resolveRatesForDate('guard-2', 'branch-2', '2026-12-03');
      expect(rMissing.missing_rate).toBe(true);
      expect(rMissing.hourly_rate_pence).toBeNull();
      expect(rMissing.hourly_rate_source).toBe('none');
      expect(listBr.body.data.branch_rates[0].branch_client_name).toBeTruthy();
    });

    it('filters rate cards by branch via shift_assignments (currently or last 30 days) across two clients and shows current branches', async () => {
      // Unfiltered: Ravi shows both currently assigned branches across two clients; Alice shows no current branches
      const allRes = await request(app)
        .get('/payroll/rates?as_of=2026-12-03')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(allRes.status).toBe(200);

      const ravi = allRes.body.data.employees.find((e: any) => e.user_id === 'guard-1');
      expect(ravi.current_branches).toEqual([
        { id: 'branch-1', name: 'London HQ', client_name: 'Acme Retail' },
        { id: 'branch-2', name: 'Manchester Site', client_name: 'Beta Logistics' },
      ]);
      expect(ravi.branch_name).toBe('London HQ (Acme Retail), Manchester Site (Beta Logistics)');

      const alice = allRes.body.data.employees.find((e: any) => e.user_id === 'guard-2');
      expect(alice.current_branches).toEqual([]);
      expect(alice.branch_name).toBeNull();

      // Filter by branch-1 (Client 1): returns Ravi (currently assigned)
      const b1Res = await request(app)
        .get('/payroll/rates?as_of=2026-12-03&branch_id=branch-1')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(b1Res.status).toBe(200);
      expect(b1Res.body.data.employees.map((e: any) => e.user_id)).toEqual(['guard-1']);

      // Filter by branch-2 (Client 2): returns Ravi (currently assigned to both clients)
      const b2Res = await request(app)
        .get('/payroll/rates?as_of=2026-12-03&branch_id=branch-2')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(b2Res.status).toBe(200);
      expect(b2Res.body.data.employees.map((e: any) => e.user_id)).toEqual(['guard-1']);

      // Filter by branch-3 (Client 1, Heathrow Gate): Alice worked there 15 days ago (within last 30 days)
      const b3Res = await request(app)
        .get('/payroll/rates?as_of=2026-12-03&branch_id=branch-3')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(b3Res.status).toBe(200);
      expect(b3Res.body.data.employees.map((e: any) => e.user_id)).toEqual(['guard-2']);
      // Alice has no CURRENT branch on 2026-12-03, so current_branches is empty (table shows "-")
      expect(b3Res.body.data.employees[0].current_branches).toEqual([]);

      // Filter by branch-4 (Client 2, Leeds Depot): Alice's assignment ended 45 days ago -> excluded!
      const b4Res = await request(app)
        .get('/payroll/rates?as_of=2026-12-03&branch_id=branch-4')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(b4Res.status).toBe(200);
      expect(b4Res.body.data.employees).toEqual([]);
    });
  });

  describe('5. Plugin Isolation', () => {
    it('exports a valid BackendPlugin definition with name "payroll"', () => {
      expect(payrollPlugin.name).toBe('payroll');
      expect(payrollPlugin.enabled).toBe(true);
      expect(payrollPlugin.routes?.path).toBe('/payroll');
      expect(typeof payrollPlugin.initDb).toBe('function');
    });
  });
});
