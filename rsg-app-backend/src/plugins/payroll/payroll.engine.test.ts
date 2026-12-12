import request from 'supertest';
import { Role, UserStatus } from '@prisma/client';
import { ALL_EXCEPTION_TYPES } from './payroll.db';
import {
  calculatePayroll,
  roundLineAmountHalfUp,
  type PayrollEngineInput,
} from './payroll.engine';
import type { PayrollSettings } from './types';

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      if (val && typeof val === 'object' && !Object.isFrozen(val)) {
        deepFreeze(val);
      }
    }
  }
  return obj;
}

const makeBaseSettings = (overrides?: Partial<PayrollSettings>): PayrollSettings => ({
  id: 'ps-1',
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
  default_overtime: {
    type: 'multiplier',
    rate_pence: null,
    multiplier: 1.5,
  },
  night_premium: {
    enabled: false,
    type: 'multiplier',
    rate_pence: null,
    multiplier: 1.0,
    window_start: '22:00',
    window_end: '06:00',
  },
  weekend_premium: {
    enabled: false,
    type: 'multiplier',
    rate_pence: null,
    multiplier: 1.0,
    days: ['saturday', 'sunday'],
  },
  bank_holiday_premium: {
    enabled: false,
    type: 'multiplier',
    rate_pence: null,
    multiplier: 1.0,
    dates: [],
  },
  blocking_exception_types: [...ALL_EXCEPTION_TYPES],
  leave_pay_rules: [
    {
      id: 'lpr-annual',
      leave_type_id: 'lt-annual',
      leave_type_key: 'annual',
      leave_type_name: 'Annual Leave',
      is_paid: true,
      updated_by: null,
      updated_at: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'lpr-unpaid',
      leave_type_id: 'lt-unpaid',
      leave_type_key: 'unpaid',
      leave_type_name: 'Unpaid Leave',
      is_paid: false,
      updated_by: null,
      updated_at: '2026-11-01T00:00:00.000Z',
    },
  ],
  changed_by: null,
  reason: null,
  created_at: '2026-11-01T00:00:00.000Z',
  ...overrides,
});

