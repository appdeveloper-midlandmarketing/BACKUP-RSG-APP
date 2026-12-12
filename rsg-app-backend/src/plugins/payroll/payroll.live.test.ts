import request from 'supertest';
import express from 'express';
import { Role, UserStatus } from '@prisma/client';
import type { PayrollSettings, EmployeeRateCard, BranchRateOverride } from './types';

const mockState = {
  users: [
    {
      id: 'admin-live-1',
      name: 'Admin One',
      email: 'admin.live@region.com',
      role: Role.admin,
      status: UserStatus.active,
      branch_id: null,
      photo_url: null,
    },
    {
      id: 'manager-live-1',
      name: 'Manager One',
      email: 'manager.live@region.com',
      role: Role.manager,
      status: UserStatus.active,
      branch_id: 'branch-live-1',
      photo_url: null,
    },
    {
      id: 'guard-live-1',
      name: 'Alex Guard',
      email: 'alex.guard@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-live-1',
      photo_url: null,
    },
    {
      id: 'guard-live-2',
      name: 'Sam Other',
      email: 'sam.other@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-live-2',
      photo_url: null,
    },
    {
      id: 'guard-live-3',
      name: 'Priya Leave',
      email: 'priya@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-live-1',
      photo_url: null,
    },
    {
      id: 'guard-live-4',
      name: 'Ben LateShift',
      email: 'ben@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-live-1',
      photo_url: null,
    },
    {
      id: 'guard-live-5',
      name: 'NoShow Guard',
      email: 'noshow@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-live-1',
      photo_url: null,
    },
    {
      id: 'guard-live-6',
      name: 'Pending Guard',
      email: 'pending@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-live-1',
      photo_url: null,
    },
  ] as any[],
  branches: [
    {
      id: 'branch-live-1',
      name: 'London HQ',
      timezone: 'Europe/London',
      lat: 51.5074,
      lng: -0.1278,
      radius_m: 200,
      client_id: 'client-1',
      client: { id: 'client-1', name: 'Acme Retail' },
      deleted_at: null,
    },
    {
      id: 'branch-live-2',
      name: 'Manchester Depot',
      timezone: 'Europe/London',
      lat: 53.4808,
      lng: -2.2426,
      radius_m: 200,
      client_id: 'client-2',
      client: { id: 'client-2', name: 'Beta Logistics' },
      deleted_at: null,
    },
  ] as any[],
  shifts: [] as any[],
  shiftAssignments: [] as any[],
  attendances: [] as any[],
  dailyPayRows: [] as any[],
  employeeRateRows: [] as any[],
  branchRateRows: [] as any[],
  approvedLeaves: [] as any[],
  openExceptions: [] as any[],
  periods: [
    {
      id: 'period-live-1',
      start_date: '2026-12-07',
      end_date: '2026-12-13',
      status: 'OPEN',
    },
  ] as any[],
  generatedCalls: [] as any[],
  executeRawCalls: [] as string[],
};

const mockGetSettings = jest.fn();
const mockResolveRates = jest.fn();
const mockGenerateDailyPayForDate = jest.fn();
const mockListDailyPay = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(({ where }: any) =>
        Promise.resolve(mockState.users.find((u) => u.id === where.id) || null)
      ),
      findMany: jest.fn(() => Promise.resolve(mockState.users)),
    },
    branch: {
      findUnique: jest.fn(({ where }: any) =>
        Promise.resolve(mockState.branches.find((b) => b.id === where.id) || null)
      ),
      findMany: jest.fn(() => Promise.resolve(mockState.branches)),
    },
    shift: {
      findUnique: jest.fn(({ where }: any) =>
        Promise.resolve(mockState.shifts.find((s) => s.id === where.id) || null)
      ),
      findMany: jest.fn(() => Promise.resolve(mockState.shifts)),
    },
    shiftAssignment: {
      findMany: jest.fn(({ where }: any) => {
        let rows = [...mockState.shiftAssignments];
        if (where?.user_id?.in) {
          rows = rows.filter((a) => where.user_id.in.includes(a.user_id));
        } else if (typeof where?.user_id === 'string') {
          rows = rows.filter((a) => a.user_id === where.user_id);
        }
        return Promise.resolve(rows);
      }),
    },
    attendance: {
      findFirst: jest.fn(({ where }: any) => {
        const hit = mockState.attendances.find(
          (a) =>
            a.user_id === where.user_id &&
            a.status === 'checked_in' &&
            a.check_out_at === null
        );
        return Promise.resolve(hit || null);
      }),
      findMany: jest.fn(({ where }: any) => {
        if (where?.status === 'checked_in') {
          return Promise.resolve(
            mockState.attendances.filter(
              (a) => a.status === 'checked_in' && a.check_out_at === null
            )
          );
        }
        if (where?.check_out_at?.not === null) {
          const minUpdated = where?.updated_at?.gte ? new Date(where.updated_at.gte).getTime() : 0;
          return Promise.resolve(
            mockState.attendances.filter(
              (a) =>
                a.check_out_at !== null &&
                (!minUpdated || new Date(a.updated_at || a.check_out_at).getTime() >= minUpdated)
            )
          );
        }
        return Promise.resolve([...mockState.attendances]);
      }),
    },
    $queryRawUnsafe: jest.fn((sql: string, ...params: any[]) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('FROM payroll_daily_pay pdp') && normalized.includes('WHERE pdp.user_id = ?')) {
        const [userId, workDate] = params;
        const rows = mockState.dailyPayRows
          .filter((r) => r.user_id === userId && r.work_date === workDate)
          .map((r) => ({
            ...r,
            period_status:
              mockState.periods.find((p) => p.id === r.period_id)?.status || 'OPEN',
          }));
        return Promise.resolve(rows);
      }
      if (normalized.includes('FROM payroll_daily_pay pdp') && normalized.includes('WHERE pdp.work_date = ?')) {
        const [workDate] = params;
        return Promise.resolve(mockState.dailyPayRows.filter((r) => r.work_date === workDate));
      }
      if (normalized.includes('FROM payroll_employee_rates') && normalized.includes('WHERE user_id IN')) {
        return Promise.resolve(
          mockState.employeeRateRows.filter((r) => params.includes(r.user_id))
        );
      }
      if (normalized.includes('FROM payroll_employee_rates per') && normalized.includes('COUNT(DISTINCT')) {
        const uniq = new Set(mockState.employeeRateRows.map((r) => r.user_id));
        return Promise.resolve([{ cnt: uniq.size }]);
      }
      if (normalized.includes('FROM payroll_employee_rates per') && normalized.includes('JOIN users u')) {
        return Promise.resolve(mockState.employeeRateRows);
      }
      if (normalized.includes('FROM payroll_branch_rates')) {
        return Promise.resolve(mockState.branchRateRows);
      }
      if (normalized.includes('FROM payroll_periods') && normalized.includes('start_date <=')) {
        return Promise.resolve(mockState.periods);
      }
      if (normalized.includes('FROM leave_requests')) {
        return Promise.resolve(mockState.approvedLeaves);
      }
      if (normalized.includes('FROM payroll_exceptions')) {
        return Promise.resolve(mockState.openExceptions);
      }
      return Promise.resolve([]);
    }),
    $executeRawUnsafe: jest.fn((sql: string) => {
      mockState.executeRawCalls.push(sql);
      return Promise.resolve(0);
    }),
  },
}));

