import request from 'supertest';
import { Role, UserStatus } from '@prisma/client';

interface ApproveBillingStore {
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
  payrollClientContracts: any[];
  payrollBillingDays: any[];
  payrollBillingDayHistory: any[];
  auditLogs: any[];
  transactionCalls: number;
  failSqlPattern: string | null;
}

const store: ApproveBillingStore = {
  clients: [{ id: 'client-1', name: 'Metro Retail PLC', code: 'MRC' }],
  branches: [
    {
      id: 'branch-1',
      client_id: 'client-1',
      name: 'North Gate',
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
  payrollClientContracts: [],
  payrollBillingDays: [],
  payrollBillingDayHistory: [],
  auditLogs: [],
  transactionCalls: 0,
  failSqlPattern: null,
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
    if (q.startsWith('SELECT COALESCE(MAX(version), 0) AS max_version FROM payroll_settings')) {
      const maxVersion = store.payrollSettings.reduce((m, s) => Math.max(m, Number(s.version)), 0);
      return [{ max_version: maxVersion }];
    }

    // Leave
    if (q.startsWith('SELECT id, `key`, name FROM leave_types')) return store.leaveTypes;
    if (q.startsWith('SELECT id FROM payroll_leave_pay_rules LIMIT 1')) {
      return store.payrollLeavePayRules.slice(0, 1).map((r) => ({ id: r.id }));
    }
    if (q.startsWith('SELECT * FROM payroll_leave_pay_rules ORDER BY')) {
      return [...store.payrollLeavePayRules];
    }
    if (q.includes('FROM leave_requests r')) return [];

    // Rates
    if (q.startsWith('SELECT * FROM payroll_employee_rates WHERE user_id IN')) {
      return store.payrollEmployeeRates.filter((r) => params.includes(r.user_id));
    }
    if (q.startsWith('SELECT * FROM payroll_branch_rates')) {
      return [...store.payrollBranchRates];
    }

    // Clients & Branches (Billing)
    if (q.startsWith('SELECT id, name, code FROM clients WHERE id = ?')) {
      return store.clients.filter((c) => c.id === params[0]).slice(0, 1);
    }
    if (q.startsWith('SELECT id, name, client_id FROM branches WHERE')) {
      const clientId = params[0];
      const branchId = q.includes('AND id = ?') ? params[1] : undefined;
      return store.branches.filter(
        (b) => !b.deleted_at && b.client_id === clientId && (!branchId || b.id === branchId)
      );
    }

    // Contracts (Billing)
    if (q.includes('FROM payroll_client_contracts pcc')) {
      if (q.includes('WHERE pcc.branch_id IN')) {
        return store.payrollClientContracts
          .filter((c) => params.includes(c.branch_id))
          .sort((a, b) => b.effective_from.localeCompare(a.effective_from))
          .map((c) => ({
            ...c,
            branch_name: store.branches.find((b) => b.id === c.branch_id)?.name || null,
            client_name: store.clients.find((cl) => cl.id === c.client_id)?.name || null,
            resolved_created_by_name: 'System Admin',
          }));
      }
      return [];
    }

    // Periods
    if (q.startsWith('SELECT id, start_date, end_date, status, current_run_id FROM payroll_periods')) {
      const [from, to] = params;
      return store.payrollPeriods.filter((p) => p.end_date >= from && p.start_date <= to);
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
    if (q.startsWith('SELECT * FROM payroll_periods WHERE start_date = ? AND end_date = ?')) {
      return store.payrollPeriods
        .filter((p) => p.start_date === params[0] && p.end_date === params[1])
        .slice(0, 1);
    }
    if (q.startsWith('SELECT * FROM payroll_periods WHERE id = ?')) {
      return store.payrollPeriods.filter((p) => p.id === params[0]).slice(0, 1);
    }
    if (q.startsWith('SELECT pp.* FROM payroll_periods pp')) {
      return [...store.payrollPeriods].sort((a, b) => b.start_date.localeCompare(a.start_date));
    }

    // History
    if (q.includes('FROM payroll_period_history') && q.includes('WHERE request_id = ? AND action =')) {
      const match = q.match(/action = '([^']+)'/);
      const act = match ? match[1] : '';
      return store.payrollPeriodHistory
        .filter((h) => h.request_id === params[0] && h.action === act)
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_period_history pph')) {
      return store.payrollPeriodHistory
        .filter((h) => h.period_id === params[0])
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    // Runs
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
    if (q.startsWith('SELECT * FROM payroll_runs WHERE id = ? AND is_current = TRUE')) {
      return store.payrollRuns.filter((r) => r.id === params[0] && r.is_current).slice(0, 1);
    }
    if (q.startsWith('SELECT run_number FROM payroll_runs WHERE id = ?')) {
      return store.payrollRuns.filter((r) => r.id === params[0]).slice(0, 1);
    }
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.period_id = ? AND pr.is_current = TRUE')) {
      return store.payrollRuns
        .filter((r) => r.period_id === params[0] && r.is_current)
        .map((r) => ({ ...r, calculated_by_name: 'System Admin' }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.period_id = ?')) {
      return store.payrollRuns
        .filter((r) => r.period_id === params[0])
        .sort((a, b) => b.run_number - a.run_number)
        .map((r) => ({ ...r, calculated_by_name: 'System Admin' }));
    }
    if (q.startsWith('SELECT COALESCE(MAX(run_number), 0) AS max_run FROM payroll_runs')) {
      const maxRun = store.payrollRuns
        .filter((r) => r.period_id === params[0])
        .reduce((m, r) => Math.max(m, Number(r.run_number)), 0);
      return [{ max_run: maxRun }];
    }

    // Lines (both Billing & Period)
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
    if (q.includes('FROM payroll_lines pl') && q.includes('WHERE pl.run_id = ?')) {
      return store.payrollLines
        .filter((l) => l.run_id === params[0])
        .map((l) => ({
          ...l,
          user_name: store.users.find((u) => u.id === l.user_id)?.name || null,
        }));
    }

    // Daily pay (Billing pending hours & Period summary)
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
    if (q.includes('FROM payroll_daily_pay pdp')) {
      let idx = 0;
      let periodId: string | undefined;
      if (q.includes('pdp.period_id = ?')) periodId = params[idx++];
      return store.payrollDailyPay
        .filter((d) => !periodId || d.period_id === periodId)
        .map((d) => ({
          ...d,
          user_name: store.users.find((u) => u.id === d.user_id)?.name || null,
        }));
    }

    // Billing days & history
    if (q.includes('FROM payroll_billing_days pbd')) return store.payrollBillingDays;
    if (q.includes('FROM payroll_billing_day_history pbdh')) return store.payrollBillingDayHistory;

    // Exceptions
    if (q.startsWith('SELECT id, type, user_id, work_date FROM payroll_exceptions WHERE period_id = ?')) {
      return store.payrollExceptions.filter(
        (e) => e.period_id === params[0] && e.status === 'open' && Boolean(e.blocking)
      );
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

    // Adjustments
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_adjustments WHERE period_id = ?')) {
      return [{ cnt: store.payrollAdjustments.filter((a) => a.period_id === params[0]).length }];
    }
    if (q.startsWith('SELECT * FROM payroll_adjustments WHERE period_id = ?')) {
      return store.payrollAdjustments.filter((a) => a.period_id === params[0]);
    }

    // Tickets
    if (q.startsWith("SELECT id, ticket_number, status FROM payroll_tickets WHERE period_id = ? AND status != 'RESOLVED'")) {
      return store.payrollTickets.filter(
        (t) => t.period_id === params[0] && t.status !== 'RESOLVED'
      );
    }
    if (q.startsWith("SELECT COUNT(*) AS cnt FROM payroll_tickets WHERE period_id = ? AND status != 'RESOLVED'")) {
      return [
        {
          cnt: store.payrollTickets.filter(
            (t) => t.period_id === params[0] && t.status !== 'RESOLVED'
          ).length,
        },
      ];
    }

    if (q.includes('FROM information_schema.COLUMNS')) return [{ cnt: 1, IS_NULLABLE: 'YES' }];
    return [];
  };

  const mockExecuteRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const now = new Date();

    if (store.failSqlPattern && q.includes(store.failSqlPattern)) {
      throw new Error(`Simulated DB error matching: ${store.failSqlPattern}`);
    }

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
        weekend_days: weekendDays,
        bank_holiday_premium_enabled: false,
        bank_holiday_premium_type: 'multiplier',
        bank_holiday_premium_rate_pence: null,
        bank_holiday_premium_multiplier: null,
        bank_holiday_dates: bankHolidayDates,
        blocking_exception_types: blockingExceptions,
        changed_by: null,
        reason: 'Initial default payroll settings',
        request_id: 'seed-payroll-settings-v1',
        created_at: now,
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_leave_pay_rules') || q.startsWith('INSERT IGNORE INTO payroll_leave_pay_rules')) {
      const [id, leave_type_id, leave_type_key, leave_type_name, is_paid] = params;
      if (!store.payrollLeavePayRules.find((r) => r.leave_type_id === leave_type_id)) {
        store.payrollLeavePayRules.push({
          id, leave_type_id, leave_type_key, leave_type_name, is_paid,
          updated_by: null, request_id: null, created_at: now, updated_at: now,
        });
      }
      return 1;
    }

    if (q.startsWith('INSERT IGNORE INTO payroll_periods')) {
      const [id, start_date, end_date, pay_frequency] = params;
      if (!store.payrollPeriods.find((p) => p.start_date === start_date && p.end_date === end_date)) {
        store.payrollPeriods.push({
          id, start_date, end_date, pay_frequency, status: 'OPEN',
          current_run_id: null, approved_by: null, approved_at: null,
          locked_by: null, locked_at: null, unlocked_by: null, unlocked_at: null, unlock_reason: null,
          data_changed_after_approval: false, data_changed_details: null, data_changed_detected_at: null,
          created_at: now, updated_at: now,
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
    if (q.startsWith("UPDATE payroll_periods SET status = 'LOCKED'") && q.includes('approved_by = ?')) {
      const [approvedBy, lockedBy, periodId] = params;
      const p = store.payrollPeriods.find((x) => x.id === periodId);
      if (p) {
        p.status = 'LOCKED';
        p.approved_by = approvedBy;
        p.approved_at = now;
        p.locked_by = lockedBy;
        p.locked_at = now;
        p.data_changed_after_approval = false;
        p.data_changed_details = null;
        p.data_changed_detected_at = null;
      }
      return 1;
    }
    if (q.startsWith("UPDATE payroll_periods SET status = 'APPROVED'")) {
      const [approvedBy, periodId] = params;
      const p = store.payrollPeriods.find((x) => x.id === periodId);
      if (p) {
        p.status = 'APPROVED';
        p.approved_by = approvedBy;
        p.approved_at = now;
        p.data_changed_after_approval = false;
        p.data_changed_details = null;
        p.data_changed_detected_at = null;
      }
      return 1;
    }
    if (q.startsWith("UPDATE payroll_periods SET status = 'LOCKED'")) {
      const [lockedBy, periodId] = params;
      const p = store.payrollPeriods.find((x) => x.id === periodId);
      if (p) {
        p.status = 'LOCKED';
        p.locked_by = lockedBy;
        p.locked_at = now;
      }
      return 1;
    }
    if (q.startsWith("UPDATE payroll_periods SET status = 'IN_REVIEW'")) {
      const [unlockedBy, unlockReason, periodId] = params;
      const p = store.payrollPeriods.find((x) => x.id === periodId);
      if (p) {
        p.status = 'IN_REVIEW';
        p.unlocked_by = unlockedBy;
        p.unlocked_at = now;
        p.unlock_reason = unlockReason;
        p.data_changed_after_approval = false;
        p.data_changed_details = null;
        p.data_changed_detected_at = null;
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_period_history')) {
      if (params.length === 12) {
        const [
          id, period_id, run_id, run_number, from_status, to_status,
          action, actor_id, actor_name, reason, details_json, request_id,
        ] = params;
        store.payrollPeriodHistory.push({
          id, period_id, run_id, run_number, from_status, to_status,
          action, actor_id, actor_name, reason, details_json, request_id,
          created_at: new Date(Date.now() + store.payrollPeriodHistory.length),
        });
      } else if (q.includes("'APPROVED_AND_LOCKED'")) {
        const [id, period_id, run_id, run_number, from_status, actor_id, actor_name, reason, details_json, request_id] = params;
        store.payrollPeriodHistory.push({
          id, period_id, run_id, run_number, from_status, to_status: 'LOCKED',
          action: 'APPROVED_AND_LOCKED', actor_id, actor_name, reason, details_json, request_id,
          created_at: new Date(Date.now() + store.payrollPeriodHistory.length),
        });
      } else if (q.includes("'APPROVED', 'APPROVED'")) {
        const [id, period_id, run_id, run_number, from_status, actor_id, actor_name, reason, details_json, request_id] = params;
        store.payrollPeriodHistory.push({
          id, period_id, run_id, run_number, from_status, to_status: 'APPROVED',
          action: 'APPROVED', actor_id, actor_name, reason, details_json, request_id,
          created_at: new Date(Date.now() + store.payrollPeriodHistory.length),
        });
      } else if (q.includes("'LOCKED', 'LOCKED'")) {
        const [id, period_id, run_id, run_number, actor_id, actor_name, reason, details_json, request_id] = params;
        store.payrollPeriodHistory.push({
          id, period_id, run_id, run_number, from_status: 'APPROVED', to_status: 'LOCKED',
          action: 'LOCKED', actor_id, actor_name, reason, details_json, request_id,
          created_at: new Date(Date.now() + store.payrollPeriodHistory.length),
        });
      } else {
        const [id, period_id, run_id, run_number, from_status, actor_id, actor_name, reason, details_json, request_id] = params;
        store.payrollPeriodHistory.push({
          id, period_id, run_id, run_number, from_status, to_status: 'IN_REVIEW',
          action: 'UNLOCKED', actor_id, actor_name, reason, details_json, request_id,
          created_at: new Date(Date.now() + store.payrollPeriodHistory.length),
        });
      }
      return 1;
    }

    if (q.startsWith('UPDATE payroll_runs SET is_current = FALSE')) {
      for (const r of store.payrollRuns) {
        if (r.period_id === params[0]) r.is_current = false;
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

    if (q.startsWith('UPDATE payroll_daily_pay SET status =')) {
      const newStatus = q.includes("'APPROVED'") ? 'APPROVED' : 'LOCKED';
      for (const d of store.payrollDailyPay) {
        if (d.period_id === params[0]) d.status = newStatus;
      }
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
        created_at: existing ? existing.created_at : now, updated_at: now,
      };
      if (existing) Object.assign(existing, rec);
      else store.payrollDailyPay.push(rec);
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_exceptions')) {
      const [id, period_id, run_id, user_id, work_date, attendance_id, shift_id, type, dedup_key, blocking, message] = params;
      const existing = store.payrollExceptions.find(
        (e) => e.period_id === period_id && e.dedup_key === dedup_key
      );
      if (!existing) {
        store.payrollExceptions.push({
          id, period_id, run_id, user_id, work_date, attendance_id, shift_id,
          type, dedup_key, blocking, message, status: 'open',
          owner_id: null, resolution: null, resolution_note: null, adjustment_id: null,
          resolved_by: null, resolved_at: null, request_id: null, created_at: now, updated_at: now,
        });
      }
      return 1;
    }

    if (q.startsWith("UPDATE payroll_exceptions SET status = 'resolved', resolution = 'auto_cleared'")) {
      const ex = store.payrollExceptions.find((e) => e.id === params[1] && e.status === 'open');
      if (ex) {
        ex.status = 'resolved';
        ex.resolution = 'auto_cleared';
      }
      return 1;
    }

    return 1;
  };

  const prismaMock: any = {
    branch: { findMany: async () => store.branches },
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
    shift: { findMany: async () => store.shifts },
    shiftAssignment: {
      findMany: async ({ where }: any) => {
        const ids = where?.user_id?.in || (where?.user_id ? [where.user_id] : null);
        return store.shiftAssignments.filter((a) => !ids || ids.includes(a.user_id));
      },
    },
    attendance: {
      findUnique: async ({ where }: any) =>
        store.attendances.find((a) => a.id === where.id) || null,
      findMany: async ({ where }: any) => {
        const ids = where?.user_id?.in || (where?.user_id ? [where.user_id] : null);
        return store.attendances
          .filter((a) => !ids || ids.includes(a.user_id))
          .map((a) => {
            const s = store.shifts.find((sh) => sh.id === a.shift_id);
            return { ...a, shift: s ? { branch_id: s.branch_id, check_type: s.check_type } : null };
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
    $transaction: async (fn: (tx: any) => Promise<any>) => {
      store.transactionCalls += 1;
      const snapPeriods = JSON.parse(JSON.stringify(store.payrollPeriods));
      const snapDaily = JSON.parse(JSON.stringify(store.payrollDailyPay));
      const snapHist = JSON.parse(JSON.stringify(store.payrollPeriodHistory));
      try {
        return await fn(prismaMock);
      } catch (err) {
        // Atomic rollback
        store.payrollPeriods = snapPeriods;
        store.payrollDailyPay = snapDaily;
        store.payrollPeriodHistory = snapHist;
        throw err;
      }
    },
  };

  return { prisma: prismaMock };
});

import app from '../../app';
import { signAccessToken } from '../../utils/jwt';
import { initPayrollDb, resetPayrollDbInitForTest } from './payroll.db';
import { ensurePeriodForDate } from './payroll.periods';

describe('Payroll Plugin — Simplified 3-Stage Approve-and-Lock & Billing Sync', () => {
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

  beforeEach(async () => {
    store.shiftAssignments = [];
    store.attendances = [];
    store.payrollSettings = [];
    store.payrollEmployeeRates = [];
    store.payrollBranchRates = [];
    store.payrollLeavePayRules = [];
    store.payrollPeriods = [];
    store.payrollRuns = [];
    store.payrollLines = [];
    store.payrollDailyPay = [];
    store.payrollExceptions = [];
    store.payrollAdjustments = [];
    store.payrollPeriodHistory = [];
    store.payrollTickets = [];
    store.payrollTicketMessages = [];
    store.payrollClientContracts = [];
    store.payrollBillingDays = [];
    store.payrollBillingDayHistory = [];
    store.auditLogs = [];
    store.transactionCalls = 0;
    store.failSqlPattern = null;

    resetPayrollDbInitForTest();
    await initPayrollDb();

    // Seed guard rate (£12.00/hr) and client billing contract (12h Mon-Fri @ £20.00/hr)
    store.payrollEmployeeRates.push({
      id: 'rate-guard-1',
      user_id: 'guard-1',
      hourly_rate_pence: 1200,
      overtime_type: 'multiplier',
      overtime_rate_pence: null,
      overtime_multiplier: 1.5,
      effective_from: '2026-01-01',
      effective_from_time: '00:00:00',
      reason: 'Initial rate',
      created_by: 'admin-1',
      request_id: 'seed-rate-1',
      created_at: new Date('2026-01-01T00:00:00Z'),
    });

    store.payrollClientContracts.push({
      id: 'contract-branch-1',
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
      effective_from: '2026-01-01',
      reason: 'Base contract',
      created_by: 'admin-1',
      created_by_name: 'System Admin',
      request_id: 'seed-contract-1',
      created_at: new Date('2026-01-01T00:00:00Z'),
    });
  });

  function seedCompletedMondayShift() {
    store.shiftAssignments.push({
      id: 'sa-1',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      start_date: new Date('2026-12-07T00:00:00.000Z'),
      end_date: new Date('2026-12-07T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    store.attendances.push({
      id: 'att-1',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-12-07T08:00:00.000Z'),
      check_out_at: new Date('2026-12-07T20:00:00.000Z'),
      method: 'gps',
      status: 'checked_out',
      in_lat: 51.5074,
      in_lng: -0.1278,
      out_lat: 51.5074,
      out_lng: -0.1278,
      device_time: new Date('2026-12-07T08:00:00.000Z'),
      server_time: new Date('2026-12-07T08:00:00.000Z'),
      notes: null,
      system_generated: false,
      sync_status: 'synced',
      fraud_flag: false,
    });
  }

  it('1. POST /payroll/periods/:id/approve-and-lock executes in ONE transaction, supports idempotency, and rolls back atomically on error', async () => {
    seedCompletedMondayShift();
    const period = await ensurePeriodForDate('2026-12-07');

    const calcRes = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-1' });
    expect(calcRes.status).toBe(200);
    expect(calcRes.body.data.period.status).toBe('IN_REVIEW');

    // Simulate a DB failure midway through the transaction (on history insert) -> must roll back!
    store.failSqlPattern = 'INSERT INTO payroll_period_history';
    const failRes = await request(app)
      .post(`/payroll/periods/${period.id}/approve-and-lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-fail-tx' });
    expect(failRes.status).toBe(500);
    expect(store.transactionCalls).toBe(1);
    // Period and daily pay must remain completely untouched after rollback
    expect(store.payrollPeriods.find((p) => p.id === period.id)?.status).toBe('IN_REVIEW');
    expect(store.payrollDailyPay.every((d) => d.status !== 'LOCKED')).toBe(true);
    expect(store.payrollPeriodHistory.filter((h) => h.action === 'APPROVED_AND_LOCKED')).toHaveLength(0);

    // Clear failure and run approve-and-lock -> ONE transaction commits period + daily pay + history
    store.failSqlPattern = null;
    const okRes = await request(app)
      .post(`/payroll/periods/${period.id}/approve-and-lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-approve-lock-1' });

    expect(okRes.status).toBe(200);
    expect(store.transactionCalls).toBe(2); // exactly 1 new transaction for the successful call
    expect(okRes.body.data.idempotent_replay).toBe(false);
    expect(okRes.body.data.period.status).toBe('LOCKED');
    expect(okRes.body.data.period.approved_by).toBe('admin-1');
    expect(okRes.body.data.period.approved_at).toBeTruthy();
    expect(okRes.body.data.period.locked_by).toBe('admin-1');
    expect(okRes.body.data.period.locked_at).toBeTruthy();
    expect(store.payrollDailyPay.every((d) => d.status === 'LOCKED')).toBe(true);
    expect(store.payrollPeriodHistory.some((h) => h.action === 'APPROVED_AND_LOCKED')).toBe(true);
    expect(store.auditLogs.some((a) => a.action === 'PAYROLL_PERIOD_APPROVED_AND_LOCKED')).toBe(true);

    // Idempotent replay with same request_id does not invoke another transaction
    const replayRes = await request(app)
      .post(`/payroll/periods/${period.id}/approve-and-lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-approve-lock-1' });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.idempotent_replay).toBe(true);
    expect(store.transactionCalls).toBe(2);
  });

  it('2. Billing shows frozen hours immediately after approve-and-lock and moves them back to Waiting for week approval after reopen', async () => {
    seedCompletedMondayShift();
    const period = await ensurePeriodForDate('2026-12-07');

    // Calculate week (Mon 7 Dec = 12h shift - 30m lunch = 690 mins) -> IN_REVIEW
    const calcRes = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-bill-1' });
    expect(calcRes.status).toBe(200);

    // BEFORE approval: Billing must NOT bill the day; it must show PENDING_APPROVAL + week link metadata
    const beforeBill = await request(app)
      .get('/payroll/billing/summary?client_id=client-1&month=2026-12')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(beforeBill.status).toBe(200);
    const monBefore = beforeBill.body.data.branches[0].days.find(
      (d: any) => d.work_date === '2026-12-07'
    );
    expect(monBefore.worked_minutes).toBe(0);
    expect(monBefore.billable_minutes).toBe(0);
    expect(monBefore.amount_pence).toBe(0);
    expect(monBefore.pending_approval_minutes).toBe(690);
    expect(monBefore.status).toBe('PENDING_APPROVAL');
    expect(monBefore.period_id).toBe(period.id);
    expect(monBefore.period_start_date).toBe('2026-12-07');
    expect(monBefore.period_end_date).toBe('2026-12-13');

    // APPROVE AND LOCK -> Billing immediately shows the exact frozen 690 mins with no extra step
    const approveRes = await request(app)
      .post(`/payroll/periods/${period.id}/approve-and-lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-al-bill-1' });
    expect(approveRes.status).toBe(200);

    const afterBill = await request(app)
      .get('/payroll/billing/summary?client_id=client-1&month=2026-12')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterBill.status).toBe(200);
    const monAfter = afterBill.body.data.branches[0].days.find(
      (d: any) => d.work_date === '2026-12-07'
    );
    expect(monAfter.worked_minutes).toBe(690);
    expect(monAfter.billable_minutes).toBe(690);
    expect(monAfter.pending_approval_minutes).toBe(0);
    expect(monAfter.shortfall_minutes).toBe(30); // 720 contracted - 690 worked
    expect(monAfter.amount_pence).toBe(Math.round((690 / 60) * 2000)); // £230.00 = 23000p
    expect(monAfter.status).toBe('NEEDS_EXPLANATION');

    // REOPEN (unlock) -> Billing immediately moves hours back to Waiting for week approval
    const reopenRes = await request(app)
      .post(`/payroll/periods/${period.id}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-reopen-bill-1', reason: 'Guard reported missing handover' });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.period.status).toBe('IN_REVIEW');

    const afterReopenBill = await request(app)
      .get('/payroll/billing/summary?client_id=client-1&month=2026-12')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterReopenBill.status).toBe(200);
    const monReopened = afterReopenBill.body.data.branches[0].days.find(
      (d: any) => d.work_date === '2026-12-07'
    );
    expect(monReopened.worked_minutes).toBe(0);
    expect(monReopened.billable_minutes).toBe(0);
    expect(monReopened.amount_pence).toBe(0);
    expect(monReopened.pending_approval_minutes).toBe(690);
    expect(monReopened.status).toBe('PENDING_APPROVAL');
    expect(monReopened.period_id).toBe(period.id);
    // Previous approved run stays in payroll_runs history
    expect(store.payrollRuns.filter((r) => r.period_id === period.id).length).toBeGreaterThanOrEqual(1);
  });

  it('3. Summary approval_checklist reasons match POST /approve-and-lock 409 APPROVAL_REFUSED reasons for all blocker types', async () => {
    const period = await ensurePeriodForDate('2026-12-07');

    // A) No calculation run yet
    const sumNoRun = await request(app)
      .get(`/payroll/periods/${period.id}/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    const refNoRun = await request(app)
      .post(`/payroll/periods/${period.id}/approve-and-lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-ref-1' });
    expect(sumNoRun.status).toBe(200);
    expect(refNoRun.status).toBe(409);
    expect(sumNoRun.body.data.approval_checklist.can_approve).toBe(false);
    expect(sumNoRun.body.data.approval_checklist.reasons).toEqual(refNoRun.body.error.details.reasons);
    expect(sumNoRun.body.data.approval_checklist.reasons.map((r: any) => r.code)).toContain('NO_CALCULATION_RUN');

    // B) Blocking exception (missing clock-out) + Open pay query (setting enabled)
    store.payrollSettings[0].block_approval_with_open_queries = true;
    store.shiftAssignments.push({
      id: 'sa-miss',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      start_date: new Date('2026-12-07T00:00:00.000Z'),
      end_date: new Date('2026-12-07T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    store.attendances.push({
      id: 'att-miss',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-12-07T08:00:00.000Z'),
      check_out_at: null, // missing clock-out -> blocking exception
      method: 'gps',
      status: 'checked_in',
      in_lat: 51.5074,
      in_lng: -0.1278,
      out_lat: 51.5074,
      out_lng: -0.1278,
      device_time: new Date('2026-12-07T08:00:00.000Z'),
      server_time: new Date('2026-12-07T08:00:00.000Z'),
      notes: null,
      system_generated: false,
      sync_status: 'synced',
      fraud_flag: false,
    });

    await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-miss' });

    store.payrollTickets.push({
      id: 'tkt-1',
      ticket_number: 'PQ-0001',
      user_id: 'guard-1',
      period_id: period.id,
      work_date: '2026-12-07',
      category: 'missing_hours',
      subject: 'Clock-out missed',
      status: 'OPEN',
      created_at: new Date(),
    });

    const sumBlocked = await request(app)
      .get(`/payroll/periods/${period.id}/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    const refBlocked = await request(app)
      .post(`/payroll/periods/${period.id}/approve-and-lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-ref-2' });

    expect(refBlocked.status).toBe(409);
    expect(sumBlocked.body.data.approval_checklist.blocking_exceptions_count).toBe(1);
    expect(sumBlocked.body.data.approval_checklist.open_queries_count).toBe(1);
    expect(sumBlocked.body.data.approval_checklist.reasons).toEqual(refBlocked.body.error.details.reasons);
    const codes = sumBlocked.body.data.approval_checklist.reasons.map((r: any) => r.code);
    expect(codes).toContain('OPEN_BLOCKING_EXCEPTIONS');
    expect(codes).toContain('OPEN_PAY_QUERIES');

    // C) Source data changed after check (add clock-out & resolve ticket without recalculating)
    store.attendances[0].check_out_at = new Date('2026-12-07T20:00:00.000Z');
    store.payrollExceptions.forEach((e) => (e.status = 'resolved'));
    store.payrollTickets[0].status = 'RESOLVED';

    const sumStale = await request(app)
      .get(`/payroll/periods/${period.id}/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    const refStale = await request(app)
      .post(`/payroll/periods/${period.id}/approve-and-lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-ref-3' });

    expect(refStale.status).toBe(409);
    expect(sumStale.body.data.approval_checklist.data_changed_since_last_check).toBe(true);
    expect(sumStale.body.data.approval_checklist.reasons).toEqual(refStale.body.error.details.reasons);
    expect(sumStale.body.data.approval_checklist.reasons.map((r: any) => r.code)).toContain('SOURCE_DATA_CHANGED');

    // D) Recalculate -> checklist becomes all green and approve-and-lock succeeds
    await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-clean' });

    const sumReady = await request(app)
      .get(`/payroll/periods/${period.id}/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sumReady.body.data.approval_checklist.can_approve).toBe(true);
    expect(sumReady.body.data.approval_checklist.reasons).toEqual([]);

    const approveReady = await request(app)
      .post(`/payroll/periods/${period.id}/approve-and-lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-al-ready' });
    expect(approveReady.status).toBe(200);
    expect(approveReady.body.data.period.status).toBe('LOCKED');
  });

  it('4. Legacy separate approve, lock, and unlock APIs continue to work unchanged', async () => {
    seedCompletedMondayShift();
    const period = await ensurePeriodForDate('2026-12-07');

    await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-leg-calc' });

    const approveRes = await request(app)
      .post(`/payroll/periods/${period.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-leg-approve' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.period.status).toBe('APPROVED');

    const lockRes = await request(app)
      .post(`/payroll/periods/${period.id}/lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-leg-lock' });
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.data.period.status).toBe('LOCKED');

    const unlockNoReason = await request(app)
      .post(`/payroll/periods/${period.id}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-leg-unlock-bad', reason: '' });
    expect(unlockNoReason.status).toBe(400);

    const unlockRes = await request(app)
      .post(`/payroll/periods/${period.id}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-leg-unlock-ok', reason: 'Fix overtime correction' });
    expect(unlockRes.status).toBe(200);
    expect(unlockRes.body.data.period.status).toBe('IN_REVIEW');
  });

  it('5. Enforces admin-only access (403 for guards and managers) on approve-and-lock, summary, and billing', async () => {
    const period = await ensurePeriodForDate('2026-12-07');

    for (const token of [guardToken, managerToken]) {
      const r1 = await request(app)
        .post(`/payroll/periods/${period.id}/approve-and-lock`)
        .set('Authorization', `Bearer ${token}`)
        .send({ request_id: 'req-403-al' });
      expect(r1.status).toBe(403);

      const r2 = await request(app)
        .get(`/payroll/periods/${period.id}/summary`)
        .set('Authorization', `Bearer ${token}`);
      expect(r2.status).toBe(403);

      const r3 = await request(app)
        .get('/payroll/billing/summary?client_id=client-1&month=2026-12')
        .set('Authorization', `Bearer ${token}`);
      expect(r3.status).toBe(403);
    }
  });
});
