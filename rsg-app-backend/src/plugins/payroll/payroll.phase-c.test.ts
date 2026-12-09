import express from 'express';
import request from 'supertest';
import { Role, UserStatus } from '@prisma/client';

/**
 * In-memory relational store mocking MySQL tables for Phase C end-to-end tests.
 */
interface PhaseCStore {
  branches: any[];
  users: any[];
  shifts: any[];
  shiftAssignments: any[];
  attendances: any[];
  leaveTypes: any[];
  leaveRequests: any[];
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
  auditLogs: any[];
}

const store: PhaseCStore = {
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
      name: 'System Admin',
      email: 'admin@region.com',
      role: Role.admin,
      status: UserStatus.active,
      branch_id: 'branch-1',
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
      id: 'guard-1',
      name: 'Ravi Patel',
      email: 'ravi@region.com',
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
    {
      id: 'shift-night',
      branch_id: 'branch-1',
      name: 'Night 22-06',
      start_time: '22:00',
      end_time: '06:00',
      lunch_deduction_minutes: 0,
      overtime_enabled: false,
      overtime_limit_hours: 0,
      check_type: 'qr',
      deleted_at: null,
    },
  ],
  shiftAssignments: [],
  attendances: [],
  leaveTypes: [
    { id: 'lt-annual', key: 'annual', name: 'Annual Leave', sort_order: 1 },
    { id: 'lt-unpaid', key: 'unpaid', name: 'Unpaid Leave', sort_order: 2 },
  ],
  leaveRequests: [],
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
  auditLogs: [],
};

const padDate = (d: unknown) =>
  d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);