jest.mock('./payroll.service', () => ({
  payrollService: {
    getSettings: (...args: any[]) => mockGetSettings(...args),
    resolveRatesForDate: (...args: any[]) => mockResolveRates(...args),
  },
  getTodayInTimeZone: () => '2026-12-10',
}));

jest.mock('./payroll.phase-c.service', () => ({
  payrollPhaseCService: {
    generateDailyPayForDate: (...args: any[]) => mockGenerateDailyPayForDate(...args),
    listDailyPay: (...args: any[]) => mockListDailyPay(...args),
  },
}));

import { signAccessToken } from '../../utils/jwt';
import { payrollRouter } from './payroll.routes';
import {
  evaluateLiveShiftWithEngine,
  invalidateLivePayrollCache,
  payrollLiveService,
} from './payroll.live.service';
import { calculatePayroll } from './payroll.engine';
import { tickClosedAttendanceWatcher, resetPayrollCronForTest } from './payroll.cron';
import { emitPayrollEvent, subscribePayrollEvents, type PayrollRealtimeEvent } from './payroll.events';
import { registerPluginRoutes, plugins } from '../index';

function buildSettings(overrides?: Partial<PayrollSettings>): PayrollSettings {
  return {
    id: 'ps-test-1',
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
      enabled: true,
      type: 'fixed',
      rate_pence: 1500, // £15/hr
      multiplier: null,
      window_start: '22:00',
      window_end: '06:00',
    },
    weekend_premium: {
      enabled: true,
      type: 'fixed',
      rate_pence: 1600, // £16/hr
      multiplier: null,
      days: ['saturday', 'sunday'],
    },
    bank_holiday_premium: {
      enabled: true,
      type: 'fixed',
      rate_pence: 2400, // £24/hr
      multiplier: null,
      dates: ['2026-12-25'],
    },
    blocking_exception_types: [
      'missing_clock_out',
      'system_generated_clock_out',
      'no_pay_rate',
      'outside_geofence',
      'fraud_flag',
      'extra_time_above_limit',
      'extra_time_not_allowed',
      'absent_without_leave',
    ],
    leave_pay_rules: [],
    changed_by: 'admin-live-1',
    reason: null,
    created_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/payroll', payrollRouter);
  return app;
}