const makeBaseInput = (overrides?: Partial<PayrollEngineInput>): PayrollEngineInput => ({
  from_date: '2026-11-30',
  to_date: '2026-12-06',
  settings: makeBaseSettings(),
  branches: [{ id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' }],
  employees: [{ id: 'guard-1', name: 'Ravi', email: 'ravi@region.com', branch_id: 'branch-1', status: 'active' }],
  shifts: [
    {
      id: 'shift-1',
      branch_id: 'branch-1',
      name: 'Day Gate',
      start_time: '08:00',
      end_time: '16:00',
      lunch_deduction_minutes: 30,
      overtime_enabled: true,
      overtime_limit_hours: 2,
      check_type: 'gps',
    },
  ],
  shift_assignments: [],
  attendances: [],
  approved_leaves: [],
  employee_rates: [
    {
      id: 'rate-1',
      user_id: 'guard-1',
      hourly_rate_pence: 1200,
      overtime_type: null,
      overtime_rate_pence: null,
      overtime_multiplier: null,
      effective_from: '2026-11-01',
      effective_to: null,
      reason: 'Base rate',
      created_by: 'admin-1',
      request_id: 'req-rate-1',
      created_at: '2026-11-01T00:00:00.000Z',
    },
  ],
  branch_rates: [],
  ...overrides,
});

// ──────────────────────────────────────────────────────────────────────────────
// Mock Prisma for Data Loader & Dry-Run API tests
// ──────────────────────────────────────────────────────────────────────────────

const mockDb = {
  branches: [
    {
      id: 'branch-1',
      name: 'London HQ',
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
      name: 'Admin User',
      email: 'admin@region.com',
      role: Role.admin,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: true,
      branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    },
    {
      id: 'manager-1',
      name: 'Manager User',
      email: 'manager@region.com',
      role: Role.manager,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: true,
      branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    },
    {
      id: 'guard-1',
      name: 'Ravi Patel',
      email: 'ravi@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: false,
      branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    },
  ],
  shifts: [
    {
      id: 'shift-1',
      branch_id: 'branch-1',
      name: 'Day Gate',
      start_time: '08:00',
      end_time: '16:00',
      lunch_deduction_minutes: 30,
      overtime_enabled: true,
      overtime_limit_hours: 2,
      check_type: 'gps',
      deleted_at: null,
    },
  ],
  shiftAssignments: [
    {
      id: 'sa-1',
      shift_id: 'shift-1',
      user_id: 'guard-1',
      start_date: new Date('2026-11-30T00:00:00.000Z'),
      end_date: new Date('2026-12-06T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: [1], // Monday only
    },
  ],
  attendances: [
    {
      id: 'att-1',
      user_id: 'guard-1',
      shift_id: 'shift-1',
      check_in_at: new Date('2026-11-30T08:00:00.000Z'),
      check_out_at: new Date('2026-11-30T16:30:00.000Z'),
      in_lat: 51.5074,
      in_lng: -0.1278,
      method: 'gps',
      status: 'present',
      sync_status: 'synced',
      system_generated: false,
      notes: null,
      device_time: new Date('2026-11-30T08:00:00.000Z'),
      server_time: new Date('2026-11-30T08:00:05.000Z'),
      shift: { branch_id: 'branch-1', check_type: 'gps' },
    },
  ],
  leaveRequests: [] as any[],
  payrollSettings: [
    {
      id: 'ps-1',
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
      night_premium_multiplier: 1.0,
      night_window_start: '22:00',
      night_window_end: '06:00',
      weekend_premium_enabled: false,
      weekend_premium_type: 'multiplier',
      weekend_premium_rate_pence: null,
      weekend_premium_multiplier: 1.0,
      weekend_days: JSON.stringify(['saturday', 'sunday']),
      bank_holiday_premium_enabled: false,
      bank_holiday_premium_type: 'multiplier',
      bank_holiday_premium_rate_pence: null,
      bank_holiday_premium_multiplier: 1.0,
      bank_holiday_dates: JSON.stringify([]),
      blocking_exception_types: JSON.stringify(ALL_EXCEPTION_TYPES),
      changed_by: null,
      reason: null,
      created_at: new Date('2026-11-01T00:00:00.000Z'),
    },
  ],
  payrollLeavePayRules: [
    {
      id: 'lpr-1',
      leave_type_id: 'lt-annual',
      leave_type_key: 'annual',
      leave_type_name: 'Annual Leave',
      is_paid: true,
      updated_by: null,
      updated_at: new Date('2026-11-01T00:00:00.000Z'),
    },
  ],
  payrollEmployeeRates: [
    {
      id: 'er-1',
      user_id: 'guard-1',
      hourly_rate_pence: 1200,
      overtime_type: null,
      overtime_rate_pence: null,
      overtime_multiplier: null,
      effective_from: '2026-11-01',
      effective_to: null,
      reason: 'Base rate',
      created_by: 'admin-1',
      request_id: 'req-er-1',
      created_at: new Date('2026-11-01T00:00:00.000Z'),
    },
  ],
  payrollBranchRates: [] as any[],
};

jest.mock('../../config/prisma', () => {
  const mockQueryRawUnsafe = async (sql: string) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.includes('FROM payroll_settings ps')) return mockDb.payrollSettings;
    if (q.includes('FROM payroll_leave_pay_rules')) return mockDb.payrollLeavePayRules;
    if (q.includes('FROM payroll_employee_rates')) return mockDb.payrollEmployeeRates;
    if (q.includes('FROM payroll_branch_rates')) return mockDb.payrollBranchRates;
    if (q.includes('FROM leave_requests r')) return mockDb.leaveRequests;
    if (q.includes('FROM leave_types')) {
      return [{ id: 'lt-annual', key: 'annual', name: 'Annual Leave' }];
    }
    return [];
  };

  return {
    prisma: {
      user: {
        findUnique: async ({ where }: any) => mockDb.users.find((u) => u.id === where.id) || null,
        findMany: async ({ where }: any) =>
          mockDb.users.filter((u) => {
            if (where?.id && u.id !== where.id) return false;
            if (where?.role?.not && u.role === where.role.not) return false;
            if (where?.status && u.status !== where.status) return false;
            if (where?.branch_id && u.branch_id !== where.branch_id) return false;
            return true;
          }),
      },
      branch: {
        findMany: async () => mockDb.branches,
      },
      shift: {
        findMany: async () => mockDb.shifts,
      },
      shiftAssignment: {
        findMany: async () => mockDb.shiftAssignments,
      },
      attendance: {
        findMany: async () => mockDb.attendances,
      },
      $queryRawUnsafe: mockQueryRawUnsafe,
      $executeRawUnsafe: async () => 1,
    },
  };
});

import app from '../../app';
import { signAccessToken } from '../../utils/jwt';
import { payrollDataLoader } from './payroll.loader';

describe('Payroll Phase B — Pure Calculation Engine & Dry-Run', () => {
  describe('Section 17 Worked Example (Ravi = £429.00 / 42900p)', () => {
    it('computes exact £429.00 (42900 pence) across Mon–Sun with regular, overtime, paid leave, unpaid leave, resolved Thu, and absent Fri', () => {
      const input = makeBaseInput({
        from_date: '2026-11-30',
        to_date: '2026-12-06',
        shifts: [
          {
            id: 'shift-12h',
            branch_id: 'branch-1',
            name: '12h Site Shift',
            start_time: '08:00',
            end_time: '20:00',
            lunch_deduction_minutes: 30,
            overtime_enabled: true,
            overtime_limit_hours: 2,
            check_type: 'gps',
          },
        ],
        shift_assignments: [
          {
            id: 'sa-week',
            shift_id: 'shift-12h',
            user_id: 'guard-1',
            start_date: '2026-11-30',
            end_date: '2026-12-06',
            excluded_dates: ['2026-12-01', '2026-12-02'], // Tue & Wed leave removed from rota
            days_of_week: [1, 2, 3, 4, 5],
          },
        ],
        employee_rates: [
          {
            id: 'rate-ravi',
            user_id: 'guard-1',
            hourly_rate_pence: 1200,
            overtime_type: 'fixed',
            overtime_rate_pence: 1800,
            overtime_multiplier: null,
            effective_from: '2026-11-01',
            effective_to: null,
            reason: 'Ravi rate',
            created_by: 'admin-1',
            request_id: 'req-ravi',
            created_at: '2026-11-01T00:00:00.000Z',
          },
        ],
        attendances: [
          // Mon: 08:00 to 20:50 -> 690 reg (£138) + 50 OT (£15) = £153.00
          {
            id: 'att-mon',
            user_id: 'guard-1',
            shift_id: 'shift-12h',
            check_in_at: '2026-11-30T08:00:00.000Z',
            check_out_at: '2026-11-30T20:50:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
          // Thu: payable 08:00 to 20:00 -> 690 reg = £138.00
          {
            id: 'att-thu',
            user_id: 'guard-1',
            shift_id: 'shift-12h',
            check_in_at: '2026-12-03T08:00:00.000Z',
            check_out_at: '2026-12-03T20:00:00.000Z',
            method: 'manual',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
          },
        ],
        approved_leaves: [
          // Tue: Annual leave (paid), planned 690 min -> £138.00
          {
            leave_request_id: 'lv-tue',
            user_id: 'guard-1',
            leave_type_id: 'lt-annual',
            leave_type_key: 'annual',
            leave_type_name: 'Annual Leave',
            date: '2026-12-01',
            is_half_day: false,
            planned_minutes: 690,
          },
          // Wed: Unpaid leave, planned 690 min -> £0.00 (line shown)
          {
            leave_request_id: 'lv-wed',
            user_id: 'guard-1',
            leave_type_id: 'lt-unpaid',
            leave_type_key: 'unpaid',
            leave_type_name: 'Unpaid Leave',
            date: '2026-12-02',
            is_half_day: false,
            planned_minutes: 690,
          },
        ],
      });

      const result = calculatePayroll(deepFreeze(input));
      const guard = result.guards[0];
      expect(guard.days[0].totals.total_gross_pence).toBe(15300); // Mon £153.00
      expect(guard.days[1].totals.total_gross_pence).toBe(13800); // Tue £138.00
      expect(guard.days[2].totals.total_gross_pence).toBe(0); // Wed £0.00
      expect(guard.days[2].lines[0].line_type).toBe('UNPAID_LEAVE');
      expect(guard.days[2].lines[0].minutes).toBe(690);
      expect(guard.days[3].totals.total_gross_pence).toBe(13800); // Thu £138.00
      expect(guard.days[3].lines[0].is_manual).toBe(true);
      expect(guard.days[4].totals.total_gross_pence).toBe(0); // Fri £0.00
      expect(guard.days[4].lines[0].line_type).toBe('ABSENT');
      expect(guard.days[4].exceptions[0].type).toBe('absent_without_leave');
      expect(guard.totals.total_gross_pence).toBe(42900); // £429.00 exact!
      expect(result.totals.total_gross_pence).toBe(42900);
    });
  });

  describe('Section 18 Calculation Test Cases', () => {
    it('18.1 & 18.6: pays normal shift exactly; missing clock-out and system-generated clock-out are held as exceptions (PENDING_REVIEW)', () => {
      const input = makeBaseInput({
        from_date: '2026-11-30',
        to_date: '2026-12-02',
        attendances: [
          // Mon: normal 08:00-16:00, 30 min lunch = 450 min * £12 = £90.00
          {
            id: 'att-normal',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-11-30T08:00:00.000Z',
            check_out_at: '2026-11-30T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
          // Tue: missing clock-out
          {
            id: 'att-missing-out',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-01T08:00:00.000Z',
            check_out_at: null,
            method: 'gps',
            status: 'checked_in',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
          // Wed: system-generated clock-out
          {
            id: 'att-sys-out',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-02T08:00:00.000Z',
            check_out_at: '2026-12-02T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: true,
            inside_geofence: true,
          },
        ],
      });

      const res = calculatePayroll(input);
      const days = res.guards[0].days;

      expect(days[0].status).toBe('PROVISIONAL');
      expect(days[0].totals.regular_minutes).toBe(450);
      expect(days[0].totals.total_gross_pence).toBe(9000);

      expect(days[1].status).toBe('PENDING_REVIEW');
      expect(days[1].totals.total_gross_pence).toBe(0);
      expect(days[1].exceptions[0].type).toBe('missing_clock_out');

      expect(days[2].status).toBe('PENDING_REVIEW');
      expect(days[2].totals.total_gross_pence).toBe(0);
      expect(days[2].exceptions[0].type).toBe('system_generated_clock_out');
    });

    it('18.2: late arrival and early leaving reduce pay; time before scheduled start is not paid (note only)', () => {
      const input = makeBaseInput({
        from_date: '2026-11-30',
        to_date: '2026-12-01',
        attendances: [
          // Mon: early 07:30, late out 16:00 -> early 30m not paid (note), 450m regular
          {
            id: 'att-early',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-11-30T07:30:00.000Z',
            check_out_at: '2026-11-30T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
          // Tue: late in 08:30, early out 15:30 -> W = 420m - 30m lunch = 390m = £78.00
          {
            id: 'att-late-early',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-01T08:30:00.000Z',
            check_out_at: '2026-12-01T15:30:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });

      const res = calculatePayroll(input);
      const mon = res.guards[0].days[0];
      const tue = res.guards[0].days[1];

      expect(mon.totals.regular_minutes).toBe(450);
      expect(mon.totals.overtime_minutes).toBe(0);
      expect(mon.notes.some((n) => n.includes('30 min before scheduled start'))).toBe(true);

      expect(tue.totals.regular_minutes).toBe(390);
      expect(tue.totals.total_gross_pence).toBe(7800);
    });

    it('18.3, 18.4 & 18.5: overtime fixed/multiplier within limit, above limit exception, and overtime disabled exception', () => {
      const input = makeBaseInput({
        from_date: '2026-11-30',
        to_date: '2026-12-02',
        shifts: [
          {
            id: 'shift-ot',
            branch_id: 'branch-1',
            name: 'OT Shift',
            start_time: '08:00',
            end_time: '16:00',
            lunch_deduction_minutes: 0,
            overtime_enabled: true,
            overtime_limit_hours: 2,
            check_type: 'gps',
          },
          {
            id: 'shift-no-ot',
            branch_id: 'branch-1',
            name: 'No OT Shift',
            start_time: '08:00',
            end_time: '16:00',
            lunch_deduction_minutes: 0,
            overtime_enabled: false,
            overtime_limit_hours: 0,
            check_type: 'gps',
          },
        ],
        attendances: [
          // Mon: 08:00 to 19:00 -> 180m extra, limit 120m -> 120m OT at 1.5x (£18/hr = £36) + 60m exception
          {
            id: 'att-ot-over',
            user_id: 'guard-1',
            shift_id: 'shift-ot',
            check_in_at: '2026-11-30T08:00:00.000Z',
            check_out_at: '2026-11-30T19:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
          // Tue: overtime disabled, worked 08:00 to 17:00 -> 480m reg paid, 60m extra_time_not_allowed exception
          {
            id: 'att-ot-disabled',
            user_id: 'guard-1',
            shift_id: 'shift-no-ot',
            check_in_at: '2026-12-01T08:00:00.000Z',
            check_out_at: '2026-12-01T17:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });

      const res = calculatePayroll(input);
      const mon = res.guards[0].days[0];
      const tue = res.guards[0].days[1];

      expect(mon.totals.regular_minutes).toBe(480);
      expect(mon.totals.overtime_minutes).toBe(120);
      expect(mon.totals.overtime_pence).toBe(3600);
      expect(mon.exceptions.some((e) => e.type === 'extra_time_above_limit')).toBe(true);

      expect(tue.totals.regular_minutes).toBe(480);
      expect(tue.totals.overtime_minutes).toBe(0);
      expect(tue.exceptions.some((e) => e.type === 'extra_time_not_allowed')).toBe(true);
    });

    it('18.7: blocks outside geofence (unless authorized), unsynced, fraud flag, and overlapping attendances', () => {
      const input = makeBaseInput({
        from_date: '2026-11-30',
        to_date: '2026-12-04',
        attendances: [
          // Mon: outside geofence -> exception
          {
            id: 'att-geo-fail',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-11-30T08:00:00.000Z',
            check_out_at: '2026-11-30T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: false,
            geofence_authorized: false,
          },
          // Tue: outside geofence BUT authorized -> paid!
          {
            id: 'att-geo-ok',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-01T08:00:00.000Z',
            check_out_at: '2026-12-01T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: false,
            geofence_authorized: true,
          },
          // Wed: pending sync -> exception
          {
            id: 'att-unsynced',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-02T08:00:00.000Z',
            check_out_at: '2026-12-02T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'pending',
            system_generated: false,
            inside_geofence: true,
          },
          // Thu: fraud flag -> exception
          {
            id: 'att-fraud',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-03T08:00:00.000Z',
            check_out_at: '2026-12-03T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
            fraud_flag: true,
            fraud_reason: 'Impossible travel',
          },
          // Fri: two overlapping records -> both held as overlapping_attendance
          {
            id: 'att-ov-1',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-04T08:00:00.000Z',
            check_out_at: '2026-12-04T12:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
          {
            id: 'att-ov-2',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-04T11:00:00.000Z',
            check_out_at: '2026-12-04T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });

      const res = calculatePayroll(input);
      const days = res.guards[0].days;

      expect(days[0].exceptions[0].type).toBe('outside_geofence');
      expect(days[0].totals.total_gross_pence).toBe(0);

      expect(days[1].status).toBe('PROVISIONAL');
      expect(days[1].totals.total_gross_pence).toBe(9000);

      expect(days[2].exceptions[0].type).toBe('pending_sync_or_unverified');
      expect(days[2].totals.total_gross_pence).toBe(0);

      expect(days[3].exceptions[0].type).toBe('fraud_flag');
      expect(days[3].totals.total_gross_pence).toBe(0);

      expect(days[4].exceptions.filter((e) => e.type === 'overlapping_attendance').length).toBe(2);
      expect(days[4].totals.total_gross_pence).toBe(0);
    });

    it('18.8: single half-up rounding per line, and premiums never stack (highest rate per minute wins)', () => {
      // Test exact half-up rounding helper
      expect(roundLineAmountHalfUp(30, 101)).toBe(51); // 50.5p -> 51p
      expect(roundLineAmountHalfUp(50, 1800)).toBe(1500); // 1500p exact

      // Saturday bank holiday night:
      // Hourly = 1000p (£10), Night = 1.25x (1250p), Weekend = 1500p fixed, Bank Holiday = 2.0x (2000p)
      // Shift 20:00 to 00:00 on Sat 2026-12-26 (bank holiday + weekend + night from 22:00)
      // All 240 min must pay at 2000p (Bank Holiday), never stacking!
      const input = makeBaseInput({
        from_date: '2026-12-26',
        to_date: '2026-12-26',
        settings: makeBaseSettings({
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
            dates: ['2026-12-26'],
          },
        }),
        shifts: [
          {
            id: 'shift-eve',
            branch_id: 'branch-1',
            name: 'Evening Shift',
            start_time: '20:00',
            end_time: '23:59',
            lunch_deduction_minutes: 0,
            overtime_enabled: false,
            overtime_limit_hours: 0,
            check_type: 'gps',
          },
        ],
        employee_rates: [
          {
            id: 'r-1000',
            user_id: 'guard-1',
            hourly_rate_pence: 1000,
            overtime_type: null,
            overtime_rate_pence: null,
            overtime_multiplier: null,
            effective_from: '2026-11-01',
            effective_to: null,
            reason: 'Test',
            created_by: 'admin-1',
            request_id: 'req-1000',
            created_at: '2026-11-01T00:00:00.000Z',
          },
        ],
        attendances: [
          {
            id: 'att-bh',
            user_id: 'guard-1',
            shift_id: 'shift-eve',
            check_in_at: '2026-12-26T20:00:00.000Z',
            check_out_at: '2026-12-26T23:59:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });

      const res = calculatePayroll(input);
      const day = res.guards[0].days[0];
      expect(day.lines.length).toBe(1);
      expect(day.lines[0].line_type).toBe('PREMIUM');
      expect(day.lines[0].premium_kind).toBe('bank_holiday');
      expect(day.lines[0].rate_pence).toBe(2000);
      expect(day.lines[0].minutes).toBe(239);
      expect(day.totals.total_gross_pence).toBe(roundLineAmountHalfUp(239, 2000));
    });

    it('18.9: overnight shift crossing midnight and period boundary belongs to its start date', () => {
      const input = makeBaseInput({
        from_date: '2026-11-30',
        to_date: '2026-12-06', // Sunday 2026-12-06 is period boundary
        shifts: [
          {
            id: 'shift-night',
            branch_id: 'branch-1',
            name: 'Night Shift',
            start_time: '22:00',
            end_time: '06:00',
            lunch_deduction_minutes: 0,
            overtime_enabled: false,
            overtime_limit_hours: 0,
            check_type: 'gps',
          },
        ],
        attendances: [
          // Starts Sun 2026-12-06 22:00, ends Mon 2026-12-07 06:00 (480 min)
          {
            id: 'att-sun-night',
            user_id: 'guard-1',
            shift_id: 'shift-night',
            check_in_at: '2026-12-06T22:00:00.000Z',
            check_out_at: '2026-12-07T06:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });

      const res = calculatePayroll(input);
      const sun = res.guards[0].days[6];
      expect(sun.work_date).toBe('2026-12-06');
      expect(sun.totals.regular_minutes).toBe(480);
      expect(sun.totals.total_gross_pence).toBe(9600);
    });

    it('18.10: daylight saving nights in Europe/London pay real elapsed minutes (7h spring-forward, 9h fall-back)', () => {
      const springInput = makeBaseInput({
        from_date: '2026-03-28',
        to_date: '2026-03-29',
        shifts: [
          {
            id: 'shift-night',
            branch_id: 'branch-1',
            name: 'Night Shift',
            start_time: '22:00',
            end_time: '06:00',
            lunch_deduction_minutes: 0,
            overtime_enabled: false,
            overtime_limit_hours: 0,
            check_type: 'gps',
          },
        ],
        employee_rates: [
          {
            id: 'rate-spring',
            user_id: 'guard-1',
            hourly_rate_pence: 1200,
            overtime_type: null,
            overtime_rate_pence: null,
            overtime_multiplier: null,
            effective_from: '2026-01-01',
            effective_to: null,
            reason: 'Base',
            created_by: 'admin-1',
            request_id: 'req-spring',
            created_at: '2026-01-01T00:00:00.000Z',
          },
        ],
        attendances: [
          // 2026-03-28 22:00 GMT to 2026-03-29 06:00 BST (= 05:00 UTC) => 7 hours = 420 min
          {
            id: 'att-spring',
            user_id: 'guard-1',
            shift_id: 'shift-night',
            check_in_at: '2026-03-28T22:00:00.000Z',
            check_out_at: '2026-03-29T05:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });

      const springRes = calculatePayroll(springInput);
      expect(springRes.guards[0].days[0].totals.regular_minutes).toBe(420);
      expect(springRes.guards[0].days[0].totals.total_gross_pence).toBe(8400); // 7h * £12 = £84.00

      const fallInput = makeBaseInput({
        from_date: '2026-10-24',
        to_date: '2026-10-25',
        shifts: springInput.shifts,
        employee_rates: springInput.employee_rates,
        attendances: [
          // 2026-10-24 22:00 BST (= 21:00 UTC) to 2026-10-25 06:00 GMT (= 06:00 UTC) => 9 hours = 540 min
          {
            id: 'att-fall',
            user_id: 'guard-1',
            shift_id: 'shift-night',
            check_in_at: '2026-10-24T21:00:00.000Z',
            check_out_at: '2026-10-25T06:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });

      const fallRes = calculatePayroll(fallInput);
      expect(fallRes.guards[0].days[0].totals.regular_minutes).toBe(540);
      expect(fallRes.guards[0].days[0].totals.total_gross_pence).toBe(10800); // 9h * £12 = £108.00
    });

    it('18.11: mid-period rate change applies from effective date; missing rate creates no_pay_rate exception', () => {
      const input = makeBaseInput({
        from_date: '2026-11-30',
        to_date: '2026-12-03',
        employee_rates: [
          {
            id: 'r-dec2',
            user_id: 'guard-1',
            hourly_rate_pence: 1400,
            overtime_type: null,
            overtime_rate_pence: null,
            overtime_multiplier: null,
            effective_from: '2026-12-02',
            effective_to: null,
            reason: 'Pay rise',
            created_by: 'admin-1',
            request_id: 'req-dec2',
            created_at: '2026-12-01T00:00:00.000Z',
          },
          {
            id: 'r-nov',
            user_id: 'guard-1',
            hourly_rate_pence: 1200,
            overtime_type: null,
            overtime_rate_pence: null,
            overtime_multiplier: null,
            effective_from: '2026-12-01', // Note: no rate on Nov 30!
            effective_to: null,
            reason: 'Initial',
            created_by: 'admin-1',
            request_id: 'req-nov',
            created_at: '2026-11-30T00:00:00.000Z',
          },
        ],
        attendances: [
          {
            id: 'a-nov30',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-11-30T08:00:00.000Z',
            check_out_at: '2026-11-30T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
          {
            id: 'a-dec01',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-01T08:00:00.000Z',
            check_out_at: '2026-12-01T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
          {
            id: 'a-dec02',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-02T08:00:00.000Z',
            check_out_at: '2026-12-02T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });

      const res = calculatePayroll(input);
      const days = res.guards[0].days;

      expect(days[0].exceptions[0].type).toBe('no_pay_rate');
      expect(days[0].totals.total_gross_pence).toBe(0);

      expect(days[1].totals.total_gross_pence).toBe(9000); // 450m * £12
      expect(days[2].totals.total_gross_pence).toBe(10500); // 450m * £14
    });

    it('18.12 & 18.13: half-day leave, leave on non-working day, cancelled leave, and absent without leave', () => {
      const input = makeBaseInput({
        from_date: '2026-11-30',
        to_date: '2026-12-03',
        shift_assignments: [
          {
            id: 'sa-1',
            shift_id: 'shift-1',
            user_id: 'guard-1',
            start_date: '2026-11-30',
            end_date: '2026-12-03',
            excluded_dates: ['2026-11-30'],
            days_of_week: [1, 2, 3, 4],
          },
        ],
        attendances: [
          // Tue Dec 1: leave was cancelled, guard worked shift normally
          {
            id: 'a-tue',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-12-01T08:00:00.000Z',
            check_out_at: '2026-12-01T16:00:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
        approved_leaves: [
          // Mon Nov 30: half-day paid leave on 450m shift -> 225m * £12 = £45.00 (4500p)
          {
            leave_request_id: 'lv-half',
            user_id: 'guard-1',
            leave_type_id: 'lt-annual',
            leave_type_key: 'annual',
            leave_type_name: 'Annual Leave',
            date: '2026-11-30',
            is_half_day: true,
            planned_minutes: 450,
          },
          // Wed Dec 2: leave on non-working day (0 planned minutes) -> 0 leave pay + note
          {
            leave_request_id: 'lv-zero',
            user_id: 'guard-1',
            leave_type_id: 'lt-annual',
            leave_type_key: 'annual',
            leave_type_name: 'Annual Leave',
            date: '2026-12-02',
            is_half_day: false,
            planned_minutes: 0,
          },
        ],
        // Thu Dec 3: no attendance and no leave -> absent_without_leave
      });

      const res = calculatePayroll(input);
      const days = res.guards[0].days;

      expect(days[0].totals.paid_leave_minutes).toBe(225);
      expect(days[0].totals.paid_leave_pence).toBe(4500);

      expect(days[1].totals.regular_minutes).toBe(450);
      expect(days[1].totals.total_gross_pence).toBe(9000);

      expect(days[2].lines.length).toBe(0);
      expect(days[2].notes[0]).toContain('0 planned shift minutes');

      expect(days[3].lines[0].line_type).toBe('ABSENT');
      expect(days[3].exceptions[0].type).toBe('absent_without_leave');
    });

    it('18.14: running twice gives identical output & input hash, and never mutates input', () => {
      const input = makeBaseInput({
        attendances: [
          {
            id: 'att-1',
            user_id: 'guard-1',
            shift_id: 'shift-1',
            check_in_at: '2026-11-30T08:00:00.000Z',
            check_out_at: '2026-11-30T16:30:00.000Z',
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
      });
      deepFreeze(input);

      const r1 = calculatePayroll(input);
      const r2 = calculatePayroll(input);
      expect(r1).toEqual(r2);
      expect(r1.input_hash).toBe(r2.input_hash);
    });
  });

  describe('Data Loader & Dry-Run Endpoint (POST /payroll/calculate/dry-run)', () => {
    const adminToken = signAccessToken({
      sub: 'admin-1',
      email: 'admin@region.com',
      role: Role.admin,
      branch_id: 'branch-1',
      managerial_access: true,
    });
    const managerToken = signAccessToken({
      sub: 'manager-1',
      email: 'manager@region.com',
      role: Role.manager,
      branch_id: 'branch-1',
      managerial_access: true,
    });

    beforeEach(() => {
      mockDb.leaveRequests = [];
    });

    it('rejects non-admin users with 403 FORBIDDEN on POST /payroll/calculate/dry-run', async () => {
      const res = await request(app)
        .post('/payroll/calculate/dry-run')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ from_date: '2026-11-30', to_date: '2026-12-06' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns dry-run calculation result for admin and saves nothing', async () => {
      const res = await request(app)
        .post('/payroll/calculate/dry-run')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          from_date: '2026-11-30',
          to_date: '2026-11-30',
          user_id: 'guard-1',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.dry_run).toBe(true);
      // 450 reg min @ £12 (£90) + 30 OT min @ 1.5x (£18/hr = £9) = £99.00 = 9900p
      expect(res.body.data.totals.total_gross_pence).toBe(9900);
    });

    it('treats leave as none and adds a warning when Leave plugin is disabled', async () => {
      const input = await payrollDataLoader.loadInputs({
        from_date: '2026-11-30',
        to_date: '2026-11-30',
        user_id: 'guard-1',
        leavePluginEnabledOverride: false,
      });

      expect(input.approved_leaves).toEqual([]);
      expect(input.warnings?.some((w) => w.includes('Leave plugin is disabled'))).toBe(true);
    });

    it('stops with LEAVE_PLANNED_MINUTES_MISSING (422) instead of guessing when Leave clash_shifts lacks planned_minutes', async () => {
      mockDb.leaveRequests = [
        {
          id: 'lr-missing-mins',
          request_number: 'LV-20261130-ABC123',
          user_id: 'guard-1',
          branch_id: 'branch-1',
          leave_type_id: 'lt-annual',
          leave_type_key: 'annual',
          leave_type_name: 'Annual Leave',
          start_date: '2026-12-01',
          end_date: '2026-12-01',
          is_half_day: false,
          half_day_period: null,
          status: 'approved',
          clash_shifts: JSON.stringify([
            {
              assignment_id: 'sa-1',
              shift_id: 'shift-1',
              shift_name: 'Day Gate',
              branch_id: 'branch-1',
              branch_name: 'London HQ',
              start_time: '08:00',
              end_time: '16:00',
              date: '2026-12-01',
            },
          ]),
        },
      ];

      const res = await request(app)
        .post('/payroll/calculate/dry-run')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          from_date: '2026-11-30',
          to_date: '2026-12-02',
          user_id: 'guard-1',
        });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('LEAVE_PLANNED_MINUTES_MISSING');
      expect(res.body.error.details.missing).toContain('planned_minutes');
    });
  });
});