jest.mock('../../config/prisma', () => {
  const mockQueryRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    // Settings
    if (q.startsWith('SELECT id FROM payroll_settings LIMIT 1')) {
      return store.payrollSettings.slice(0, 1).map((s) => ({ id: s.id }));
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

    // Leave pay rules
    if (q.startsWith('SELECT id, `key`, name FROM leave_types')) {
      return store.leaveTypes;
    }
    if (q.startsWith('SELECT id FROM payroll_leave_pay_rules LIMIT 1')) {
      return store.payrollLeavePayRules.slice(0, 1).map((r) => ({ id: r.id }));
    }
    if (q.startsWith('SELECT * FROM payroll_leave_pay_rules ORDER BY')) {
      return [...store.payrollLeavePayRules].sort((a, b) =>
        a.leave_type_name.localeCompare(b.leave_type_name)
      );
    }

    // Leave requests (from payrollDataLoader)
    if (q.includes('FROM leave_requests r')) {
      return [];
    }

    // Rates
    if (q.startsWith('SELECT * FROM payroll_employee_rates WHERE user_id IN')) {
      const userIds = params;
      return store.payrollEmployeeRates.filter((r) => userIds.includes(r.user_id));
    }
    if (q.startsWith('SELECT * FROM payroll_branch_rates')) {
      return [...store.payrollBranchRates];
    }

    // Periods
    if (q.startsWith('SELECT * FROM payroll_periods WHERE start_date <= ? AND end_date >= ?')) {
      const [d1, d2] = params;
      return store.payrollPeriods
        .filter((p) => p.start_date <= d1 && p.end_date >= d2)
        .sort((a, b) => b.start_date.localeCompare(a.start_date))
        .slice(0, 1);
    }
    if (q.startsWith('SELECT start_date FROM payroll_periods WHERE pay_frequency')) {
      return store.payrollPeriods
        .filter((p) => p.pay_frequency === 'fortnightly')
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
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
        .slice(0, 1);
    }
    if (q.startsWith('SELECT * FROM payroll_periods WHERE start_date = ? AND end_date = ?')) {
      const [s, e] = params;
      return store.payrollPeriods.filter((p) => p.start_date === s && p.end_date === e).slice(0, 1);
    }
    if (q.startsWith("SELECT * FROM payroll_periods WHERE start_date > ? AND status = 'OPEN'")) {
      const [afterEnd] = params;
      return store.payrollPeriods
        .filter((p) => p.start_date > afterEnd && p.status === 'OPEN')
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
        .slice(0, 1);
    }
    if (q.startsWith('SELECT * FROM payroll_periods WHERE id = ?')) {
      return store.payrollPeriods.filter((p) => p.id === params[0]).slice(0, 1);
    }
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_periods pp')) {
      let idx = 0;
      let status: string | undefined;
      let fromDate: string | undefined;
      let toDate: string | undefined;
      if (q.includes('pp.status = ?')) status = params[idx++];
      if (q.includes('pp.end_date >= ?')) fromDate = params[idx++];
      if (q.includes('pp.start_date <= ?')) toDate = params[idx++];
      const filtered = store.payrollPeriods.filter(
        (p) =>
          (!status || p.status === status) &&
          (!fromDate || p.end_date >= fromDate) &&
          (!toDate || p.start_date <= toDate)
      );
      return [{ cnt: filtered.length }];
    }
    if (q.startsWith('SELECT pp.* FROM payroll_periods pp')) {
      let idx = 0;
      let status: string | undefined;
      let fromDate: string | undefined;
      let toDate: string | undefined;
      if (q.includes('pp.status = ?')) status = params[idx++];
      if (q.includes('pp.end_date >= ?')) fromDate = params[idx++];
      if (q.includes('pp.start_date <= ?')) toDate = params[idx++];
      const limit = Number(params[idx++] ?? 20);
      const offset = Number(params[idx++] ?? 0);
      return store.payrollPeriods
        .filter(
          (p) =>
            (!status || p.status === status) &&
            (!fromDate || p.end_date >= fromDate) &&
            (!toDate || p.start_date <= toDate)
        )
        .sort((a, b) => b.start_date.localeCompare(a.start_date))
        .slice(offset, offset + limit);
    }

    // Runs
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.request_id = ?')) {
      return store.payrollRuns
        .filter((r) => r.request_id === params[0])
        .map((r) => ({
          ...r,
          calculated_by_name: store.users.find((u) => u.id === r.calculated_by)?.name || null,
        }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.id = ?')) {
      return store.payrollRuns
        .filter((r) => r.id === params[0])
        .map((r) => ({
          ...r,
          calculated_by_name: store.users.find((u) => u.id === r.calculated_by)?.name || null,
        }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.period_id IN')) {
      return store.payrollRuns
        .filter((r) => params.includes(r.period_id) && r.is_current)
        .map((r) => ({
          ...r,
          calculated_by_name: store.users.find((u) => u.id === r.calculated_by)?.name || null,
        }));
    }
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.period_id = ? AND pr.is_current = TRUE')) {
      return store.payrollRuns
        .filter((r) => r.period_id === params[0] && r.is_current)
        .map((r) => ({
          ...r,
          calculated_by_name: store.users.find((u) => u.id === r.calculated_by)?.name || null,
        }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.period_id = ?')) {
      return store.payrollRuns
        .filter((r) => r.period_id === params[0])
        .sort((a, b) => b.run_number - a.run_number)
        .map((r) => ({
          ...r,
          calculated_by_name: store.users.find((u) => u.id === r.calculated_by)?.name || null,
        }));
    }
    if (q.startsWith('SELECT COALESCE(MAX(run_number), 0) AS max_run FROM payroll_runs')) {
      const maxRun = store.payrollRuns
        .filter((r) => r.period_id === params[0])
        .reduce((m, r) => Math.max(m, Number(r.run_number)), 0);
      return [{ max_run: maxRun }];
    }

    // Lines
    if (q.includes('FROM payroll_lines pl') && q.includes('WHERE pl.run_id = ? AND pl.user_id = ?')) {
      return store.payrollLines
        .filter((l) => l.run_id === params[0] && l.user_id === params[1])
        .map((l) => ({
          ...l,
          user_name: store.users.find((u) => u.id === l.user_id)?.name || null,
        }));
    }
    if (q.includes('FROM payroll_lines pl') && q.includes('WHERE pl.run_id = ?')) {
      return store.payrollLines
        .filter((l) => l.run_id === params[0])
        .map((l) => ({
          ...l,
          user_name: store.users.find((u) => u.id === l.user_id)?.name || null,
        }));
    }
    if (q.startsWith('SELECT minutes, amount_pence FROM payroll_lines WHERE run_id = ? AND attendance_id = ?')) {
      return store.payrollLines.filter(
        (l) => l.run_id === params[0] && l.attendance_id === params[1]
      );
    }

    // Daily pay
    if (q.startsWith('SELECT DISTINCT pdp.work_date FROM payroll_daily_pay pdp')) {
      const [targetDate] = params;
      const dates = new Set<string>();
      for (const row of store.payrollDailyPay) {
        const period = store.payrollPeriods.find((p) => p.id === row.period_id);
        if (
          row.status === 'IN_PROGRESS' &&
          row.work_date < targetDate &&
          period &&
          period.status !== 'LOCKED' &&
          period.status !== 'APPROVED'
        ) {
          dates.add(row.work_date);
        }
      }
      return Array.from(dates)
        .sort()
        .map((work_date) => ({ work_date }));
    }
    if (q.startsWith('SELECT period_id, COALESCE(SUM(total_gross_pence)')) {
      const groups = new Map<string, { gross: number; changed: number }>();
      for (const d of store.payrollDailyPay) {
        if (!params.includes(d.period_id)) continue;
        const g = groups.get(d.period_id) || { gross: 0, changed: 0 };
        g.gross += Number(d.total_gross_pence);
        if (d.differs_from_calculation) g.changed += 1;
        groups.set(d.period_id, g);
      }
      return Array.from(groups.entries()).map(([period_id, v]) => ({
        period_id,
        total_gross_pence: v.gross,
        changed_cnt: v.changed,
      }));
    }
    if (q.includes('FROM payroll_daily_pay pdp')) {
      let idx = 0;
      let workDate: string | undefined;
      let fromDate: string | undefined;
      let toDate: string | undefined;
      let userId: string | undefined;
      let periodId: string | undefined;
      let reqId: string | undefined;

      if (q.includes('pdp.request_id = ?')) reqId = params[idx++];
      if (q.includes('pdp.work_date = ?')) workDate = params[idx++];
      if (q.includes('pdp.work_date >= ?')) fromDate = params[idx++];
      if (q.includes('pdp.work_date <= ?')) toDate = params[idx++];
      if (q.includes('pdp.user_id = ?')) userId = params[idx++];
      if (q.includes('pdp.period_id = ?')) periodId = params[idx++];

      return store.payrollDailyPay
        .filter(
          (d) =>
            (!reqId || d.request_id === reqId) &&
            (!workDate || d.work_date === workDate) &&
            (!fromDate || d.work_date >= fromDate) &&
            (!toDate || d.work_date <= toDate) &&
            (!userId || d.user_id === userId) &&
            (!periodId || d.period_id === periodId)
        )
        .map((d) => ({
          ...d,
          user_name: store.users.find((u) => u.id === d.user_id)?.name || null,
        }));
    }

    // Exceptions
    if (q.startsWith('SELECT period_id, COUNT(*) AS cnt FROM payroll_exceptions')) {
      const counts = new Map<string, number>();
      for (const e of store.payrollExceptions) {
        if (params.includes(e.period_id) && e.status === 'open') {
          counts.set(e.period_id, (counts.get(e.period_id) || 0) + 1);
        }
      }
      return Array.from(counts.entries()).map(([period_id, cnt]) => ({ period_id, cnt }));
    }
    if (q.startsWith("SELECT COUNT(*) AS cnt FROM payroll_exceptions WHERE period_id = ? AND status = 'open'")) {
      return [
        {
          cnt: store.payrollExceptions.filter(
            (e) => e.period_id === params[0] && e.status === 'open'
          ).length,
        },
      ];
    }
    if (q.startsWith("SELECT id, dedup_key, status FROM payroll_exceptions WHERE period_id = ? AND status = 'open'")) {
      return store.payrollExceptions.filter(
        (e) => e.period_id === params[0] && e.status === 'open'
      );
    }
    if (q.startsWith('SELECT * FROM payroll_exceptions WHERE period_id = ?')) {
      return store.payrollExceptions.filter((e) => e.period_id === params[0]);
    }
    if (q.startsWith('SELECT * FROM payroll_exceptions WHERE id = ?')) {
      return store.payrollExceptions.filter((e) => e.id === params[0]).slice(0, 1);
    }
    if (q.includes('FROM payroll_exceptions pe')) {
      let idx = 0;
      let reqId: string | undefined;
      let idFilter: string | undefined;
      let status: string | undefined;
      let type: string | undefined;
      let userId: string | undefined;
      let periodId: string | undefined;
      let workDate: string | undefined;
      let blocking: boolean | undefined;

      if (q.includes('pe.request_id = ?')) reqId = params[idx++];
      if (q.includes('pe.id = ?')) idFilter = params[idx++];
      if (q.includes('pe.status = ?')) status = params[idx++];
      if (q.includes('pe.type = ?')) type = params[idx++];
      if (q.includes('pe.user_id = ?')) userId = params[idx++];
      if (q.includes('pe.period_id = ?')) periodId = params[idx++];
      if (q.includes('pe.work_date = ?')) workDate = params[idx++];
      if (q.includes('pe.blocking = ?')) blocking = Boolean(params[idx++]);

      return store.payrollExceptions
        .filter(
          (e) =>
            (!reqId || e.request_id === reqId) &&
            (!idFilter || e.id === idFilter) &&
            (!status || e.status === status) &&
            (!type || e.type === type) &&
            (!userId || e.user_id === userId) &&
            (!periodId || e.period_id === periodId) &&
            (!workDate || e.work_date === workDate) &&
            (blocking === undefined || Boolean(e.blocking) === blocking)
        )
        .map((e) => {
          const pp = store.payrollPeriods.find((p) => p.id === e.period_id);
          return {
            ...e,
            period_start_date: pp?.start_date || null,
            period_end_date: pp?.end_date || null,
            user_name: store.users.find((u) => u.id === e.user_id)?.name || null,
            owner_name: e.owner_id
              ? store.users.find((u) => u.id === e.owner_id)?.name || null
              : null,
            resolved_by_name: e.resolved_by
              ? store.users.find((u) => u.id === e.resolved_by)?.name || null
              : null,
          };
        });
    }

    // Adjustments
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_adjustments WHERE period_id = ?')) {
      return [{ cnt: store.payrollAdjustments.filter((a) => a.period_id === params[0]).length }];
    }
    if (q.startsWith('SELECT * FROM payroll_adjustments WHERE period_id = ?')) {
      return store.payrollAdjustments.filter((a) => a.period_id === params[0]);
    }
    if (q.startsWith('SELECT * FROM payroll_adjustments WHERE id = ?')) {
      return store.payrollAdjustments.filter((a) => a.id === params[0]).slice(0, 1);
    }
    if (q.startsWith('SELECT id FROM payroll_adjustments WHERE reverses_id = ?')) {
      return store.payrollAdjustments
        .filter((a) => a.reverses_id === params[0])
        .map((a) => ({ id: a.id }))
        .slice(0, 1);
    }
    if (q.startsWith('SELECT id, reverses_id FROM payroll_adjustments WHERE reverses_id IN')) {
      return store.payrollAdjustments
        .filter((a) => a.reverses_id && params.includes(a.reverses_id))
        .map((a) => ({ id: a.id, reverses_id: a.reverses_id }));
    }
    if (q.includes('FROM payroll_adjustments pa')) {
      let idx = 0;
      let reqId: string | undefined;
      let idFilter: string | undefined;
      let periodId: string | undefined;
      let userId: string | undefined;
      let type: string | undefined;
      let workDate: string | undefined;

      if (q.includes('pa.request_id = ?')) reqId = params[idx++];
      if (q.includes('pa.id = ?')) idFilter = params[idx++];
      if (q.includes('pa.period_id = ?')) periodId = params[idx++];
      if (q.includes('pa.user_id = ?')) userId = params[idx++];
      if (q.includes('pa.type = ?')) type = params[idx++];
      if (q.includes('pa.work_date = ?')) workDate = params[idx++];

      return store.payrollAdjustments
        .filter(
          (a) =>
            (!reqId || a.request_id === reqId) &&
            (!idFilter || a.id === idFilter) &&
            (!periodId || a.period_id === periodId) &&
            (!userId || a.user_id === userId) &&
            (!type || a.type === type) &&
            (!workDate || a.work_date === workDate)
        )
        .map((a) => ({
          ...a,
          user_name: store.users.find((u) => u.id === a.user_id)?.name || null,
          created_by_name: store.users.find((u) => u.id === a.created_by)?.name || null,
        }));
    }

    return [];
  };

  const mockExecuteRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const now = new Date();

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

    if (
      q.startsWith('INSERT INTO payroll_leave_pay_rules') ||
      q.startsWith('INSERT IGNORE INTO payroll_leave_pay_rules')
    ) {
      const [id, leave_type_id, leave_type_key, leave_type_name, is_paid] = params;
      if (!store.payrollLeavePayRules.find((r) => r.leave_type_id === leave_type_id)) {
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

    if (q.startsWith('INSERT IGNORE INTO payroll_periods')) {
      const [id, start_date, end_date, pay_frequency] = params;
      if (!store.payrollPeriods.find((p) => p.start_date === start_date && p.end_date === end_date)) {
        store.payrollPeriods.push({
          id,
          start_date,
          end_date,
          pay_frequency,
          status: 'OPEN',
          current_run_id: null,
          approved_by: null,
          approved_at: null,
          locked_by: null,
          locked_at: null,
          created_at: now,
          updated_at: now,
        });
      }
      return 1;
    }

    if (q.startsWith('UPDATE payroll_periods SET current_run_id = ?, status = ?')) {
      const [runId, status, periodId] = params;
      const p = store.payrollPeriods.find((x) => x.id === periodId);
      if (p) {
        p.current_run_id = runId;
        p.status = status;
        p.updated_at = now;
      }
      return 1;
    }

    if (q.startsWith('UPDATE payroll_runs SET is_current = FALSE')) {
      const [periodId] = params;
      for (const r of store.payrollRuns) {
        if (r.period_id === periodId) r.is_current = false;
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_runs')) {
      const [
        id,
        period_id,
        run_number,
        calculated_by,
        rules_snapshot,
        input_hash,
        warnings_json,
        totals_json,
        changed_dates_json,
        request_id,
      ] = params;
      store.payrollRuns.push({
        id,
        period_id,
        run_number,
        calculated_at: now,
        calculated_by,
        rules_snapshot,
        input_hash,
        warnings_json,
        totals_json,
        changed_dates_json,
        is_current: true,
        request_id,
        created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_lines')) {
      const [
        id,
        run_id,
        period_id,
        user_id,
        work_date,
        attendance_id,
        shift_id,
        branch_id,
        adjustment_id,
        line_type,
        premium_kind,
        minutes,
        rate_pence,
        amount_pence,
        is_manual,
        note,
      ] = params;
      store.payrollLines.push({
        id,
        run_id,
        period_id,
        user_id,
        work_date,
        attendance_id,
        shift_id,
        branch_id,
        adjustment_id,
        line_type,
        premium_kind,
        minutes,
        rate_pence,
        amount_pence,
        is_manual,
        note,
        created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_daily_pay')) {
      const [
        id,
        user_id,
        work_date,
        period_id,
        status,
        regular_minutes,
        overtime_minutes,
        premium_minutes,
        paid_leave_minutes,
        unpaid_leave_minutes,
        absent_minutes,
        adjustment_minutes,
        total_paid_minutes,
        regular_pence,
        overtime_pence,
        premium_pence,
        paid_leave_pence,
        adjustment_pence,
        total_gross_pence,
        lines_json,
        notes_json,
        explanation_json,
        differs_from_calculation,
        last_calculated_gross_pence,
        generated_by,
        generated_by_name,
        request_id,
      ] = params;
      const existing = store.payrollDailyPay.find(
        (d) => d.user_id === user_id && d.work_date === work_date
      );
      const record = {
        id: existing ? existing.id : id,
        user_id,
        work_date,
        period_id,
        status,
        regular_minutes,
        overtime_minutes,
        premium_minutes,
        paid_leave_minutes,
        unpaid_leave_minutes,
        absent_minutes,
        adjustment_minutes,
        total_paid_minutes,
        regular_pence,
        overtime_pence,
        premium_pence,
        paid_leave_pence,
        adjustment_pence,
        total_gross_pence,
        lines_json,
        notes_json,
        explanation_json,
        differs_from_calculation,
        last_calculated_gross_pence,
        generated_at: now,
        generated_by,
        generated_by_name,
        request_id,
        created_at: existing ? existing.created_at : now,
        updated_at: now,
      };
      if (existing) {
        Object.assign(existing, record);
      } else {
        store.payrollDailyPay.push(record);
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_exceptions')) {
      const [
        id,
        period_id,
        run_id,
        user_id,
        work_date,
        attendance_id,
        shift_id,
        type,
        dedup_key,
        blocking,
        message,
      ] = params;
      const existing = store.payrollExceptions.find(
        (e) => e.period_id === period_id && e.dedup_key === dedup_key
      );
      if (existing) {
        existing.run_id = run_id;
        existing.blocking = blocking;
        existing.message = message;
        existing.updated_at = now;
      } else {
        store.payrollExceptions.push({
          id,
          period_id,
          run_id,
          user_id,
          work_date,
          attendance_id,
          shift_id,
          type,
          dedup_key,
          blocking,
          message,
          status: 'open',
          owner_id: null,
          resolution: null,
          resolution_note: null,
          adjustment_id: null,
          resolved_by: null,
          resolved_at: null,
          request_id: null,
          created_at: now,
          updated_at: now,
        });
      }
      return 1;
    }

    if (q.startsWith("UPDATE payroll_exceptions SET status = 'resolved', resolution = 'auto_cleared'")) {
      const [resolvedBy, exId] = params;
      const ex = store.payrollExceptions.find((e) => e.id === exId && e.status === 'open');
      if (ex) {
        ex.status = 'resolved';
        ex.resolution = 'auto_cleared';
        ex.resolution_note = 'Cleared automatically on recalculation';
        ex.resolved_by = resolvedBy;
        ex.resolved_at = now;
        ex.updated_at = now;
      }
      return 1;
    }

    if (q.startsWith('UPDATE payroll_exceptions SET owner_id = ?, request_id = ?')) {
      const [ownerId, requestId, exId] = params;
      const ex = store.payrollExceptions.find((e) => e.id === exId);
      if (ex) {
        ex.owner_id = ownerId;
        ex.request_id = requestId;
        ex.updated_at = now;
      }
      return 1;
    }

    if (q.startsWith('UPDATE payroll_exceptions SET status = ?')) {
      const [status, ownerId, resolution, resolutionNote, adjustmentId, resolvedBy, requestId, exId] =
        params;
      const ex = store.payrollExceptions.find((e) => e.id === exId);
      if (ex) {
        ex.status = status;
        if (ownerId !== null && ownerId !== undefined) ex.owner_id = ownerId;
        ex.resolution = resolution;
        ex.resolution_note = resolutionNote;
        if (adjustmentId !== null && adjustmentId !== undefined) ex.adjustment_id = adjustmentId;
        ex.resolved_by = resolvedBy;
        ex.resolved_at = now;
        ex.request_id = requestId;
        ex.updated_at = now;
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_adjustments')) {
      const [
        id,
        period_id,
        original_period_id,
        user_id,
        work_date,
        attendance_id,
        type,
        minutes,
        amount_pence,
        payable_start_at,
        payable_end_at,
        reason,
        created_by,
        reverses_id,
        request_id,
      ] = params;
      store.payrollAdjustments.push({
        id,
        period_id,
        original_period_id,
        user_id,
        work_date,
        attendance_id,
        type,
        minutes,
        amount_pence,
        payable_start_at,
        payable_end_at,
        reason,
        created_by,
        reverses_id: reverses_id ?? null,
        request_id,
        created_at: new Date(Date.now() + store.payrollAdjustments.length),
      });
      return 1;
    }

    return 1;
  };

  return {
    prisma: {
      branch: {
        findMany: async () => store.branches,
      },
      user: {
        findUnique: async ({ where }: any) => store.users.find((u) => u.id === where.id) || null,
        findMany: async ({ where }: any) =>
          store.users.filter((u) => {
            if (where?.id && u.id !== where.id) return false;
            if (where?.role?.not && u.role === where.role.not) return false;
            if (where?.status && u.status !== where.status) return false;
            return true;
          }),
      },
      shift: {
        findMany: async () => store.shifts,
      },
      shiftAssignment: {
        findMany: async ({ where }: any) => {
          const ids = where?.user_id?.in;
          return store.shiftAssignments.filter((a) => !ids || ids.includes(a.user_id));
        },
      },
      attendance: {
        findUnique: async ({ where }: any) =>
          store.attendances.find((a) => a.id === where.id) || null,
        findMany: async ({ where }: any) => {
          const ids = where?.user_id?.in;
          return store.attendances
            .filter((a) => !ids || ids.includes(a.user_id))
            .map((a) => {
              const s = store.shifts.find((sh) => sh.id === a.shift_id);
              return {
                ...a,
                shift: s ? { branch_id: s.branch_id, check_type: s.check_type } : null,
              };
            });
        },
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
import { payrollPlugin } from './index';
import { ensurePeriodForDate, ensureUpcomingPeriods } from './payroll.periods';
import { payrollPhaseCService } from './payroll.phase-c.service';
import { resetPayrollCronForTest, tickPayrollDailyPayCron } from './payroll.cron';
import { registerPluginRoutes, initPluginDatabases, initPluginJobs } from '../index';

describe('Payroll Plugin — Phase C (Periods, Runs, Daily Pay, Exceptions, Adjustments)', () => {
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

  const guardToken = signAccessToken({
    sub: 'guard-1',
    email: 'ravi@region.com',
    role: Role.employee,
    branch_id: 'branch-1',
    managerial_access: false,
  });

  const resetTestState = async () => {
    store.shiftAssignments = [];
    store.attendances = [];
    store.payrollEmployeeRates = [
      {
        id: 'rate-ravi',
        user_id: 'guard-1',
        hourly_rate_pence: 1200,
        overtime_type: 'fixed',
        overtime_rate_pence: 1800,
        overtime_multiplier: null,
        effective_from: '2026-11-01',
        effective_to: null,
        reason: 'Base SIA rate',
        created_by: 'admin-1',
        request_id: 'req-rate-ravi',
        created_at: new Date('2026-11-01T00:00:00.000Z'),
      },
    ];
    store.payrollBranchRates = [];
    store.payrollPeriods = [];
    store.payrollRuns = [];
    store.payrollLines = [];
    store.payrollDailyPay = [];
    store.payrollExceptions = [];
    store.payrollAdjustments = [];
    store.auditLogs = [];
    resetPayrollCronForTest();
    resetPayrollDbInitForTest();
    await initPayrollDb();
  };

  beforeEach(async () => {
    await resetTestState();
  });

  it('1. Period creation: auto-creates Mon-Sun weeks, keeps next 4 periods ready, OPEN/IN_REVIEW only, overnight shift stays in start-date period', async () => {
    const res = await request(app)
      .get('/payroll/periods')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    // Current period + next 4 upcoming periods = 5 periods minimum
    expect(res.body.data.periods.length).toBeGreaterThanOrEqual(5);
    for (const p of res.body.data.periods) {
      expect(['OPEN', 'IN_REVIEW']).toContain(p.status);
      // Verify Monday -> Sunday (6 days span)
      const start = new Date(`${p.start_date}T00:00:00.000Z`);
      const end = new Date(`${p.end_date}T00:00:00.000Z`);
      expect(start.getUTCDay()).toBe(1); // Monday
      expect(end.getUTCDay()).toBe(0); // Sunday
      expect((end.getTime() - start.getTime()) / 86400000).toBe(6);
    }

    // Overnight shift starting Sunday 2026-12-06 22:00 -> Monday 2026-12-07 06:00
    // Must belong to period 2026-11-30..2026-12-06 (start date), NOT next week!
    const p1 = await ensurePeriodForDate('2026-12-06');
    const p2 = await ensurePeriodForDate('2026-12-07');
    expect(p1.start_date).toBe('2026-11-30');
    expect(p1.end_date).toBe('2026-12-06');
    expect(p2.start_date).toBe('2026-12-07');

    store.shiftAssignments.push({
      id: 'sa-night',
      shift_id: 'shift-night',
      user_id: 'guard-1',
      start_date: new Date('2026-12-06T00:00:00.000Z'),
      end_date: new Date('2026-12-06T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    store.attendances.push({
      id: 'att-sun-night',
      user_id: 'guard-1',
      shift_id: 'shift-night',
      check_in_at: new Date('2026-12-06T22:00:00.000Z'),
      check_out_at: new Date('2026-12-07T06:00:00.000Z'),
      method: 'qr',
      status: 'present',
      sync_status: 'synced',
      system_generated: false,
      in_lat: null,
      in_lng: null,
      device_time: new Date('2026-12-06T22:00:00.000Z'),
      server_time: new Date('2026-12-06T22:00:00.000Z'),
      notes: null,
    });

    const calc1 = await request(app)
      .post(`/payroll/periods/${p1.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-overnight-p1' });
    expect(calc1.status).toBe(200);
    expect(calc1.body.data.run.totals.total_paid_minutes).toBe(480);
    expect(calc1.body.data.run.totals.total_gross_pence).toBe(9600);

    const calc2 = await request(app)
      .post(`/payroll/periods/${p2.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-overnight-p2' });
    expect(calc2.status).toBe(200);
    expect(calc2.body.data.run.totals.total_gross_pence).toBe(0);
  });

  it('2. Calculate twice gives identical data, preserves run history, and creates no duplicate lines', async () => {
    const period = await ensurePeriodForDate('2026-11-30');

    store.shiftAssignments.push({
      id: 'sa-mon',
      shift_id: 'shift-day',
      user_id: 'guard-1',
      start_date: new Date('2026-11-30T00:00:00.000Z'),
      end_date: new Date('2026-11-30T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    store.attendances.push({
      id: 'att-mon',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-11-30T08:00:00.000Z'),
      check_out_at: new Date('2026-11-30T20:50:00.000Z'),
      method: 'gps',
      status: 'present',
      sync_status: 'synced',
      system_generated: false,
      in_lat: 51.5074,
      in_lng: -0.1278,
      device_time: new Date('2026-11-30T08:00:00.000Z'),
      server_time: new Date('2026-11-30T08:00:00.000Z'),
      notes: null,
    });

    const r1 = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-twice-1' });
    expect(r1.status).toBe(200);
    expect(r1.body.data.period.status).toBe('IN_REVIEW');
    expect(r1.body.data.run.run_number).toBe(1);
    expect(r1.body.data.run.totals.total_gross_pence).toBe(15300);

    const linesAfterRun1 = store.payrollLines.filter((l) => l.run_id === r1.body.data.run.id);
    expect(linesAfterRun1.length).toBe(2); // REGULAR + OVERTIME

    // Second calculation with different request_id and identical data
    const r2 = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-twice-2' });
    expect(r2.status).toBe(200);
    expect(r2.body.data.run.run_number).toBe(2);
    expect(r2.body.data.run.input_hash).toBe(r1.body.data.run.input_hash);
    expect(r2.body.data.run.totals).toEqual(r1.body.data.run.totals);

    // Run 1 stays in history (is_current=false), Run 2 is current (is_current=true)
    const runsRes = await request(app)
      .get(`/payroll/periods/${period.id}/runs`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(runsRes.status).toBe(200);
    expect(runsRes.body.data.length).toBe(2);
    expect(runsRes.body.data[0].run_number).toBe(2);
    expect(runsRes.body.data[0].is_current).toBe(true);
    expect(runsRes.body.data[1].run_number).toBe(1);
    expect(runsRes.body.data[1].is_current).toBe(false);

    // Run 2 has exact same line count (no duplicate lines in current run)
    const runDetail = await request(app)
      .get(`/payroll/runs/${r2.body.data.run.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(runDetail.status).toBe(200);
    expect(runDetail.body.data.lines.length).toBe(2);
    expect(runDetail.body.data.rules_snapshot.settings.currency).toBe('GBP');

    // Idempotent replay with same request_id
    const replay = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-twice-2' });
    expect(replay.status).toBe(200);
    expect(replay.body.data.idempotent_replay).toBe(true);
    expect(store.payrollRuns.length).toBe(2);
  });

  it('3. Daily job twice gives no duplicates and respects 06:00 Europe/London schedule', async () => {
    store.shiftAssignments.push({
      id: 'sa-tue',
      shift_id: 'shift-day',
      user_id: 'guard-1',
      start_date: new Date('2026-12-01T00:00:00.000Z'),
      end_date: new Date('2026-12-01T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    store.attendances.push({
      id: 'att-tue',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-12-01T08:00:00.000Z'),
      check_out_at: new Date('2026-12-01T20:00:00.000Z'),
      method: 'gps',
      status: 'present',
      sync_status: 'synced',
      system_generated: false,
      in_lat: 51.5074,
      in_lng: -0.1278,
      device_time: new Date('2026-12-01T08:00:00.000Z'),
      server_time: new Date('2026-12-01T08:00:00.000Z'),
      notes: null,
    });

    // Simulate cron tick at 05:59 Europe/London on 2026-12-02 -> should NOT trigger
    const earlyTick = await tickPayrollDailyPayCron(new Date('2026-12-02T05:59:00.000Z'));
    expect(earlyTick.triggered).toBe(false);

    // Simulate cron tick at 06:00 Europe/London on 2026-12-02 -> generates 2026-12-01 for all non-admin users (2)
    const onTimeTick = await tickPayrollDailyPayCron(new Date('2026-12-02T06:00:00.000Z'));
    expect(onTimeTick.triggered).toBe(true);
    expect(onTimeTick.target_date).toBe('2026-12-01');
    const countAfterFirstRun = store.payrollDailyPay.length;
    expect(countAfterFirstRun).toBe(2);
    const guardDaily1 = store.payrollDailyPay.find((d) => d.user_id === 'guard-1');
    expect(guardDaily1.status).toBe('PROVISIONAL');
    expect(guardDaily1.total_gross_pence).toBe(13800);

    // Run nightly job again for the same date -> identical record count (no duplicates!)
    await payrollPhaseCService.runNightlyDailyPayJob('2026-12-01');
    expect(store.payrollDailyPay.length).toBe(countAfterFirstRun);

    // Manual admin endpoint also upserts without duplicates
    const genRes = await request(app)
      .post('/payroll/daily/generate?date=2026-12-01')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-manual-daily-1' });
    expect(genRes.status).toBe(200);
    expect(store.payrollDailyPay.length).toBe(countAfterFirstRun);
    const guardResRecord = genRes.body.data.records.find((r: any) => r.user_id === 'guard-1');
    expect(guardResRecord.total_gross_pence).toBe(13800);
  });

  it('4. In-progress shifts are saved as IN_PROGRESS and automatically regenerated at the next nightly run', async () => {
    store.shiftAssignments.push({
      id: 'sa-wed',
      shift_id: 'shift-day',
      user_id: 'guard-1',
      start_date: new Date('2026-12-02T00:00:00.000Z'),
      end_date: new Date('2026-12-02T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    // Guard clocked in, hasn't clocked out yet
    store.attendances.push({
      id: 'att-wed',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-12-02T08:00:00.000Z'),
      check_out_at: null,
      method: 'gps',
      status: 'checked_in',
      sync_status: 'synced',
      system_generated: false,
      in_lat: 51.5074,
      in_lng: -0.1278,
      device_time: new Date('2026-12-02T08:00:00.000Z'),
      server_time: new Date('2026-12-02T08:00:00.000Z'),
      notes: null,
    });

    await payrollPhaseCService.runNightlyDailyPayJob('2026-12-02');
    const dailyList1 = await request(app)
      .get('/payroll/daily?date=2026-12-02')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dailyList1.status).toBe(200);
    expect(dailyList1.body.data.records[0].status).toBe('IN_PROGRESS');
    expect(dailyList1.body.data.records[0].total_gross_pence).toBe(0);

    // Guard subsequently clocks out
    store.attendances[0].check_out_at = new Date('2026-12-02T20:00:00.000Z');
    store.attendances[0].status = 'present';

    // Next night's job (for 2026-12-03) automatically picks up 2026-12-02 IN_PROGRESS and regenerates it!
    const job2 = await payrollPhaseCService.runNightlyDailyPayJob('2026-12-03');
    expect(job2.regenerated_dates).toContain('2026-12-02');

    const dailyList2 = await request(app)
      .get('/payroll/daily?date=2026-12-02')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dailyList2.body.data.records[0].status).toBe('PROVISIONAL');
    expect(dailyList2.body.data.records[0].total_gross_pence).toBe(13800);
  });

  it('5. Weekly total equals the sum of daily records and Calculate marks days that differ from their daily record', async () => {
    const period = await ensurePeriodForDate('2026-11-30');

    store.shiftAssignments.push({
      id: 'sa-mon',
      shift_id: 'shift-day',
      user_id: 'guard-1',
      start_date: new Date('2026-11-30T00:00:00.000Z'),
      end_date: new Date('2026-11-30T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    store.attendances.push({
      id: 'att-mon',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-11-30T08:00:00.000Z'),
      check_out_at: new Date('2026-11-30T20:00:00.000Z'),
      method: 'gps',
      status: 'present',
      sync_status: 'synced',
      system_generated: false,
      in_lat: 51.5074,
      in_lng: -0.1278,
      device_time: new Date('2026-11-30T08:00:00.000Z'),
      server_time: new Date('2026-11-30T08:00:00.000Z'),
      notes: null,
    });

    // Daily job generates Monday = 13800p
    await payrollPhaseCService.runNightlyDailyPayJob('2026-11-30');

    // Admin adds a bonus on Monday after daily job ran (+2000p)
    const adjRes = await request(app)
      .post('/payroll/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-bonus-mon',
        user_id: 'guard-1',
        work_date: '2026-11-30',
        type: 'BONUS',
        amount_pence: 2000,
        reason: 'Keyholder duty bonus',
      });
    expect(adjRes.status).toBe(201);

    // Calculate detects Monday differs from its prior 13800p daily record!
    const calcRes = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-diff' });

    expect(calcRes.status).toBe(200);
    expect(calcRes.body.data.changed_dates.length).toBe(1);
    expect(calcRes.body.data.changed_dates[0]).toMatchObject({
      user_id: 'guard-1',
      work_date: '2026-11-30',
      previous_gross_pence: 13800,
      new_gross_pence: 15800,
    });

    const monDaily = store.payrollDailyPay.find(
      (d) => d.user_id === 'guard-1' && d.work_date === '2026-11-30'
    );
    expect(monDaily.differs_from_calculation).toBe(true);
    expect(monDaily.total_gross_pence).toBe(15800);

    // Weekly summary confirms weekly_total_pence === sum_of_daily_records_pence
    const summaryRes = await request(app)
      .get(`/payroll/periods/${period.id}/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.weekly_total_pence).toBe(15800);
    expect(summaryRes.body.data.sum_of_daily_records_pence).toBe(15800);
  });

  it('6. Exception filtering & Time Correction resolution never edits the attendance record', async () => {
    const period = await ensurePeriodForDate('2026-12-03');

    store.shiftAssignments.push({
      id: 'sa-thu',
      shift_id: 'shift-day',
      user_id: 'guard-1',
      start_date: new Date('2026-12-03T00:00:00.000Z'),
      end_date: new Date('2026-12-03T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    const originalAtt = {
      id: 'att-thu-missing',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-12-03T08:00:00.000Z'),
      check_out_at: null,
      method: 'gps',
      status: 'checked_in',
      sync_status: 'synced',
      system_generated: false,
      in_lat: 51.5074,
      in_lng: -0.1278,
      device_time: new Date('2026-12-03T08:00:00.000Z'),
      server_time: new Date('2026-12-03T08:00:00.000Z'),
      notes: 'Guard forgot to clock out',
    };
    store.attendances.push(originalAtt);

    // Calculate emits missing_clock_out exception (0p paid)
    const calc1 = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-ex-calc-1' });
    expect(calc1.status).toBe(200);
    expect(calc1.body.data.open_exception_count).toBe(1);
    expect(calc1.body.data.run.totals.total_gross_pence).toBe(0);

    // Filter exceptions
    const exList = await request(app)
      .get(`/payroll/exceptions?status=open&type=missing_clock_out&user_id=guard-1&period_id=${period.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(exList.status).toBe(200);
    expect(exList.body.data.length).toBe(1);
    const exId = exList.body.data[0].id;

    // Resolve with payable end time 20:00 (creates TIME_CORRECTION adjustment)
    const resolveRes = await request(app)
      .patch(`/payroll/exceptions/${exId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-resolve-thu',
        action: 'set_payable_time',
        owner_id: 'admin-1',
        payable_end_at: '2026-12-03T20:00:00.000Z',
        reason: 'Site supervisor confirmed guard finished at 20:00',
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.exception.status).toBe('resolved');
    expect(resolveRes.body.data.exception.owner_id).toBe('admin-1');
    expect(resolveRes.body.data.exception.resolved_by).toBe('admin-1');
    expect(resolveRes.body.data.adjustment.type).toBe('TIME_CORRECTION');

    // CRITICAL: Attendance record MUST NEVER be modified!
    expect(store.attendances[0].check_out_at).toBeNull();
    expect(store.attendances[0].status).toBe('checked_in');

    // Recalculate: Phase B engine calculates 11.5h (690m) * £12 = £138.00 (13800p), 0 open exceptions!
    const calc2 = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-ex-calc-2' });
    expect(calc2.status).toBe(200);
    expect(calc2.body.data.open_exception_count).toBe(0);
    expect(calc2.body.data.run.totals.total_gross_pence).toBe(13800);
  });

  it('7. Adjustment creation & reversal: cannot delete, opposite entry linked via reverses_id, included in next calculation', async () => {
    const period = await ensurePeriodForDate('2026-12-01');

    // Create BONUS (+5000p) and DEDUCTION (-1500p)
    const bonusRes = await request(app)
      .post('/payroll/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-adj-bonus',
        period_id: period.id,
        user_id: 'guard-1',
        work_date: '2026-12-01',
        type: 'BONUS',
        amount_pence: 5000,
        reason: 'Callout bonus',
      });
    expect(bonusRes.status).toBe(201);
    const bonusId = bonusRes.body.data.id;

    const dedRes = await request(app)
      .post('/payroll/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-adj-ded',
        period_id: period.id,
        user_id: 'guard-1',
        work_date: '2026-12-01',
        type: 'DEDUCTION',
        amount_pence: 1500,
        reason: 'Uniform replacement',
      });
    expect(dedRes.status).toBe(201);
    expect(dedRes.body.data.amount_pence).toBe(-1500);

    // Reverse the BONUS with a mandatory reason
    const revRes = await request(app)
      .post(`/payroll/adjustments/${bonusId}/reverse`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-adj-bonus-rev',
        reason: 'Applied to wrong guard',
      });
    expect(revRes.status).toBe(201);
    expect(revRes.body.data.reverses_id).toBe(bonusId);
    expect(revRes.body.data.amount_pence).toBe(-5000);

    // Original row is still present and marked is_reversed; cannot reverse twice
    const doubleRev = await request(app)
      .post(`/payroll/adjustments/${bonusId}/reverse`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-adj-bonus-rev-2',
        reason: 'Second reversal attempt',
      });
    expect(doubleRev.status).toBe(409);
    expect(doubleRev.body.error.code).toBe('ADJUSTMENT_ALREADY_REVERSED');

    // No DELETE endpoint exists for adjustments
    const delRes = await request(app)
      .delete(`/payroll/adjustments/${bonusId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(404);

    // Calculate: +5000 - 5000 - 1500 = -1500p
    const calcRes = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-adj-rev' });
    expect(calcRes.status).toBe(200);
    expect(calcRes.body.data.run.totals.total_gross_pence).toBe(-1500);
  });

  it('8. Locked-period guard: blocks calculate/daily/exception writes and routes adjustments into the next OPEN period', async () => {
    const lockedPeriod = await ensurePeriodForDate('2026-11-30');
    const nextOpenPeriod = await ensurePeriodForDate('2026-12-07');

    // Mark first period as LOCKED in store (Phase D adds lock endpoint)
    const pRow = store.payrollPeriods.find((p) => p.id === lockedPeriod.id);
    pRow.status = 'LOCKED';
    pRow.locked_by = 'admin-1';
    pRow.locked_at = new Date();

    // Calculate refused with 409 PERIOD_LOCKED
    const calcBlocked = await request(app)
      .post(`/payroll/periods/${lockedPeriod.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-locked-calc' });
    expect(calcBlocked.status).toBe(409);
    expect(calcBlocked.body.error.code).toBe('PERIOD_LOCKED');

    // Manual daily generate refused with 409 PERIOD_LOCKED
    const dailyBlocked = await request(app)
      .post('/payroll/daily/generate?date=2026-12-02')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-locked-daily' });
    expect(dailyBlocked.status).toBe(409);
    expect(dailyBlocked.body.error.code).toBe('PERIOD_LOCKED');

    // Adjustment targeting the locked period automatically routes into nextOpenPeriod!
    const adjRouted = await request(app)
      .post('/payroll/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-locked-adj',
        period_id: lockedPeriod.id,
        user_id: 'guard-1',
        work_date: '2026-12-02',
        type: 'PREVIOUS_PERIOD_CORRECTION',
        amount_pence: 2400,
        reason: 'Missed 2 hours from locked week',
      });
    expect(adjRouted.status).toBe(201);
    expect(adjRouted.body.data.period_id).toBe(nextOpenPeriod.id);
    expect(adjRouted.body.data.original_period_id).toBe(lockedPeriod.id);
    expect(adjRouted.body.data.routed_to_next_open_period).toBe(true);
  });

  it('9. Non-admin users get 403 FORBIDDEN on all Phase C endpoints (and 401 unauthenticated)', async () => {
    const period = await ensurePeriodForDate('2026-11-30');

    const unauth = await request(app).get('/payroll/periods');
    expect(unauth.status).toBe(401);

    for (const token of [guardToken, managerToken]) {
      expect(
        (await request(app).get('/payroll/periods').set('Authorization', `Bearer ${token}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .get(`/payroll/periods/${period.id}/summary`)
            .set('Authorization', `Bearer ${token}`)
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post(`/payroll/periods/${period.id}/calculate`)
            .set('Authorization', `Bearer ${token}`)
            .send({ request_id: 'r1' })
        ).status
      ).toBe(403);
      expect(
        (await request(app).get('/payroll/daily').set('Authorization', `Bearer ${token}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post('/payroll/daily/generate?date=2026-12-01')
            .set('Authorization', `Bearer ${token}`)
            .send({ request_id: 'r2' })
        ).status
      ).toBe(403);
      expect(
        (await request(app).get('/payroll/exceptions').set('Authorization', `Bearer ${token}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch('/payroll/exceptions/ex-1')
            .set('Authorization', `Bearer ${token}`)
            .send({ request_id: 'r3', action: 'ignore', reason: 'test' })
        ).status
      ).toBe(403);
      expect(
        (await request(app).get('/payroll/adjustments').set('Authorization', `Bearer ${token}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post('/payroll/adjustments')
            .set('Authorization', `Bearer ${token}`)
            .send({})
        ).status
      ).toBe(403);
    }
  });

  it('10. Plugin off switch: disabling payrollPlugin leaves core app working and unmounts /payroll routes', async () => {
    const originalEnabled = payrollPlugin.enabled;
    try {
      payrollPlugin.enabled = false;
      const isolatedApp = express();
      isolatedApp.get('/health', (_req, res) => res.status(200).json({ ok: true }));
      registerPluginRoutes(isolatedApp);
      isolatedApp.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND' } }));

      const healthRes = await request(isolatedApp).get('/health');
      expect(healthRes.status).toBe(200);

      const payrollRes = await request(isolatedApp)
        .get('/payroll/periods')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(payrollRes.status).toBe(404);

      // Also verify initPluginDatabases & initPluginJobs skip payroll without errors
      await expect(initPluginDatabases()).resolves.toBeUndefined();
      await expect(initPluginJobs()).resolves.toBeUndefined();
    } finally {
      payrollPlugin.enabled = originalEnabled;
    }
  });
});