describe('Payroll Live Earnings, Daily Pay & Shift-Close Watcher', () => {
  const app = buildTestApp();
  const adminToken = signAccessToken({
    sub: 'admin-live-1',
    email: 'admin.live@region.com',
    role: Role.admin,
    managerial_access: true,
    branch_id: null,
  });
  const managerToken = signAccessToken({
    sub: 'manager-live-1',
    email: 'manager.live@region.com',
    role: Role.manager,
    managerial_access: true,
    branch_id: 'branch-live-1',
  });
  const guardToken = signAccessToken({
    sub: 'guard-live-1',
    email: 'alex.guard@region.com',
    role: Role.employee,
    managerial_access: false,
    branch_id: 'branch-live-1',
  });

  const baseShift = {
    id: 'shift-day-1',
    branch_id: 'branch-live-1',
    name: 'Day Security',
    start_time: '08:00',
    end_time: '16:00',
    lunch_deduction_minutes: 0,
    overtime_enabled: true,
    overtime_limit_hours: 2,
    check_type: 'gps',
  };

  const baseBranch = {
    id: 'branch-live-1',
    name: 'London HQ',
    timezone: 'Europe/London',
    client_id: 'client-1',
    client_name: 'Acme Retail',
  };

  const baseEmployee = {
    id: 'guard-live-1',
    name: 'Alex Guard',
    email: 'alex.guard@region.com',
    branch_id: 'branch-live-1',
    photo_url: null,
  };

  const baseRateCard: EmployeeRateCard = {
    id: 'rate-1',
    user_id: 'guard-live-1',
    hourly_rate_pence: 1200, // £12.00/hr
    overtime_type: 'fixed',
    overtime_rate_pence: 1800, // £18.00/hr
    overtime_multiplier: null,
    effective_from: '2026-12-01',
    effective_from_time: null,
    effective_to: null,
    reason: 'Standard hourly rate',
    created_by: 'admin-live-1',
    request_id: 'req-rate-1',
    created_at: '2026-12-01T00:00:00.000Z',
  };

  beforeEach(() => {
    mockState.shifts = [];
    mockState.shiftAssignments = [];
    mockState.attendances = [];
    mockState.dailyPayRows = [];
    mockState.employeeRateRows = [];
    mockState.branchRateRows = [];
    mockState.approvedLeaves = [];
    mockState.openExceptions = [];
    mockState.generatedCalls = [];
    mockState.executeRawCalls = [];
    invalidateLivePayrollCache();
    resetPayrollCronForTest();
    jest.clearAllMocks();

    mockGetSettings.mockResolvedValue(buildSettings());

    mockResolveRates.mockResolvedValue({
      work_date: '2026-12-10',
      user_id: 'guard-live-1',
      branch_id: 'branch-live-1',
      hourly_rate_pence: 1200,
      hourly_rate_source: 'employee_rate',
      overtime_type: 'fixed',
      overtime_rate_pence: 1800,
      overtime_multiplier: null,
      overtime_source: 'employee_override',
      missing_rate: false,
    });

    mockListDailyPay.mockImplementation(async (query: any) => ({
      date: query?.date || '2026-12-10',
      records: mockState.dailyPayRows
        .filter((r) => !query?.date || r.work_date === query.date)
        .map((r) => ({
          ...r,
          lines: typeof r.lines_json === 'string' ? JSON.parse(r.lines_json) : r.lines || [],
          notes: typeof r.notes_json === 'string' ? JSON.parse(r.notes_json) : r.notes || [],
          explanation:
            typeof r.explanation_json === 'string'
              ? JSON.parse(r.explanation_json)
              : r.explanation || [],
        })),
    }));

    mockGenerateDailyPayForDate.mockImplementation(async (input: any) => {
      // Idempotency check mirroring payrollPhaseCService
      if (input.requestId) {
        const hit = mockState.dailyPayRows.find(
          (r) => r.request_id === input.requestId && r.work_date === input.date
        );
        if (hit) {
          return {
            date: input.date,
            period: { id: 'period-live-1', status: 'OPEN' },
            records: [hit],
            idempotent_replay: true,
          };
        }
      }

      mockState.generatedCalls.push(input);
      // Upsert by (user_id, work_date) — never duplicates
      const existingIdx = mockState.dailyPayRows.findIndex(
        (r) => r.user_id === input.userId && r.work_date === input.date
      );
      const row = {
        id: existingIdx >= 0 ? mockState.dailyPayRows[existingIdx].id : `pdp-${input.userId}-${input.date}`,
        user_id: input.userId,
        user_name: 'Alex Guard',
        period_id: 'period-live-1',
        work_date: input.date,
        status: 'PROVISIONAL',
        regular_minutes: 480,
        overtime_minutes: 0,
        premium_minutes: 0,
        paid_leave_minutes: 0,
        unpaid_leave_minutes: 0,
        absent_minutes: 0,
        adjustment_minutes: 0,
        total_paid_minutes: 480,
        regular_pence: 9600,
        overtime_pence: 0,
        premium_pence: 0,
        paid_leave_pence: 0,
        adjustment_pence: 0,
        total_gross_pence: 9600,
        has_blocking_exception: 0,
        differs_from_calculation: false,
        last_calculated_gross_pence: null,
        generated_by: input.generatedBy,
        generated_by_name: input.generatedByName,
        generated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        request_id: input.requestId || null,
        lines_json: JSON.stringify([
          { line_type: 'REGULAR', minutes: 480, rate_pence: 1200, amount_pence: 9600 },
        ]),
        notes_json: JSON.stringify([]),
        explanation_json: JSON.stringify(['Regular hours: 480 min / 60 × £12.00 = £96.00.']),
      };
      if (existingIdx >= 0) {
        mockState.dailyPayRows[existingIdx] = row;
      } else {
        mockState.dailyPayRows.push(row);
      }
      return {
        date: input.date,
        period: { id: 'period-live-1', status: 'OPEN' },
        records: [row],
        idempotent_replay: false,
      };
    });
  });

  // ── 1. Live amount grows in BOTH HOURLY and EVERY_MINUTE modes ──────────────
  describe('1. Live calculation growth in HOURLY and EVERY_MINUTE modes', () => {
    const activeAtt = {
      id: 'att-grow-1',
      user_id: 'guard-live-1',
      shift_id: 'shift-day-1',
      branch_id: 'branch-live-1',
      check_in_at: '2026-12-10T08:00:00.000Z',
      check_out_at: null,
      method: 'gps',
      status: 'checked_in',
      sync_status: 'synced',
      system_generated: false,
      inside_geofence: true,
    };

    it('steps up per completed hour in HOURLY mode and reports next_update_at', () => {
      const settings = buildSettings({ live_update_mode: 'HOURLY' });

      // 45 minutes on duty -> 0 completed hours -> £0.00, next update at 09:00
      const at45m = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T08:45:00.000Z'),
        updateMode: 'HOURLY',
      });
      expect(at45m.earned_so_far_pence).toBe(0);
      expect(at45m.time_on_duty_seconds).toBe(45 * 60);
      expect(at45m.next_update_at).toBe('2026-12-10T09:00:00.000Z');
      expect(at45m.next_update_local_time).toBe('09:00');
      expect(at45m.state).toBe('EARNING');

      // 1h 20m on duty -> 1 completed hour -> £12.00 (1200p), next update at 10:00
      const at80m = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T09:20:00.000Z'),
        updateMode: 'HOURLY',
      });
      expect(at80m.earned_so_far_pence).toBe(1200);
      expect(at80m.next_update_at).toBe('2026-12-10T10:00:00.000Z');

      // 3h 05m on duty -> 3 completed hours -> £36.00 (3600p), next update at 12:00
      const at185m = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T11:05:00.000Z'),
        updateMode: 'HOURLY',
      });
      expect(at185m.earned_so_far_pence).toBe(3600);
      expect(at185m.next_update_at).toBe('2026-12-10T12:00:00.000Z');
    });

    it('grows minute-by-minute in EVERY_MINUTE mode', () => {
      const settings = buildSettings({ live_update_mode: 'EVERY_MINUTE' });

      // 30 minutes at £12/hr = £6.00 (600p)
      const at30m = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T08:30:15.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(at30m.earned_so_far_pence).toBe(600);
      expect(at30m.next_update_at).toBe('2026-12-10T08:31:00.000Z');

      // 31 minutes at £12/hr = £6.20 (620p)
      const at31m = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T08:31:05.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(at31m.earned_so_far_pence).toBe(620);
      expect(at31m.earned_so_far_pence).toBeGreaterThan(at30m.earned_so_far_pence);
    });
  });

  // ── 2. Overtime switch at scheduled end & stop at limit ─────────────────────
  describe('2. Normal -> Overtime rate switch and stop at overtime limit', () => {
    const activeAtt = {
      id: 'att-ot-1',
      user_id: 'guard-live-1',
      shift_id: 'shift-day-1',
      branch_id: 'branch-live-1',
      check_in_at: '2026-12-10T08:00:00.000Z',
      check_out_at: null,
      method: 'gps',
      status: 'checked_in',
      sync_status: 'synced',
      system_generated: false,
      inside_geofence: true,
    };

    it('switches from normal (£12) to overtime (£18) at 16:00 and stops at the 2h limit (18:00)', () => {
      const settings = buildSettings({ live_update_mode: 'EVERY_MINUTE' });

      // 15:30 -> normal rate (£12/hr)
      const beforeEnd = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T15:30:00.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(beforeEnd.current_rate_kind).toBe('normal');
      expect(beforeEnd.current_rate_pence).toBe(1200);
      expect(beforeEnd.earned_so_far_pence).toBe(9000); // 7.5h * £12 = £90
      expect(beforeEnd.state).toBe('EARNING');

      // 16:30 -> overtime rate (£18/hr), 8h regular (£96) + 0.5h OT (£9) = £105 (10500p)
      const duringOt = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T16:30:00.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(duringOt.current_rate_kind).toBe('overtime');
      expect(duringOt.current_rate_pence).toBe(1800);
      expect(duringOt.earned_so_far_pence).toBe(10500);
      expect(duringOt.state).toBe('EARNING');

      // 18:00 -> at 2h OT limit -> 8h * £12 (£96) + 2h * £18 (£36) = £132 (13200p), WAITING_FOR_CLOCK_OUT
      const atLimit = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T18:00:00.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(atLimit.earned_so_far_pence).toBe(13200);
      expect(atLimit.state).toBe('WAITING_FOR_CLOCK_OUT');
      expect(atLimit.next_update_at).toBeNull();

      // 19:30 (past 2h OT limit, no clock-out) -> still capped at £132 (13200p), WAITING_FOR_CLOCK_OUT
      const pastLimit = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T19:30:00.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(pastLimit.earned_so_far_pence).toBe(13200);
      expect(pastLimit.state).toBe('WAITING_FOR_CLOCK_OUT');
      expect(pastLimit.next_update_at).toBeNull();
    });

    it('transitions to WAITING_FOR_CLOCK_OUT at scheduled end when overtime is disabled', () => {
      const noOtShift = { ...baseShift, overtime_enabled: false, overtime_limit_hours: 0 };
      const pastEnd = evaluateLiveShiftWithEngine({
        attendance: activeAtt,
        employee: baseEmployee,
        branch: baseBranch,
        shift: noOtShift,
        shiftAssignments: [],
        settings: buildSettings({ live_update_mode: 'HOURLY' }),
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T16:45:00.000Z'),
        updateMode: 'HOURLY',
      });
      expect(pastEnd.state).toBe('WAITING_FOR_CLOCK_OUT');
      expect(pastEnd.next_update_at).toBeNull();
      expect(pastEnd.earned_so_far_pence).toBe(9600); // Capped at 8h * £12 = £96
    });
  });

  // ── 3. Night, Weekend, and Bank Holiday premium rate switches ───────────────
  describe('3. Night, weekend, and bank holiday switches (highest rate wins, no stacking)', () => {
    it('switches to night rate at 22:00 on a weekday evening shift', () => {
      const nightShift = {
        ...baseShift,
        id: 'shift-night-1',
        name: 'Night Security',
        start_time: '20:00',
        end_time: '04:00',
        overtime_enabled: false,
      };
      const att = {
        id: 'att-night-1',
        user_id: 'guard-live-1',
        shift_id: 'shift-night-1',
        branch_id: 'branch-live-1',
        check_in_at: '2026-12-10T20:00:00.000Z',
        check_out_at: null,
        method: 'gps',
        status: 'checked_in',
        sync_status: 'synced',
        system_generated: false,
        inside_geofence: true,
      };
      const settings = buildSettings({ live_update_mode: 'EVERY_MINUTE' });

      const at2100 = evaluateLiveShiftWithEngine({
        attendance: att,
        employee: baseEmployee,
        branch: baseBranch,
        shift: nightShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T21:00:00.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(at2100.current_rate_kind).toBe('normal');
      expect(at2100.current_rate_pence).toBe(1200);

      // At 23:00 (2h normal @ £12 + 1h night @ £15 = £39 / 3900p)
      const at2300 = evaluateLiveShiftWithEngine({
        attendance: att,
        employee: baseEmployee,
        branch: baseBranch,
        shift: nightShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-10T23:00:00.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(at2300.current_rate_kind).toBe('night');
      expect(at2300.current_rate_pence).toBe(1500);
      expect(at2300.earned_so_far_pence).toBe(3900);
    });

    it('uses weekend rate on Saturday and bank holiday rate on Christmas Day (highest wins)', () => {
      const settings = buildSettings({ live_update_mode: 'HOURLY' });

      // Saturday 2026-12-12 08:00 -> 10:00 (2h @ £16 weekend = £32 / 3200p)
      const sat = evaluateLiveShiftWithEngine({
        attendance: {
          id: 'att-sat-1',
          user_id: 'guard-live-1',
          shift_id: 'shift-day-1',
          branch_id: 'branch-live-1',
          check_in_at: '2026-12-12T08:00:00.000Z',
          check_out_at: null,
          method: 'gps',
          status: 'checked_in',
          sync_status: 'synced',
          system_generated: false,
          inside_geofence: true,
        },
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-12T10:00:00.000Z'),
        updateMode: 'HOURLY',
      });
      expect(sat.current_rate_kind).toBe('weekend');
      expect(sat.current_rate_pence).toBe(1600);
      expect(sat.earned_so_far_pence).toBe(3200);

      // Bank Holiday 2026-12-25 08:00 -> 10:00 (2h @ £24 bank holiday = £48 / 4800p)
      const bh = evaluateLiveShiftWithEngine({
        attendance: {
          id: 'att-bh-1',
          user_id: 'guard-live-1',
          shift_id: 'shift-day-1',
          branch_id: 'branch-live-1',
          check_in_at: '2026-12-25T08:00:00.000Z',
          check_out_at: null,
          method: 'gps',
          status: 'checked_in',
          sync_status: 'synced',
          system_generated: false,
          inside_geofence: true,
        },
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [baseRateCard],
        branchRates: [],
        asOf: new Date('2026-12-25T10:00:00.000Z'),
        updateMode: 'HOURLY',
      });
      expect(bh.current_rate_kind).toBe('bank_holiday');
      expect(bh.current_rate_pence).toBe(2400);
      expect(bh.earned_so_far_pence).toBe(4800);
    });
  });

  // ── 4. Live is NEVER saved or exported, & matches final within rounding ────
  describe('4. Never saved/exported & final day matches last live figure within rounding', () => {
    it('never executes any DB writes during live calculation and excludes live shift from persisted runs', async () => {
      mockState.employeeRateRows = [
        { ...baseRateCard, user_name: 'Alex Guard', user_email: 'alex.guard@region.com' },
      ];
      mockState.attendances = [
        {
          id: 'att-nosave-1',
          user_id: 'guard-live-1',
          shift_id: 'shift-day-1',
          status: 'checked_in',
          method: 'gps',
          sync_status: 'synced',
          system_generated: false,
          check_in_at: new Date('2026-12-10T08:00:00.000Z'),
          check_out_at: null,
          is_on_break: false,
          break_started_at: null,
          break_seconds: 0,
          user: mockState.users[2],
          shift: { ...baseShift, branch: mockState.branches[0] },
        },
      ];

      const live = await payrollLiveService.getAdminLivePayroll(undefined, {
        asOfOverride: new Date('2026-12-10T11:00:00.000Z'),
      });
      expect(live.rows).toHaveLength(1);
      expect(live.rows[0].earned_so_far_pence).toBe(3600); // 3h * £12 = £36
      expect(mockState.executeRawCalls).toHaveLength(0);
      expect(mockState.dailyPayRows).toHaveLength(0);

      // Running the real calculation engine on the same unclosed attendance yields 0p (not paid in runs/exports)
      const runOut = calculatePayroll({
        from_date: '2026-12-10',
        to_date: '2026-12-10',
        settings: buildSettings(),
        branches: [{ id: 'branch-live-1', name: 'London HQ', timezone: 'Europe/London' }],
        employees: [baseEmployee],
        shifts: [baseShift],
        shift_assignments: [],
        attendances: [
          {
            id: 'att-nosave-1',
            user_id: 'guard-live-1',
            shift_id: 'shift-day-1',
            branch_id: 'branch-live-1',
            check_in_at: '2026-12-10T08:00:00.000Z',
            check_out_at: null,
            method: 'gps',
            status: 'checked_in',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
        approved_leaves: [],
        employee_rates: [baseRateCard],
        branch_rates: [],
      });
      expect(runOut.totals.total_gross_pence).toBe(0);
      expect(runOut.guards[0].days[0].status).toBe('PENDING_REVIEW');
    });

    it('final calculated day amount is within 1p rounding difference of the last live figure', () => {
      // Rate £12.33/hr (1233p) with 30m lunch and 50m overtime at 1.5x -> test non-trivial rounding
      const oddRateCard: EmployeeRateCard = {
        ...baseRateCard,
        hourly_rate_pence: 1233,
        overtime_type: 'multiplier',
        overtime_rate_pence: null,
        overtime_multiplier: 1.5,
      };
      const shiftWithLunch = { ...baseShift, lunch_deduction_minutes: 30 };
      const settings = buildSettings({ live_update_mode: 'EVERY_MINUTE' });
      const clockOutIso = '2026-12-10T16:50:00.000Z';

      const lastLive = evaluateLiveShiftWithEngine({
        attendance: {
          id: 'att-round-1',
          user_id: 'guard-live-1',
          shift_id: 'shift-day-1',
          branch_id: 'branch-live-1',
          check_in_at: '2026-12-10T08:00:00.000Z',
          check_out_at: null,
          method: 'gps',
          status: 'checked_in',
          sync_status: 'synced',
          system_generated: false,
          inside_geofence: true,
        },
        employee: baseEmployee,
        branch: baseBranch,
        shift: shiftWithLunch,
        shiftAssignments: [],
        settings,
        employeeRates: [oddRateCard],
        branchRates: [],
        asOf: new Date(clockOutIso),
        updateMode: 'EVERY_MINUTE',
      });

      const finalOut = calculatePayroll({
        from_date: '2026-12-10',
        to_date: '2026-12-10',
        settings,
        branches: [{ id: 'branch-live-1', name: 'London HQ', timezone: 'Europe/London' }],
        employees: [baseEmployee],
        shifts: [shiftWithLunch],
        shift_assignments: [],
        attendances: [
          {
            id: 'att-round-1',
            user_id: 'guard-live-1',
            shift_id: 'shift-day-1',
            branch_id: 'branch-live-1',
            check_in_at: '2026-12-10T08:00:00.000Z',
            check_out_at: clockOutIso,
            method: 'gps',
            status: 'present',
            sync_status: 'synced',
            system_generated: false,
            inside_geofence: true,
          },
        ],
        approved_leaves: [],
        employee_rates: [oddRateCard],
        branch_rates: [],
      });

      const finalGross = finalOut.guards[0].days[0].totals.total_gross_pence;
      expect(Math.abs(finalGross - lastLive.earned_so_far_pence)).toBeLessThanOrEqual(1);
    });
  });

  // ── 5. Auto-generation on checkout & 1-minute watcher (idempotent + edits) ─
  describe('5. Shift-close final day generation, idempotency, and clock-out correction', () => {
    it('generates final day immediately on onAttendanceCompleted and twice creates no duplicates', async () => {
      const events: PayrollRealtimeEvent[] = [];
      const unsub = subscribePayrollEvents((evt) => events.push(evt));

      const event = {
        action: 'check_out' as const,
        attendanceId: 'att-close-1',
        userId: 'guard-live-1',
        branchId: 'branch-live-1',
        shiftId: 'shift-day-1',
        checkInAt: new Date('2026-12-10T08:00:00.000Z'),
        checkOutAt: new Date('2026-12-10T16:00:00.000Z'),
        systemGenerated: false,
      };

      await payrollLiveService.handleAttendanceCompleted(event);
      await payrollLiveService.handleAttendanceCompleted(event); // duplicate delivery
      unsub();

      expect(mockState.generatedCalls).toHaveLength(1);
      expect(mockState.dailyPayRows).toHaveLength(1);
      expect(events.some((e) => e.type === 'daily_pay_generated' && e.user_id === 'guard-live-1')).toBe(
        true
      );
    });

    it('1-minute watcher generates final day for newly closed attendance, avoids duplicates, and regenerates after clock-out edit', async () => {
      const closedAtt = {
        id: 'att-watch-1',
        user_id: 'guard-live-1',
        shift_id: 'shift-day-1',
        status: 'present',
        method: 'gps',
        sync_status: 'synced',
        system_generated: false,
        check_in_at: new Date('2026-12-10T08:00:00.000Z'),
        check_out_at: new Date('2026-12-10T16:00:00.000Z'),
        updated_at: new Date('2026-12-10T16:00:10.000Z'),
        shift: { ...baseShift, branch: mockState.branches[0] },
      };
      mockState.attendances = [closedAtt];

      // Tick 1 (within 1 minute of clock-out): generates final day
      const tick1 = await tickClosedAttendanceWatcher(new Date('2026-12-10T16:00:45.000Z'));
      expect(tick1.generated_count).toBe(1);
      expect(mockState.dailyPayRows).toHaveLength(1);

      // Tick 2 (unchanged): skips cleanly, zero duplicates
      const tick2 = await tickClosedAttendanceWatcher(new Date('2026-12-10T16:01:45.000Z'));
      expect(tick2.generated_count).toBe(0);
      expect(mockState.dailyPayRows).toHaveLength(1);

      // Later correction: admin fixes check_out_at to 17:00
      closedAtt.check_out_at = new Date('2026-12-10T17:00:00.000Z');
      closedAtt.updated_at = new Date('2026-12-10T17:05:00.000Z');
      mockState.dailyPayRows[0].updated_at = '2026-12-10T16:00:45.000Z';

      // Tick 3: detects changed clock-out and regenerates without duplicating rows
      const tick3 = await tickClosedAttendanceWatcher(new Date('2026-12-10T17:05:30.000Z'));
      expect(tick3.generated_count).toBe(1);
      expect(mockState.dailyPayRows).toHaveLength(1);
      expect(mockState.generatedCalls).toHaveLength(2);
    });
  });

  // ── 6. Rate card change reflected (effective date & time) + Guard API ──────
  describe('6. Rate change reflection & Admin/Guard agreement', () => {
    it('reflects mid-day rate change from its effective_from date and effective_from_time', () => {
      const settings = buildSettings({ live_update_mode: 'EVERY_MINUTE' });
      const oldRate: EmployeeRateCard = {
        ...baseRateCard,
        id: 'rate-old',
        hourly_rate_pence: 1200,
        effective_from: '2026-12-01',
        effective_from_time: null,
        created_at: '2026-12-01T00:00:00.000Z',
      };
      const newRate: EmployeeRateCard = {
        ...baseRateCard,
        id: 'rate-new',
        hourly_rate_pence: 1500, // £15/hr starting at 10:00 on 2026-12-10
        effective_from: '2026-12-10',
        effective_from_time: '10:00',
        created_at: '2026-12-10T09:00:00.000Z',
      };
      const att = {
        id: 'att-rc-1',
        user_id: 'guard-live-1',
        shift_id: 'shift-day-1',
        branch_id: 'branch-live-1',
        check_in_at: '2026-12-10T08:00:00.000Z',
        check_out_at: null,
        method: 'gps',
        status: 'checked_in',
        sync_status: 'synced',
        system_generated: false,
        inside_geofence: true,
      };

      // At 09:30 (before 10:00 effective time): uses £12/hr -> 1.5h * £12 = £18 (1800p)
      const beforeChange = evaluateLiveShiftWithEngine({
        attendance: att,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [newRate, oldRate],
        branchRates: [],
        asOf: new Date('2026-12-10T09:30:00.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(beforeChange.current_rate_pence).toBe(1200);
      expect(beforeChange.earned_so_far_pence).toBe(1800);

      // At 11:00 (after 10:00 effective time): 2h @ £12 (£24) + 1h @ £15 (£15) = £39 (3900p), current rate £15
      const afterChange = evaluateLiveShiftWithEngine({
        attendance: att,
        employee: baseEmployee,
        branch: baseBranch,
        shift: baseShift,
        shiftAssignments: [],
        settings,
        employeeRates: [newRate, oldRate],
        branchRates: [],
        asOf: new Date('2026-12-10T11:00:00.000Z'),
        updateMode: 'EVERY_MINUTE',
      });
      expect(afterChange.current_rate_pence).toBe(1500);
      expect(afterChange.earned_so_far_pence).toBe(3900);
    });

    it('returns identical live figures and hourly+overtime rates on Admin and Guard endpoints, and refreshes after rate_updated', async () => {
      mockGetSettings.mockResolvedValue(buildSettings({ live_update_mode: 'EVERY_MINUTE' }));
      const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000);
      mockState.employeeRateRows = [
        {
          ...baseRateCard,
          hourly_rate_pence: 1200,
          overtime_type: 'fixed',
          overtime_rate_pence: 1800,
          user_name: 'Alex Guard',
          user_email: 'alex.guard@region.com',
        },
      ];
      mockState.attendances = [
        {
          id: 'att-sync-1',
          user_id: 'guard-live-1',
          shift_id: null,
          status: 'checked_in',
          method: 'gps',
          sync_status: 'synced',
          system_generated: false,
          check_in_at: twoHoursAgo,
          check_out_at: null,
          is_on_break: false,
          break_started_at: null,
          break_seconds: 0,
          user: mockState.users[2],
          shift: null,
        },
      ];

      const [adminRes1, guardRes1] = await Promise.all([
        request(app).get('/payroll/live').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/payroll/me/live').set('Authorization', `Bearer ${guardToken}`),
      ]);

      expect(adminRes1.status).toBe(200);
      expect(guardRes1.status).toBe(200);
      expect(adminRes1.body.data.cached).toBe(false);
      expect(guardRes1.body.data.current_rate.hourly_rate_pence).toBe(1200);
      expect(guardRes1.body.data.current_rate.overtime_rate_pence).toBe(1800);
      expect(adminRes1.body.data.rows[0].earned_so_far_pence).toBe(
        guardRes1.body.data.active_shift.earned_so_far_pence
      );

      // Second call within 15s returns cached: true
      const cachedRes = await request(app)
        .get('/payroll/live')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(cachedRes.status).toBe(200);
      expect(cachedRes.body.data.cached).toBe(true);

      // Simulate admin saving a new rate card (£15/hr, £22.50 OT) & emitting rate_updated
      mockState.employeeRateRows = [
        {
          ...baseRateCard,
          id: 'rate-2',
          hourly_rate_pence: 1500,
          overtime_type: 'fixed',
          overtime_rate_pence: 2250,
          effective_from: '2026-12-10',
          created_at: new Date().toISOString(),
          user_name: 'Alex Guard',
          user_email: 'alex.guard@region.com',
        },
      ];
      emitPayrollEvent({ type: 'rate_updated', user_id: 'guard-live-1', work_date: '2026-12-10' });

      const [adminRes2, guardRes2] = await Promise.all([
        request(app).get('/payroll/live').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/payroll/me/live').set('Authorization', `Bearer ${guardToken}`),
      ]);
      expect(adminRes2.body.data.cached).toBe(false);
      expect(adminRes2.body.data.rows[0].hourly_rate_pence).toBe(1500);
      expect(adminRes2.body.data.rows[0].earned_so_far_pence).toBe(3000); // 2h * £15 = £30
      expect(guardRes2.body.data.current_rate.hourly_rate_pence).toBe(1500);
      expect(guardRes2.body.data.current_rate.overtime_rate_pence).toBe(2250);
      expect(guardRes2.body.data.active_shift.earned_so_far_pence).toBe(3000);
    });
  });

  // ── 7. GET /payroll/live client/branch filters & GET /payroll/daily statuses ─
  describe('7. /payroll/live filters & /payroll/daily?date= all 6 statuses', () => {
    it('filters /payroll/live by client_id and branch_id', async () => {
      const oneHourAgo = new Date(Date.now() - 3600 * 1000);
      mockState.employeeRateRows = [
        { ...baseRateCard, user_id: 'guard-live-1', user_name: 'Alex Guard', user_email: 'a@r.com' },
        { ...baseRateCard, id: 'rate-2', user_id: 'guard-live-2', user_name: 'Sam Other', user_email: 's@r.com' },
      ];
      mockState.attendances = [
        {
          id: 'att-b1',
          user_id: 'guard-live-1',
          shift_id: 'shift-day-1',
          status: 'checked_in',
          method: 'gps',
          sync_status: 'synced',
          system_generated: false,
          check_in_at: oneHourAgo,
          check_out_at: null,
          user: mockState.users[2],
          shift: { ...baseShift, branch: mockState.branches[0] },
        },
        {
          id: 'att-b2',
          user_id: 'guard-live-2',
          shift_id: 'shift-day-2',
          status: 'checked_in',
          method: 'gps',
          sync_status: 'synced',
          system_generated: false,
          check_in_at: oneHourAgo,
          check_out_at: null,
          user: mockState.users[3],
          shift: { ...baseShift, id: 'shift-day-2', branch_id: 'branch-live-2', branch: mockState.branches[1] },
        },
      ];

      const byClient = await request(app)
        .get('/payroll/live?client_id=client-2')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(byClient.status).toBe(200);
      expect(byClient.body.data.rows).toHaveLength(1);
      expect(byClient.body.data.rows[0].user_id).toBe('guard-live-2');
      expect(byClient.body.data.rows[0].client_name).toBe('Beta Logistics');

      const byBranch = await request(app)
        .get('/payroll/live?branch_id=branch-live-1')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(byBranch.status).toBe(200);
      expect(byBranch.body.data.rows).toHaveLength(1);
      expect(byBranch.body.data.rows[0].user_id).toBe('guard-live-1');
    });

    it('returns LIVE, FINAL, PENDING_REVIEW, NOT_STARTED, ON_LEAVE, and ABSENT on GET /payroll/daily?date=', async () => {
      const workDate = '2026-12-10';
      const asOf = new Date('2026-12-10T10:30:00.000Z');
      const earlyShift = { ...baseShift, id: 'shift-early', start_time: '06:00', end_time: '09:00', branch: mockState.branches[0] };
      const dayShift = { ...baseShift, id: 'shift-day-1', start_time: '08:00', end_time: '16:00', branch: mockState.branches[0] };
      const lateShift = { ...baseShift, id: 'shift-late', name: 'Evening', start_time: '18:00', end_time: '23:00', branch: mockState.branches[0] };

      mockState.employeeRateRows = [
        { ...baseRateCard, user_id: 'guard-live-1' },
        { ...baseRateCard, id: 'r2', user_id: 'guard-live-2' },
        { ...baseRateCard, id: 'r3', user_id: 'guard-live-3' },
        { ...baseRateCard, id: 'r4', user_id: 'guard-live-4' },
        { ...baseRateCard, id: 'r5', user_id: 'guard-live-5' },
        { ...baseRateCard, id: 'r6', user_id: 'guard-live-6' },
      ];

      mockState.shiftAssignments = [
        { id: 'sa-1', shift_id: 'shift-day-1', user_id: 'guard-live-1', start_date: new Date('2026-12-01'), end_date: null, excluded_dates: [], days_of_week: null, user: mockState.users[2], shift: dayShift },
        { id: 'sa-2', shift_id: 'shift-early', user_id: 'guard-live-2', start_date: new Date('2026-12-01'), end_date: null, excluded_dates: [], days_of_week: null, user: mockState.users[3], shift: earlyShift },
        { id: 'sa-4', shift_id: 'shift-late', user_id: 'guard-live-4', start_date: new Date('2026-12-01'), end_date: null, excluded_dates: [], days_of_week: null, user: mockState.users[5], shift: lateShift },
        { id: 'sa-5', shift_id: 'shift-early', user_id: 'guard-live-5', start_date: new Date('2026-12-01'), end_date: null, excluded_dates: [], days_of_week: null, user: mockState.users[6], shift: earlyShift },
        { id: 'sa-6', shift_id: 'shift-early', user_id: 'guard-live-6', start_date: new Date('2026-12-01'), end_date: null, excluded_dates: [], days_of_week: null, user: mockState.users[7], shift: earlyShift },
      ];

      // guard-1 LIVE, guard-2 FINAL, guard-6 PENDING_REVIEW (system_generated)
      mockState.attendances = [
        {
          id: 'att-g1',
          user_id: 'guard-live-1',
          shift_id: 'shift-day-1',
          status: 'checked_in',
          method: 'gps',
          sync_status: 'synced',
          system_generated: false,
          check_in_at: new Date('2026-12-10T08:00:00.000Z'),
          check_out_at: null,
          user: mockState.users[2],
          shift: dayShift,
        },
        {
          id: 'att-g2',
          user_id: 'guard-live-2',
          shift_id: 'shift-early',
          status: 'present',
          method: 'gps',
          sync_status: 'synced',
          system_generated: false,
          check_in_at: new Date('2026-12-10T06:00:00.000Z'),
          check_out_at: new Date('2026-12-10T09:00:00.000Z'),
          user: mockState.users[3],
          shift: earlyShift,
        },
        {
          id: 'att-g6',
          user_id: 'guard-live-6',
          shift_id: 'shift-early',
          status: 'present',
          method: 'gps',
          sync_status: 'synced',
          system_generated: true,
          check_in_at: new Date('2026-12-10T06:00:00.000Z'),
          check_out_at: new Date('2026-12-10T09:00:00.000Z'),
          user: mockState.users[7],
          shift: earlyShift,
        },
      ];

      // guard-2 has persisted PROVISIONAL daily pay
      mockState.dailyPayRows = [
        {
          id: 'pdp-g2',
          user_id: 'guard-live-2',
          user_name: 'Sam Other',
          period_id: 'period-live-1',
          work_date: workDate,
          status: 'PROVISIONAL',
          regular_minutes: 180,
          overtime_minutes: 0,
          premium_minutes: 0,
          paid_leave_minutes: 0,
          unpaid_leave_minutes: 0,
          absent_minutes: 0,
          adjustment_minutes: 0,
          total_paid_minutes: 180,
          regular_pence: 3600,
          overtime_pence: 0,
          premium_pence: 0,
          paid_leave_pence: 0,
          adjustment_pence: 0,
          total_gross_pence: 3600,
          lines_json: JSON.stringify([{ line_type: 'REGULAR', minutes: 180, rate_pence: 1200, amount_pence: 3600 }]),
          notes_json: JSON.stringify([]),
          explanation_json: JSON.stringify(['Regular hours: 180 min / 60 × £12.00 = £36.00.']),
          differs_from_calculation: false,
          last_calculated_gross_pence: null,
          generated_at: '2026-12-10T09:00:05.000Z',
          generated_by: 'shift_checkout',
          generated_by_name: 'Shift Completion',
          request_id: 'req-g2',
          created_at: '2026-12-10T09:00:05.000Z',
          updated_at: '2026-12-10T09:00:05.000Z',
        },
      ];

      // guard-3 is ON_LEAVE
      mockState.approvedLeaves = [
        {
          id: 'lv-g3',
          user_id: 'guard-live-3',
          user_name: 'Priya Leave',
          user_email: 'priya@region.com',
          user_photo_url: null,
          user_branch_id: 'branch-live-1',
          leave_type_id: 'lt-annual',
          leave_type_key: 'annual',
          leave_type_name: 'Annual Leave',
          is_half_day: false,
          planned_minutes: 480,
        },
      ];

      const overview = await payrollLiveService.getDailyPayOverview(
        { date: workDate },
        { asOfOverride: asOf }
      );

      const statusByUser = new Map(overview.rows.map((r) => [r.user_id, r.status]));
      expect(statusByUser.get('guard-live-1')).toBe('LIVE');
      expect(statusByUser.get('guard-live-2')).toBe('FINAL');
      expect(statusByUser.get('guard-live-3')).toBe('ON_LEAVE');
      expect(statusByUser.get('guard-live-4')).toBe('NOT_STARTED');
      expect(statusByUser.get('guard-live-5')).toBe('ABSENT');
      expect(statusByUser.get('guard-live-6')).toBe('PENDING_REVIEW');

      expect(overview.summary.guards_earning_now).toBe(1);
      expect(overview.summary.completed_shifts).toBe(1);
      expect(overview.summary.pending_review).toBe(1);
      expect(overview.summary.not_started).toBe(1);
      expect(overview.summary.on_leave).toBe(1);
      expect(overview.summary.absent).toBe(1);
      // Earned today = 2400 (2 completed hours @ £12) + 3600 (FINAL) = 6000p
      expect(overview.summary.earned_today_pence).toBe(6000);
    });
  });

  // ── 8. RBAC (403 for non-admins) & Plugin Off Switch ───────────────────────
  describe('8. Admin-only RBAC (403 for others) & Plugin Off Switch', () => {
    it('returns 403 for guards and managers on GET /payroll/live and GET /payroll/daily', async () => {
      for (const token of [guardToken, managerToken]) {
        const liveRes = await request(app)
          .get('/payroll/live')
          .set('Authorization', `Bearer ${token}`);
        expect(liveRes.status).toBe(403);

        const dailyRes = await request(app)
          .get('/payroll/daily?date=2026-12-10')
          .set('Authorization', `Bearer ${token}`);
        expect(dailyRes.status).toBe(403);
      }
    });

    it('unmounts /payroll/live and /payroll/daily cleanly when payroll plugin is disabled', async () => {
      const payrollEntry = plugins.find((p) => p.name === 'payroll');
      expect(payrollEntry).toBeDefined();
      const prevEnabled = payrollEntry!.enabled;

      try {
        payrollEntry!.enabled = false;
        const offApp = express();
        offApp.use(express.json());
        offApp.get('/health', (_req, res) => res.json({ ok: true }));
        registerPluginRoutes(offApp);

        const health = await request(offApp).get('/health');
        expect(health.status).toBe(200);

        const liveRes = await request(offApp)
          .get('/payroll/live')
          .set('Authorization', `Bearer ${adminToken}`);
        expect(liveRes.status).toBe(404);

        const dailyRes = await request(offApp)
          .get('/payroll/daily?date=2026-12-10')
          .set('Authorization', `Bearer ${adminToken}`);
        expect(dailyRes.status).toBe(404);
      } finally {
        payrollEntry!.enabled = prevEnabled;
      }
    });
  });
});
