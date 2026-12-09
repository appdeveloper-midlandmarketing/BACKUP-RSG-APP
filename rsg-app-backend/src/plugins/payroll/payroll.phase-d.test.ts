import express from 'express';
import request from 'supertest';
import { Role, UserStatus } from '@prisma/client';

interface PhaseDStore {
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
  alerts: any[];
  notifications: any[];
  auditLogs: any[];
}

const store: PhaseDStore = {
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
    {
      id: 'guard-2',
      name: 'Alice Brown',
      email: 'alice@region.com',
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
  alerts: [],
  notifications: [],
  auditLogs: [],
};

jest.mock('../../config/prisma', () => {
  const mockQueryRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    // Settings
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

    // Leave pay rules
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

    // Rates
    if (q.startsWith('SELECT * FROM payroll_employee_rates WHERE user_id IN')) {
      return store.payrollEmployeeRates.filter((r) => params.includes(r.user_id));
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
    if (q.startsWith("SELECT * FROM payroll_periods WHERE start_date > ? AND status = 'OPEN'")) {
      return store.payrollPeriods
        .filter((p) => p.start_date > params[0] && p.status === 'OPEN')
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
        .slice(0, 1);
    }
    if (q.startsWith('SELECT * FROM payroll_periods WHERE id = ?')) {
      return store.payrollPeriods.filter((p) => p.id === params[0]).slice(0, 1);
    }
    if (q.startsWith('SELECT DISTINCT pp.* FROM payroll_periods pp')) {
      const [u1, u2, limit, offset] = params;
      const pIds = new Set<string>();
      for (const d of store.payrollDailyPay) if (d.user_id === u1) pIds.add(d.period_id);
      for (const l of store.payrollLines) if (l.user_id === u2) pIds.add(l.period_id);
      return store.payrollPeriods
        .filter((p) => pIds.has(p.id))
        .sort((a, b) => b.start_date.localeCompare(a.start_date))
        .slice(Number(offset ?? 0), Number(offset ?? 0) + Number(limit ?? 20));
    }
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_periods pp')) {
      return [{ cnt: store.payrollPeriods.length }];
    }
    if (q.startsWith('SELECT pp.* FROM payroll_periods pp')) {
      return [...store.payrollPeriods].sort((a, b) => b.start_date.localeCompare(a.start_date));
    }

    // Period History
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
    if (q.includes('FROM payroll_runs pr') && q.includes('WHERE pr.period_id IN')) {
      return store.payrollRuns
        .filter((r) => params.includes(r.period_id) && r.is_current)
        .map((r) => ({ ...r, calculated_by_name: 'System Admin' }));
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
    if (q.startsWith('SELECT id FROM payroll_lines WHERE user_id = ? AND period_id = ?')) {
      const [uid, pid, wd] = params;
      return store.payrollLines
        .filter((l) => l.user_id === uid && l.period_id === pid && (!wd || l.work_date === wd))
        .slice(0, 1);
    }

    // Daily pay
    if (q.startsWith('SELECT * FROM payroll_daily_pay WHERE period_id = ? AND user_id = ?')) {
      return store.payrollDailyPay
        .filter((d) => d.period_id === params[0] && d.user_id === params[1])
        .sort((a, b) => a.work_date.localeCompare(b.work_date));
    }
    if (q.startsWith('SELECT id FROM payroll_daily_pay WHERE user_id = ? AND period_id = ?')) {
      const [uid, pid, wd] = params;
      return store.payrollDailyPay
        .filter(
          (d) =>
            d.user_id === uid &&
            d.period_id === pid &&
            (!wd || d.work_date === wd) &&
            (Number(d.total_paid_minutes) > 0 ||
              Number(d.unpaid_leave_minutes) > 0 ||
              Number(d.absent_minutes) > 0 ||
              Number(d.total_gross_pence) !== 0 ||
              d.status === 'PENDING_REVIEW' ||
              d.status === 'IN_PROGRESS')
        )
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_daily_pay pdp') && q.includes('pdp.work_date >= ? AND pdp.work_date <= ?')) {
      const [uid, from, to] = params;
      return store.payrollDailyPay
        .filter((d) => d.user_id === uid && d.work_date >= from && d.work_date <= to)
        .sort((a, b) => a.work_date.localeCompare(b.work_date));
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
      if (q.includes('pdp.work_date = ?')) workDate = params[idx++];
      if (q.includes('pdp.work_date >= ?')) fromDate = params[idx++];
      if (q.includes('pdp.work_date <= ?')) toDate = params[idx++];
      if (q.includes('pdp.user_id = ?')) userId = params[idx++];
      if (q.includes('pdp.period_id = ?')) periodId = params[idx++];
      return store.payrollDailyPay
        .filter(
          (d) =>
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
    if (q.startsWith('SELECT id, type, user_id, work_date FROM payroll_exceptions WHERE period_id = ?')) {
      return store.payrollExceptions.filter(
        (e) => e.period_id === params[0] && e.status === 'open' && Boolean(e.blocking)
      );
    }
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
      return store.payrollExceptions.map((e) => ({
        ...e,
        user_name: store.users.find((u) => u.id === e.user_id)?.name || null,
      }));
    }

    // Adjustments
    if (q.startsWith('SELECT id FROM payroll_adjustments WHERE user_id = ? AND period_id = ?')) {
      return store.payrollAdjustments
        .filter((a) => a.user_id === params[0] && a.period_id === params[1])
        .slice(0, 1);
    }
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_adjustments WHERE period_id = ?')) {
      return [{ cnt: store.payrollAdjustments.filter((a) => a.period_id === params[0]).length }];
    }
    if (q.startsWith('SELECT * FROM payroll_adjustments WHERE period_id = ?')) {
      return store.payrollAdjustments.filter((a) => a.period_id === params[0]);
    }
    if (q.includes('FROM payroll_adjustments pa')) {
      let idx = 0;
      let reqId: string | undefined;
      let idFilter: string | undefined;
      let periodId: string | undefined;
      let userId: string | undefined;
      if (q.includes('pa.request_id = ?')) reqId = params[idx++];
      if (q.includes('pa.id = ?')) idFilter = params[idx++];
      if (q.includes('pa.period_id = ?')) periodId = params[idx++];
      if (q.includes('pa.user_id = ?')) userId = params[idx++];
      return store.payrollAdjustments
        .filter(
          (a) =>
            (!reqId || a.request_id === reqId) &&
            (!idFilter || a.id === idFilter) &&
            (!periodId || a.period_id === periodId) &&
            (!userId || a.user_id === userId)
        )
        .map((a) => ({
          ...a,
          user_name: store.users.find((u) => u.id === a.user_id)?.name || null,
          created_by_name: store.users.find((u) => u.id === a.created_by)?.name || null,
        }));
    }

    // Tickets
    if (q.startsWith("SELECT id, ticket_number, status FROM payroll_tickets WHERE period_id = ? AND status != 'RESOLVED'")) {
      return store.payrollTickets.filter(
        (t) => t.period_id === params[0] && t.status !== 'RESOLVED'
      );
    }
    if (q.startsWith('SELECT COUNT(*) AS cnt FROM payroll_tickets WHERE period_id = ? AND user_id = ?')) {
      return [
        {
          cnt: store.payrollTickets.filter(
            (t) => t.period_id === params[0] && t.user_id === params[1] && t.status !== 'RESOLVED'
          ).length,
        },
      ];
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
    if (q.startsWith('SELECT period_id, COUNT(*) AS cnt FROM payroll_tickets')) {
      const counts = new Map<string, number>();
      for (const t of store.payrollTickets) {
        if (params.includes(t.period_id) && t.status !== 'RESOLVED') {
          counts.set(t.period_id, (counts.get(t.period_id) || 0) + 1);
        }
      }
      return Array.from(counts.entries()).map(([period_id, cnt]) => ({ period_id, cnt }));
    }
    if (q.startsWith('SELECT pt.period_id, pt.status, pp.start_date, pp.end_date FROM payroll_tickets pt')) {
      return store.payrollTickets.map((t) => {
        const pp = store.payrollPeriods.find((p) => p.id === t.period_id);
        return {
          period_id: t.period_id,
          status: t.status,
          start_date: pp?.start_date || '',
          end_date: pp?.end_date || '',
        };
      });
    }
    if (q.startsWith('SELECT id FROM payroll_tickets WHERE request_id = ?')) {
      return store.payrollTickets
        .filter((t) => t.request_id === params[0])
        .map((t) => ({ id: t.id }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_tickets pt') && q.includes('WHERE pt.id = ?')) {
      return store.payrollTickets
        .filter((t) => t.id === params[0])
        .map((t) => {
          const pp = store.payrollPeriods.find((p) => p.id === t.period_id);
          return {
            ...t,
            period_start_date: pp?.start_date || null,
            period_end_date: pp?.end_date || null,
            user_name: store.users.find((u) => u.id === t.user_id)?.name || null,
            owner_name: t.owner_id ? store.users.find((u) => u.id === t.owner_id)?.name || null : null,
            resolved_by_name: t.resolved_by
              ? store.users.find((u) => u.id === t.resolved_by)?.name || null
              : null,
          };
        })
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_tickets pt')) {
      let idx = 0;
      let userId: string | undefined;
      let status: string | undefined;
      let category: string | undefined;
      let periodId: string | undefined;
      let ownerId: string | undefined;
      const condMatches = q.matchAll(/pt\.(user_id|status|category|period_id|owner_id) = \?/g);
      for (const m of condMatches) {
        const val = params[idx++];
        if (m[1] === 'user_id') userId = val;
        else if (m[1] === 'status') status = val;
        else if (m[1] === 'category') category = val;
        else if (m[1] === 'period_id') periodId = val;
        else if (m[1] === 'owner_id') ownerId = val;
      }
      return store.payrollTickets
        .filter(
          (t) =>
            (!userId || t.user_id === userId) &&
            (!status || t.status === status) &&
            (!category || t.category === category) &&
            (!periodId || t.period_id === periodId) &&
            (!ownerId || t.owner_id === ownerId)
        )
        .map((t) => {
          const pp = store.payrollPeriods.find((p) => p.id === t.period_id);
          return {
            ...t,
            period_start_date: pp?.start_date || null,
            period_end_date: pp?.end_date || null,
            user_name: store.users.find((u) => u.id === t.user_id)?.name || null,
            owner_name: t.owner_id ? store.users.find((u) => u.id === t.owner_id)?.name || null : null,
            resolved_by_name: t.resolved_by
              ? store.users.find((u) => u.id === t.resolved_by)?.name || null
              : null,
            message_count: store.payrollTicketMessages.filter((m) => m.ticket_id === t.id).length,
          };
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    // Ticket Messages
    if (q.startsWith('SELECT id FROM payroll_ticket_messages WHERE request_id = ?')) {
      return store.payrollTicketMessages
        .filter((m) => m.request_id === params[0])
        .map((m) => ({ id: m.id }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_ticket_messages ptm') && q.includes('WHERE ptm.request_id = ?')) {
      return store.payrollTicketMessages
        .filter((m) => m.request_id === params[0])
        .map((m) => ({
          ...m,
          author_name: store.users.find((u) => u.id === m.author_id)?.name || null,
        }))
        .slice(0, 1);
    }
    if (q.includes('FROM payroll_ticket_messages ptm') && q.includes('WHERE ptm.ticket_id = ?')) {
      return store.payrollTicketMessages
        .filter((m) => m.ticket_id === params[0])
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        .map((m) => ({
          ...m,
          author_name: store.users.find((u) => u.id === m.author_id)?.name || null,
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

    if (q.startsWith('INSERT INTO payroll_settings')) {
      const [
        id, version, pay_frequency, week_start_day, month_start_day, timezone, currency,
        daily_pay_generation_time, query_reopen_days, block_approval_with_open_queries,
        overtime_mode, default_overtime_type, default_overtime_rate_pence, default_overtime_multiplier,
        night_premium_enabled, night_premium_type, night_premium_rate_pence, night_premium_multiplier,
        night_window_start, night_window_end,
        weekend_premium_enabled, weekend_premium_type, weekend_premium_rate_pence, weekend_premium_multiplier,
        weekend_days,
        bank_holiday_premium_enabled, bank_holiday_premium_type, bank_holiday_premium_rate_pence, bank_holiday_premium_multiplier,
        bank_holiday_dates, blocking_exception_types, changed_by, reason, request_id,
      ] = params;
      store.payrollSettings.push({
        id, version, pay_frequency, week_start_day, month_start_day, timezone, currency,
        daily_pay_generation_time, query_reopen_days, block_approval_with_open_queries,
        overtime_mode, default_overtime_type, default_overtime_rate_pence, default_overtime_multiplier,
        night_premium_enabled, night_premium_type, night_premium_rate_pence, night_premium_multiplier,
        night_window_start, night_window_end,
        weekend_premium_enabled, weekend_premium_type, weekend_premium_rate_pence, weekend_premium_multiplier,
        weekend_days,
        bank_holiday_premium_enabled, bank_holiday_premium_type, bank_holiday_premium_rate_pence, bank_holiday_premium_multiplier,
        bank_holiday_dates, blocking_exception_types, changed_by, reason, request_id,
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
    if (q.startsWith('UPDATE payroll_periods SET data_changed_after_approval = TRUE')) {
      const [detailsJson, periodId] = params;
      const p = store.payrollPeriods.find((x) => x.id === periodId);
      if (p) {
        p.data_changed_after_approval = true;
        p.data_changed_details = detailsJson;
        p.data_changed_detected_at = now;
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
      } else {
        // approve / lock / unlock (to_status is literal SQL string)
        const toStatus = q.includes("'APPROVED', 'APPROVED'")
          ? 'APPROVED'
          : q.includes("'LOCKED', 'LOCKED'")
          ? 'LOCKED'
          : 'IN_REVIEW';
        const action =
          toStatus === 'APPROVED'
            ? 'APPROVED'
            : toStatus === 'LOCKED'
            ? 'LOCKED'
            : 'UNLOCKED';
        if (action === 'LOCKED') {
          const [id, period_id, run_id, run_number, actor_id, actor_name, reason, details_json, request_id] = params;
          store.payrollPeriodHistory.push({
            id, period_id, run_id, run_number, from_status: 'APPROVED', to_status: 'LOCKED',
            action: 'LOCKED', actor_id, actor_name, reason, details_json, request_id,
            created_at: new Date(Date.now() + store.payrollPeriodHistory.length),
          });
        } else {
          const [id, period_id, run_id, run_number, from_status, actor_id, actor_name, reason, details_json, request_id] = params;
          store.payrollPeriodHistory.push({
            id, period_id, run_id, run_number, from_status, to_status: toStatus,
            action, actor_id, actor_name, reason, details_json, request_id,
            created_at: new Date(Date.now() + store.payrollPeriodHistory.length),
          });
        }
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

    if (q.startsWith('UPDATE payroll_exceptions SET status = ?')) {
      const [status, ownerId, resolution, resolutionNote, adjustmentId, resolvedBy, requestId, exId] = params;
      const ex = store.payrollExceptions.find((e) => e.id === exId);
      if (ex) {
        ex.status = status;
        if (ownerId !== null && ownerId !== undefined) ex.owner_id = ownerId;
        ex.resolution = resolution;
        ex.resolution_note = resolutionNote;
        if (adjustmentId) ex.adjustment_id = adjustmentId;
        ex.resolved_by = resolvedBy;
        ex.resolved_at = now;
        ex.request_id = requestId;
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_adjustments')) {
      const [
        id, period_id, original_period_id, user_id, work_date, attendance_id,
        type, minutes, amount_pence, payable_start_at, payable_end_at,
        reason, created_by, reverses_id, request_id,
      ] = params;
      store.payrollAdjustments.push({
        id, period_id, original_period_id, user_id, work_date, attendance_id,
        type, minutes, amount_pence, payable_start_at, payable_end_at,
        reason, created_by, reverses_id: reverses_id ?? null, request_id,
        created_at: new Date(Date.now() + store.payrollAdjustments.length),
      });
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_tickets')) {
      const [id, ticket_number, user_id, period_id, work_date, category, subject, alert_id, request_id] = params;
      store.payrollTickets.push({
        id, ticket_number, user_id, period_id, work_date, category, subject,
        status: 'OPEN', owner_id: null, resolution_outcome: null, resolution_note: null,
        linked_adjustment_id: null, resolved_by: null, resolved_at: null,
        reopened_at: null, reopen_count: 0, alert_id, request_id,
        created_at: now, updated_at: now,
      });
      return 1;
    }

    if (q.startsWith('UPDATE payroll_tickets SET owner_id = ?, status = ?')) {
      const [ownerId, status, ticketId] = params;
      const t = store.payrollTickets.find((x) => x.id === ticketId);
      if (t) {
        t.owner_id = ownerId;
        t.status = status;
        t.updated_at = now;
      }
      return 1;
    }
    if (q.startsWith("UPDATE payroll_tickets SET status = 'ANSWERED'")) {
      const t = store.payrollTickets.find((x) => x.id === params[0]);
      if (t) t.status = 'ANSWERED';
      return 1;
    }
    if (q.startsWith("UPDATE payroll_tickets SET status = 'IN_REVIEW'")) {
      const t = store.payrollTickets.find((x) => x.id === params[0]);
      if (t) t.status = 'IN_REVIEW';
      return 1;
    }
    if (q.startsWith("UPDATE payroll_tickets SET status = 'REOPENED'")) {
      const t = store.payrollTickets.find((x) => x.id === params[0]);
      if (t) {
        t.status = 'REOPENED';
        t.reopened_at = now;
        t.reopen_count = Number(t.reopen_count ?? 0) + 1;
      }
      return 1;
    }
    if (q.startsWith("UPDATE payroll_tickets SET status = 'RESOLVED'")) {
      const [outcome, note, linkedAdjId, resolvedBy, ticketId] = params;
      const t = store.payrollTickets.find((x) => x.id === ticketId);
      if (t) {
        t.status = 'RESOLVED';
        t.resolution_outcome = outcome;
        t.resolution_note = note;
        t.linked_adjustment_id = linkedAdjId;
        t.resolved_by = resolvedBy;
        t.resolved_at = now;
      }
      return 1;
    }

    if (q.startsWith('INSERT INTO payroll_ticket_messages')) {
      const role = q.includes("'guard'") ? 'guard' : 'admin';
      const [id, ticket_id, author_id, body, attachments_json, request_id] = params;
      store.payrollTicketMessages.push({
        id, ticket_id, author_id, author_role: role, body, attachments_json, request_id,
        created_at: new Date(Date.now() + store.payrollTicketMessages.length),
      });
      return 1;
    }

    return 1;
  };

  return {
    prisma: {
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
      alert: {
        create: async ({ data }: any) => {
          store.alerts.push(data);
          return data;
        },
        updateMany: async ({ where, data }: any) => {
          for (const a of store.alerts) {
            if (a.id === where.id) Object.assign(a, data);
          }
          return { count: 1 };
        },
      },
      notification: {
        create: async ({ data }: any) => {
          store.notifications.push(data);
          return data;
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
import { ensurePeriodForDate } from './payroll.periods';
import { registerPluginRoutes, initPluginDatabases, initPluginJobs } from '../index';

describe('Payroll Plugin — Phase D (Approve, Lock, Unlock, Guard Pay & Tickets)', () => {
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

  const guard1Token = signAccessToken({
    sub: 'guard-1',
    email: 'ravi@region.com',
    role: Role.employee,
    branch_id: 'branch-1',
    managerial_access: false,
  });

  const guard2Token = signAccessToken({
    sub: 'guard-2',
    email: 'alice@region.com',
    role: Role.employee,
    branch_id: 'branch-1',
    managerial_access: false,
  });

  const resetState = async () => {
    store.shiftAssignments = [];
    store.attendances = [];
    store.payrollSettings = [];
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
    store.alerts = [];
    store.notifications = [];
    store.auditLogs = [];
    resetPayrollDbInitForTest();
    await initPayrollDb();
  };

  beforeEach(async () => {
    await resetState();
  });

  it('1. Approve refused when no run, open blocking exception, source data changed, or open query when setting is on', async () => {
    const period = await ensurePeriodForDate('2026-11-30');

    // (a) No run yet -> refused with NO_CALCULATION_RUN
    const noRun = await request(app)
      .post(`/payroll/periods/${period.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-app-norun' });
    expect(noRun.status).toBe(409);
    expect(noRun.body.error.code).toBe('APPROVAL_REFUSED');
    expect(noRun.body.error.details.reasons.some((r: any) => r.code === 'NO_CALCULATION_RUN')).toBe(true);

    // Add missing-clock-out attendance + calculate -> open blocking exception
    store.shiftAssignments.push({
      id: 'sa-1',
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
      check_out_at: null,
      method: 'gps',
      status: 'checked_in',
      sync_status: 'synced',
      system_generated: false,
      in_lat: 51.5074,
      in_lng: -0.1278,
      device_time: new Date('2026-11-30T08:00:00.000Z'),
      server_time: new Date('2026-11-30T08:00:00.000Z'),
      notes: null,
    });

    await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-ex' });

    // (b) Open blocking exception -> refused
    const exRefused = await request(app)
      .post(`/payroll/periods/${period.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-app-ex' });
    expect(exRefused.status).toBe(409);
    expect(exRefused.body.error.details.reasons.some((r: any) => r.code === 'OPEN_BLOCKING_EXCEPTIONS')).toBe(true);

    // Fix attendance clock-out WITHOUT recalculating yet -> SOURCE_DATA_CHANGED
    store.attendances[0].check_out_at = new Date('2026-11-30T20:00:00.000Z');
    store.attendances[0].status = 'present';
    store.payrollExceptions[0].status = 'resolved';

    const changedRefused = await request(app)
      .post(`/payroll/periods/${period.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-app-changed' });
    expect(changedRefused.status).toBe(409);
    expect(changedRefused.body.error.details.reasons.some((r: any) => r.code === 'SOURCE_DATA_CHANGED')).toBe(true);

    // Recalculate cleanly
    const calcClean = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-clean' });
    expect(calcClean.status).toBe(200);

    // Turn on block_approval_with_open_queries & guard raises an open query
    await request(app)
      .put('/payroll/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-set-block-queries',
        pay_frequency: 'weekly',
        week_start_day: 'monday',
        month_start_day: 1,
        timezone: 'Europe/London',
        currency: 'GBP',
        daily_pay_generation_time: '06:00',
        query_reopen_days: 7,
        block_approval_with_open_queries: true,
        overtime_mode: 'after_scheduled_end',
        default_overtime: { type: 'multiplier', rate_pence: null, multiplier: 1.5 },
        night_premium: { enabled: true, type: 'multiplier', rate_pence: null, multiplier: 1.0, window_start: '22:00', window_end: '06:00' },
        weekend_premium: { enabled: true, type: 'multiplier', rate_pence: null, multiplier: 1.0, days: ['saturday', 'sunday'] },
        bank_holiday_premium: { enabled: true, type: 'multiplier', rate_pence: null, multiplier: 1.0, dates: [] },
        blocking_exception_types: ['missing_clock_out', 'no_pay_rate'],
      });

    // Recalculate with new settings hash
    await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-after-settings' });

    const ticketRes = await request(app)
      .post('/payroll/me/tickets')
      .set('Authorization', `Bearer ${guard1Token}`)
      .send({
        request_id: 'req-guard-q-block',
        category: 'wrong rate',
        work_date: '2026-11-30',
        message: 'Checking my rate',
      });
    expect(ticketRes.status).toBe(201);

    // (c) Open query + setting ON -> refused with OPEN_PAY_QUERIES
    const queryRefused = await request(app)
      .post(`/payroll/periods/${period.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-app-query' });
    expect(queryRefused.status).toBe(409);
    expect(queryRefused.body.error.details.reasons.some((r: any) => r.code === 'OPEN_PAY_QUERIES')).toBe(true);

    // Resolve the query -> approval now succeeds!
    await request(app)
      .post(`/payroll/tickets/${ticketRes.body.data.ticket.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-res-q-block',
        outcome: 'NO_CHANGE',
        note: 'Rate confirmed £12.00/hr',
      });

    const approveOk = await request(app)
      .post(`/payroll/periods/${period.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-app-ok', reason: 'All clean' });
    expect(approveOk.status).toBe(200);
    expect(approveOk.body.data.period.status).toBe('APPROVED');
  });

  it('2. Approve & lock freeze numbers; post-approval attendance edits set data_changed_after_approval without changing frozen numbers; locked period refuses changes; unlock needs reason & keeps history', async () => {
    const period = await ensurePeriodForDate('2026-11-30');
    const nextPeriod = await ensurePeriodForDate('2026-12-07');

    store.shiftAssignments.push({
      id: 'sa-1',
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

    await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-1' });

    const approveRes = await request(app)
      .post(`/payroll/periods/${period.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-approve-1', reason: 'Approved' });
    expect(approveRes.status).toBe(200);

    // Daily records are now APPROVED
    const guardDaysApproved = await request(app)
      .get('/payroll/me/days?from=2026-11-30&to=2026-11-30')
      .set('Authorization', `Bearer ${guard1Token}`);
    expect(guardDaysApproved.status).toBe(200);
    expect(guardDaysApproved.body.data.days[0].status).toBe('APPROVED');
    expect(guardDaysApproved.body.data.days[0].amount_pence).toBe(13800);

    // Lock period (only from APPROVED)
    const lockRes = await request(app)
      .post(`/payroll/periods/${period.id}/lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-lock-1', reason: 'Exported to Sage' });
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.data.period.status).toBe('LOCKED');

    // Locked period refuses recalculate & daily generate
    const recalcLocked = await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-recalc-locked' });
    expect(recalcLocked.status).toBe(409);
    expect(recalcLocked.body.error.code).toBe('PERIOD_LOCKED');

    const dailyLocked = await request(app)
      .post('/payroll/daily/generate?date=2026-11-30')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-daily-locked' });
    expect(dailyLocked.status).toBe(409);

    // Attendance is edited AFTER approve/lock (e.g., check_out changed to 21:00)
    store.attendances[0].check_out_at = new Date('2026-11-30T21:00:00.000Z');

    // Reading period summary detects change & sets flag, while frozen numbers stay 13800p!
    const summaryAfterEdit = await request(app)
      .get(`/payroll/periods/${period.id}/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summaryAfterEdit.status).toBe(200);
    expect(summaryAfterEdit.body.data.period.data_changed_after_approval).toBe(true);
    expect(summaryAfterEdit.body.data.period.data_changed_details.length).toBeGreaterThan(0);
    expect(summaryAfterEdit.body.data.weekly_total_pence).toBe(13800);

    // Unlock requires a reason
    const unlockNoReason = await request(app)
      .post(`/payroll/periods/${period.id}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-unlock-bad', reason: '' });
    expect(unlockNoReason.status).toBe(400);

    // Unlock with reason -> back to IN_REVIEW, daily records PROVISIONAL, new run revision #2, old run #1 preserved
    const unlockOk = await request(app)
      .post(`/payroll/periods/${period.id}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-unlock-ok', reason: 'Supervisor approved extra hour' });
    expect(unlockOk.status).toBe(200);
    expect(unlockOk.body.data.period.status).toBe('IN_REVIEW');
    expect(unlockOk.body.data.new_run_number).toBe(2);

    const histRes = await request(app)
      .get(`/payroll/periods/${period.id}/history`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.runs.length).toBe(2);
    expect(histRes.body.data.history.some((h: any) => h.action === 'UNLOCKED' && h.reason === 'Supervisor approved extra hour')).toBe(true);

    const guardDaysAfterUnlock = await request(app)
      .get('/payroll/me/days?from=2026-11-30&to=2026-11-30')
      .set('Authorization', `Bearer ${guard1Token}`);
    expect(guardDaysAfterUnlock.body.data.days[0].status).toBe('PROVISIONAL');
    expect(guardDaysAfterUnlock.body.data.days[0].amount_pence).toBe(15600);
    expect(nextPeriod.id).toBeTruthy();
  });

  it('3. Guard own-pay isolation & PENDING_REVIEW display (never final zero); guard cannot read or query another guard', async () => {
    const period = await ensurePeriodForDate('2026-11-30');

    store.shiftAssignments.push({
      id: 'sa-1',
      shift_id: 'shift-day',
      user_id: 'guard-1',
      start_date: new Date('2026-11-30T00:00:00.000Z'),
      end_date: new Date('2026-12-01T00:00:00.000Z'),
      excluded_dates: [],
      days_of_week: null,
    });
    // Mon: complete, Tue: missing clock-out (PENDING_REVIEW)
    store.attendances.push(
      {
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
      },
      {
        id: 'att-tue',
        user_id: 'guard-1',
        shift_id: 'shift-day',
        check_in_at: new Date('2026-12-01T08:00:00.000Z'),
        check_out_at: null,
        method: 'gps',
        status: 'checked_in',
        sync_status: 'synced',
        system_generated: false,
        in_lat: 51.5074,
        in_lng: -0.1278,
        device_time: new Date('2026-12-01T08:00:00.000Z'),
        server_time: new Date('2026-12-01T08:00:00.000Z'),
        notes: null,
      }
    );

    await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-guard-view' });

    const myDays = await request(app)
      .get('/payroll/me/days?from=2026-11-30&to=2026-12-01')
      .set('Authorization', `Bearer ${guard1Token}`);
    expect(myDays.status).toBe(200);
    expect(myDays.body.data.days[0].status_chip).toBe('PROVISIONAL');
    expect(myDays.body.data.days[0].amount_pence).toBe(13800);
    // Tuesday held back by missing clock-out -> PENDING_REVIEW, amount_pence is null (never final 0!)
    expect(myDays.body.data.days[1].status_chip).toBe('PENDING_REVIEW');
    expect(myDays.body.data.days[1].is_pending_review).toBe(true);
    expect(myDays.body.data.days[1].amount_pence).toBeNull();

    const myPeriodDetail = await request(app)
      .get(`/payroll/me/periods/${period.id}`)
      .set('Authorization', `Bearer ${guard1Token}`);
    expect(myPeriodDetail.status).toBe(200);
    expect(myPeriodDetail.body.data.days.length).toBe(7);

    // Guard-2 cannot read Guard-1's pay (403)
    const crossRead1 = await request(app)
      .get('/payroll/me/days?user_id=guard-1')
      .set('Authorization', `Bearer ${guard2Token}`);
    expect(crossRead1.status).toBe(403);

    const crossRead2 = await request(app)
      .get(`/payroll/me/periods/${period.id}?user_id=guard-1`)
      .set('Authorization', `Bearer ${guard2Token}`);
    expect(crossRead2.status).toBe(403);

    // Guard-2 cannot raise a query about Guard-1's day/period (403)
    const crossTicket = await request(app)
      .post('/payroll/me/tickets')
      .set('Authorization', `Bearer ${guard2Token}`)
      .send({
        request_id: 'req-cross-ticket',
        category: 'missing_hours',
        work_date: '2026-11-30',
        message: 'Trying to query another guard day',
      });
    expect(crossTicket.status).toBe(403);
  });

  it('4. Pay queries lifecycle: alerts, guard notifications, immutable messages, reopen window, locked-period adjustment routing, and admin filters', async () => {
    const period = await ensurePeriodForDate('2026-11-30');
    const nextOpenPeriod = await ensurePeriodForDate('2026-12-07');

    store.shiftAssignments.push({
      id: 'sa-1',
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

    await request(app)
      .post(`/payroll/periods/${period.id}/calculate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-calc-tkt' });

    // Lock the period so we also verify locked-period adjustment routing on ticket resolution
    await request(app)
      .post(`/payroll/periods/${period.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-app-tkt' });
    await request(app)
      .post(`/payroll/periods/${period.id}/lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-lock-tkt' });

    // 1. Guard raises a query -> creates Alert in Alerts Queue
    const createTkt = await request(app)
      .post('/payroll/me/tickets')
      .set('Authorization', `Bearer ${guard1Token}`)
      .send({
        request_id: 'req-tkt-1',
        category: 'overtime not paid',
        work_date: '2026-11-30',
        message: 'Worked 30 mins overtime after handover.',
      });
    expect(createTkt.status).toBe(201);
    const ticketId = createTkt.body.data.ticket.id;
    expect(createTkt.body.data.ticket.status).toBe('OPEN');
    expect(store.alerts.length).toBe(1);
    expect(store.alerts[0].type).toBe('payroll_query');

    // Guard-2 cannot read Guard-1's ticket (403)
    const guard2Read = await request(app)
      .get(`/payroll/me/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${guard2Token}`);
    expect(guard2Read.status).toBe(403);

    // 2. Admin summary & filters
    const sumRes = await request(app)
      .get('/payroll/tickets/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.data.total_open_count).toBe(1);

    const filterRes = await request(app)
      .get(`/payroll/tickets?status=OPEN&category=overtime_not_paid&user_id=guard-1&period_id=${period.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(filterRes.status).toBe(200);
    expect(filterRes.body.data.length).toBe(1);

    // 3. Admin assigns & replies -> status ANSWERED + guard notification sent
    await request(app)
      .patch(`/payroll/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-assign-tkt', owner_id: 'admin-1', status: 'IN_REVIEW' });

    const adminReply = await request(app)
      .post(`/payroll/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-admin-reply-1', message: 'Verified handover log, approving 30m.' });
    expect(adminReply.status).toBe(201);
    expect(adminReply.body.data.ticket.status).toBe('ANSWERED');
    expect(store.notifications.some((n) => n.user_id === 'guard-1' && n.type === 'payroll_query_reply')).toBe(true);

    // Messages cannot be edited or deleted
    const msgId = adminReply.body.data.message.id;
    expect(
      (await request(app).patch(`/payroll/tickets/${ticketId}/messages/${msgId}`).set('Authorization', `Bearer ${adminToken}`).send({})).status
    ).toBe(404);
    expect(
      (await request(app).delete(`/payroll/tickets/${ticketId}/messages/${msgId}`).set('Authorization', `Bearer ${adminToken}`)).status
    ).toBe(404);

    // 4. Admin resolves with ADJUSTMENT_CREATED on a LOCKED period -> must link adjustment & route to next OPEN period!
    const badResolve = await request(app)
      .post(`/payroll/tickets/${ticketId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-resolve-bad',
        outcome: 'ADJUSTMENT_CREATED',
        note: 'Missing adjustment link',
      });
    expect(badResolve.status).toBe(400);

    const resolveOk = await request(app)
      .post(`/payroll/tickets/${ticketId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        request_id: 'req-resolve-ok',
        outcome: 'ADJUSTMENT_CREATED',
        note: 'Added 30 min overtime (£9.00).',
        create_adjustment: {
          type: 'PREVIOUS_PERIOD_CORRECTION',
          minutes: 30,
          amount_pence: 900,
        },
      });
    expect(resolveOk.status).toBe(200);
    expect(resolveOk.body.data.ticket.status).toBe('RESOLVED');
    expect(resolveOk.body.data.linked_adjustment.period_id).toBe(nextOpenPeriod.id);
    expect(resolveOk.body.data.linked_adjustment.routed_to_next_open_period).toBe(true);
    expect(resolveOk.body.data.ticket.resolution_note).toContain('next open period');
    expect(store.notifications.some((n) => n.user_id === 'guard-1' && n.type === 'payroll_query_resolved')).toBe(true);

    // 5. Reopen within window succeeds
    const reopenOk = await request(app)
      .post(`/payroll/me/tickets/${ticketId}/reopen`)
      .set('Authorization', `Bearer ${guard1Token}`)
      .send({ request_id: 'req-reopen-1', reason: 'Still missing night uplift' });
    expect(reopenOk.status).toBe(200);
    expect(reopenOk.body.data.ticket.status).toBe('REOPENED');

    // Re-resolve and simulate resolved_at 10 days ago (> 7 day window) -> reopen refused!
    await request(app)
      .post(`/payroll/tickets/${ticketId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ request_id: 'req-resolve-2', outcome: 'NO_CHANGE', note: 'Night uplift not applicable' });
    store.payrollTickets[0].resolved_at = new Date(Date.now() - 10 * 86400000);

    const reopenExpired = await request(app)
      .post(`/payroll/me/tickets/${ticketId}/reopen`)
      .set('Authorization', `Bearer ${guard1Token}`)
      .send({ request_id: 'req-reopen-expired', reason: 'Too late' });
    expect(reopenExpired.status).toBe(409);
    expect(reopenExpired.body.error.code).toBe('REOPEN_WINDOW_EXPIRED');
  });

  it('5. Non-admin gets 403 on all Phase D admin routes, and disabling plugin unmounts all /payroll routes', async () => {
    const period = await ensurePeriodForDate('2026-11-30');

    for (const token of [guard1Token, managerToken]) {
      expect((await request(app).post(`/payroll/periods/${period.id}/approve`).set('Authorization', `Bearer ${token}`).send({ request_id: 'r1' })).status).toBe(403);
      expect((await request(app).post(`/payroll/periods/${period.id}/lock`).set('Authorization', `Bearer ${token}`).send({ request_id: 'r2' })).status).toBe(403);
      expect((await request(app).post(`/payroll/periods/${period.id}/unlock`).set('Authorization', `Bearer ${token}`).send({ request_id: 'r3', reason: 'x' })).status).toBe(403);
      expect((await request(app).get(`/payroll/periods/${period.id}/history`).set('Authorization', `Bearer ${token}`)).status).toBe(403);
      expect((await request(app).get('/payroll/tickets').set('Authorization', `Bearer ${token}`)).status).toBe(403);
      expect((await request(app).get('/payroll/tickets/summary').set('Authorization', `Bearer ${token}`)).status).toBe(403);
      expect((await request(app).patch('/payroll/tickets/t1').set('Authorization', `Bearer ${token}`).send({ request_id: 'r4', status: 'IN_REVIEW' })).status).toBe(403);
      expect((await request(app).post('/payroll/tickets/t1/resolve').set('Authorization', `Bearer ${token}`).send({ request_id: 'r5', outcome: 'NO_CHANGE', note: 'x' })).status).toBe(403);
    }

    // Plugin off switch
    const originalEnabled = payrollPlugin.enabled;
    try {
      payrollPlugin.enabled = false;
      const isolatedApp = express();
      isolatedApp.get('/health', (_req, res) => res.status(200).json({ ok: true }));
      registerPluginRoutes(isolatedApp);
      isolatedApp.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND' } }));

      expect((await request(isolatedApp).get('/health')).status).toBe(200);
      expect((await request(isolatedApp).get('/payroll/me/days').set('Authorization', `Bearer ${guard1Token}`)).status).toBe(404);
      expect((await request(isolatedApp).get('/payroll/tickets').set('Authorization', `Bearer ${adminToken}`)).status).toBe(404);
      await expect(initPluginDatabases()).resolves.toBeUndefined();
      await expect(initPluginJobs()).resolves.toBeUndefined();
    } finally {
      payrollPlugin.enabled = originalEnabled;
    }
  });
});
