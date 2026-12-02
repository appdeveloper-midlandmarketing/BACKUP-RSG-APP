import * as XLSX from 'xlsx';
import request from 'supertest';
import { Role, UserStatus } from '@prisma/client';
import {
  computeShiftWindowInTimezone,
  computeWorkedHoursForDay,
  getLocalPartsInTimezone,
  getWeekRange,
  zonedLocalToUtc,
} from './timesheets.timezone';
import {
  generateTimesheetsCsv,
  generateTimesheetsExcel,
  TIMESHEET_EXPORT_LABEL,
} from './timesheets.export';
import type { Timesheet } from './types';

// ──────────────────────────────────────────────────────────────────────────
// In-Memory Prisma Store for Full Express + Middleware + Service Tests
// ──────────────────────────────────────────────────────────────────────────

interface MockStore {
  branches: any[];
  users: any[];
  shifts: any[];
  shiftAssignments: any[];
  attendances: any[];
  leaveRequests: any[];
  leaveTypes: any[];
  timesheets: any[];
  timesheetDays: any[];
  timesheetCorrections: any[];
  timesheetHistory: any[];
  idempotencyKeys: any[];
  auditLogs: any[];
}

const store: MockStore = {
  branches: [
    { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    { id: 'branch-2', name: 'Manchester Site', timezone: 'Europe/London' },
  ],
  users: [
    {
      id: 'guard-1',
      name: 'John Smith',
      email: 'guard1@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: false,
      branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    },
    {
      id: 'guard-2',
      name: 'Alice Brown',
      email: 'guard2@region.com',
      role: Role.employee,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: false,
      branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    },
    {
      id: 'manager-1',
      name: 'Sarah Connor',
      email: 'manager1@region.com',
      role: Role.manager,
      status: UserStatus.active,
      branch_id: 'branch-1',
      managerial_access: true,
      branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    },
    {
      id: 'manager-2',
      name: 'Bob North',
      email: 'manager2@region.com',
      role: Role.manager,
      status: UserStatus.active,
      branch_id: 'branch-2',
      managerial_access: true,
      branch: { id: 'branch-2', name: 'Manchester Site', timezone: 'Europe/London' },
    },
    {
      id: 'guard-suspended',
      name: 'Suspended Guard',
      email: 'suspended@region.com',
      role: Role.employee,
      status: UserStatus.suspended,
      branch_id: 'branch-1',
      managerial_access: false,
      branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    },
  ],
  shifts: [
    {
      id: 'shift-day',
      branch_id: 'branch-1',
      name: 'Day Gate Shift',
      start_time: '08:00',
      end_time: '16:00',
      lunch_deduction_minutes: 30,
      overtime_enabled: true,
      overtime_limit_hours: 4,
      deleted_at: null,
      branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
    },
  ],
  shiftAssignments: [
    {
      id: 'assign-1',
      shift_id: 'shift-day',
      user_id: 'guard-1',
      start_date: new Date('2026-11-01T00:00:00.000Z'),
      end_date: null,
      excluded_dates: ['2026-11-26'],
      days_of_week: [1, 2, 3, 4, 5],
      shift: {
        id: 'shift-day',
        branch_id: 'branch-1',
        name: 'Day Gate Shift',
        start_time: '08:00',
        end_time: '16:00',
        lunch_deduction_minutes: 30,
        overtime_enabled: true,
        overtime_limit_hours: 4,
        deleted_at: null,
        branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
      },
    },
  ],
  attendances: [
    // Mon 2026-11-23: Normal completed shift with 1.5h overtime (08:00-18:00, 10h gross - 0.5h lunch = 9.5h net; scheduled=8h => 1.5h OT)
    {
      id: 'att-mon',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-11-23T08:00:00.000Z'),
      check_out_at: new Date('2026-11-23T18:00:00.000Z'),
      status: 'present',
      system_generated: false,
      hours_worked: 9.5,
      overtime_hours: 1.5,
      lunch_deduction: 30,
      notes: null,
      device_time: new Date('2026-11-23T08:00:00.000Z'),
      server_time: new Date('2026-11-23T08:00:05.000Z'),
      created_at: new Date('2026-11-23T08:00:05.000Z'),
      shift: {
        id: 'shift-day',
        branch_id: 'branch-1',
        name: 'Day Gate Shift',
        start_time: '08:00',
        end_time: '16:00',
        lunch_deduction_minutes: 30,
        overtime_enabled: true,
        overtime_limit_hours: 4,
        branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
      },
    },
    // Tue 2026-11-24: System-generated auto check-out
    {
      id: 'att-tue',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-11-24T08:00:00.000Z'),
      check_out_at: new Date('2026-11-24T16:00:00.000Z'),
      status: 'present',
      system_generated: true,
      hours_worked: 7.5,
      overtime_hours: 0,
      lunch_deduction: 30,
      notes: 'Auto check-out: Scheduled shift duration completed',
      device_time: new Date('2026-11-24T08:00:00.000Z'),
      server_time: new Date('2026-11-24T08:00:05.000Z'),
      created_at: new Date('2026-11-24T08:00:05.000Z'),
      shift: {
        id: 'shift-day',
        branch_id: 'branch-1',
        name: 'Day Gate Shift',
        start_time: '08:00',
        end_time: '16:00',
        lunch_deduction_minutes: 30,
        overtime_enabled: true,
        overtime_limit_hours: 4,
        branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
      },
    },
    // Wed 2026-11-25: Missing check-out!
    {
      id: 'att-wed',
      user_id: 'guard-1',
      shift_id: 'shift-day',
      check_in_at: new Date('2026-11-25T08:00:00.000Z'),
      check_out_at: null,
      status: 'checked_in',
      system_generated: false,
      hours_worked: null,
      overtime_hours: null,
      lunch_deduction: 0,
      notes: null,
      device_time: new Date('2026-11-25T08:00:00.000Z'),
      server_time: new Date('2026-11-25T08:00:05.000Z'),
      created_at: new Date('2026-11-25T08:00:05.000Z'),
      shift: {
        id: 'shift-day',
        branch_id: 'branch-1',
        name: 'Day Gate Shift',
        start_time: '08:00',
        end_time: '16:00',
        lunch_deduction_minutes: 30,
        overtime_enabled: true,
        overtime_limit_hours: 4,
        branch: { id: 'branch-1', name: 'London HQ', timezone: 'Europe/London' },
      },
    },
  ],
  leaveTypes: [{ id: 'lt-annual', key: 'annual', name: 'Annual Leave' }],
  leaveRequests: [
    // Thu 2026-11-26: Approved leave
    {
      id: 'lr-thu',
      user_id: 'guard-1',
      leave_type_id: 'lt-annual',
      start_date: '2026-11-26',
      end_date: '2026-11-26',
      is_half_day: false,
      half_day_period: null,
      status: 'approved',
    },
  ],
  timesheets: [],
  timesheetDays: [],
  timesheetCorrections: [],
  timesheetHistory: [],
  idempotencyKeys: [],
  auditLogs: [],
};

jest.mock('../../config/prisma', () => {
  const mockQueryRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('SELECT response_data FROM timesheet_idempotency_keys')) {
      return store.idempotencyKeys.filter((k) => k.request_id === params[0]);
    }
    if (q.includes('FROM leave_requests r')) {
      const [userId, weekEnd, weekStart] = params;
      return store.leaveRequests
        .filter(
          (r) =>
            r.user_id === userId &&
            r.status === 'approved' &&
            r.start_date <= weekEnd &&
            r.end_date >= weekStart
        )
        .map((r) => {
          const lt = store.leaveTypes.find((t) => t.id === r.leave_type_id);
          return { ...r, leave_type: lt?.key || 'annual', leave_type_name: lt?.name || 'Annual Leave' };
        });
    }
    if (q.startsWith('SELECT * FROM timesheets WHERE user_id = ? AND week_start = ?')) {
      return store.timesheets.filter((t) => t.user_id === params[0] && t.week_start === params[1]);
    }
    if (q.startsWith('SELECT * FROM timesheet_days WHERE timesheet_id = ? ORDER BY')) {
      return store.timesheetDays
        .filter((d) => d.timesheet_id === params[0])
        .sort((a, b) => a.work_date.localeCompare(b.work_date));
    }
    if (q.startsWith('SELECT * FROM timesheet_days WHERE timesheet_id = ?')) {
      return store.timesheetDays.filter((d) => d.timesheet_id === params[0]);
    }
    if (q.startsWith('SELECT * FROM timesheet_history WHERE timesheet_id = ?')) {
      return store.timesheetHistory
        .filter((h) => h.timesheet_id === params[0])
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }
    if (q.includes('FROM timesheet_corrections tc') && q.includes('WHERE tc.timesheet_id = ?')) {
      return store.timesheetCorrections
        .filter((c) => c.timesheet_id === params[0])
        .map((c) => {
          const u = store.users.find((x) => x.id === c.user_id);
          const b = store.branches.find((x) => x.id === c.branch_id);
          const ru = c.reviewed_by ? store.users.find((x) => x.id === c.reviewed_by) : null;
          return {
            ...c,
            user_name: u?.name,
            user_email: u?.email,
            branch_name: b?.name || null,
            reviewer_name: ru?.name || null,
          };
        });
    }
    if (q.includes('FROM timesheets t') && q.includes('WHERE t.id = ?')) {
      return store.timesheets
        .filter((t) => t.id === params[0])
        .map((t) => {
          const u = store.users.find((x) => x.id === t.user_id);
          const b = store.branches.find((x) => x.id === t.branch_id);
          const au = t.approved_by ? store.users.find((x) => x.id === t.approved_by) : null;
          const lu = t.locked_by ? store.users.find((x) => x.id === t.locked_by) : null;
          const pending_corrections_count = store.timesheetCorrections.filter(
            (c) => c.timesheet_id === t.id && c.status === 'pending'
          ).length;
          return {
            ...t,
            user_name: u?.name,
            user_email: u?.email,
            branch_name: b?.name || null,
            approved_by_name: au?.name || null,
            locked_by_name: lu?.name || null,
            pending_corrections_count,
          };
        });
    }
    if (q.includes('FROM timesheets t') && q.includes('WHERE t.branch_id = ? AND t.week_start = ?')) {
      const [branchId, weekStart] = params;
      return store.timesheets
        .filter((t) => t.branch_id === branchId && t.week_start === weekStart)
        .map((t) => {
          const u = store.users.find((x) => x.id === t.user_id);
          const pending_corrections_count = store.timesheetCorrections.filter(
            (c) => c.timesheet_id === t.id && c.status === 'pending'
          ).length;
          return { ...t, user_name: u?.name, pending_corrections_count };
        });
    }
    if (q.includes('FROM timesheets t') && q.includes("t.status IN ('approved', 'locked')")) {
      return store.timesheets
        .filter((t) => {
          if (t.status !== 'approved' && t.status !== 'locked') return false;
          if (q.includes('t.week_start = ?') && !params.includes(t.week_start)) return false;
          if (q.includes('t.branch_id = ?') && t.branch_id !== params[params.indexOf(t.branch_id)]) return false;
          return true;
        })
        .map((t) => ({ id: t.id }));
    }
    if (q.includes('FROM timesheets t') && q.includes('WHERE t.week_start = ?')) {
      let idx = 0;
      const weekStart = params[idx++];
      let branchId: string | undefined;
      let userId: string | undefined;
      let status: string | undefined;
      if (q.includes('t.branch_id = ?')) branchId = params[idx++];
      if (q.includes('t.user_id = ?')) userId = params[idx++];
      if (q.includes('t.status = ?')) status = params[idx++];

      return store.timesheets
        .filter(
          (t) =>
            t.week_start === weekStart &&
            (!branchId || t.branch_id === branchId) &&
            (!userId || t.user_id === userId) &&
            (!status || t.status === status)
        )
        .map((t) => ({ id: t.id }));
    }
    if (q.startsWith('SELECT id FROM timesheet_corrections WHERE request_id = ?')) {
      return store.timesheetCorrections.filter((c) => c.request_id === params[0]);
    }
    if (q.startsWith('SELECT id FROM timesheet_corrections WHERE timesheet_id = ? AND work_date = ?')) {
      return store.timesheetCorrections.filter(
        (c) => c.timesheet_id === params[0] && c.work_date === params[1] && c.status === 'pending'
      );
    }
    if (q.includes('FROM timesheet_corrections tc') && q.includes('WHERE tc.id = ?')) {
      return store.timesheetCorrections
        .filter((c) => c.id === params[0])
        .map((c) => {
          const u = store.users.find((x) => x.id === c.user_id);
          const t = store.timesheets.find((x) => x.id === c.timesheet_id);
          const b = store.branches.find((x) => x.id === c.branch_id);
          const ru = c.reviewed_by ? store.users.find((x) => x.id === c.reviewed_by) : null;
          return {
            ...c,
            user_name: u?.name,
            user_email: u?.email,
            branch_name: b?.name || null,
            week_start: t?.week_start,
            week_end: t?.week_end,
            timesheet_status: t?.status,
            reviewer_name: ru?.name || null,
          };
        });
    }
    if (q.includes('SELECT COUNT(*) AS cnt FROM timesheet_corrections tc')) {
      let idx = 0;
      let status: string | undefined;
      let branchId: string | undefined;
      let userId: string | undefined;
      let weekStart: string | undefined;
      if (q.includes('tc.status = ?')) status = params[idx++];
      if (q.includes('tc.branch_id = ?')) branchId = params[idx++];
      if (q.includes('tc.user_id = ?')) userId = params[idx++];
      if (q.includes('t.week_start = ?')) weekStart = params[idx++];
      const filtered = store.timesheetCorrections.filter((c) => {
        const t = store.timesheets.find((x) => x.id === c.timesheet_id);
        return (
          (!status || c.status === status) &&
          (!branchId || c.branch_id === branchId) &&
          (!userId || c.user_id === userId) &&
          (!weekStart || t?.week_start === weekStart)
        );
      });
      return [{ cnt: filtered.length }];
    }
    if (q.includes('FROM timesheet_corrections tc') && q.includes('LIMIT ? OFFSET ?')) {
      let idx = 0;
      let status: string | undefined;
      let branchId: string | undefined;
      let userId: string | undefined;
      let weekStart: string | undefined;
      if (q.includes('tc.status = ?')) status = params[idx++];
      if (q.includes('tc.branch_id = ?')) branchId = params[idx++];
      if (q.includes('tc.user_id = ?')) userId = params[idx++];
      if (q.includes('t.week_start = ?')) weekStart = params[idx++];
      return store.timesheetCorrections
        .filter((c) => {
          const t = store.timesheets.find((x) => x.id === c.timesheet_id);
          return (
            (!status || c.status === status) &&
            (!branchId || c.branch_id === branchId) &&
            (!userId || c.user_id === userId) &&
            (!weekStart || t?.week_start === weekStart)
          );
        })
        .map((c) => {
          const u = store.users.find((x) => x.id === c.user_id);
          const t = store.timesheets.find((x) => x.id === c.timesheet_id);
          const b = store.branches.find((x) => x.id === c.branch_id);
          const ru = c.reviewed_by ? store.users.find((x) => x.id === c.reviewed_by) : null;
          return {
            ...c,
            user_name: u?.name,
            user_email: u?.email,
            branch_name: b?.name || null,
            week_start: t?.week_start,
            week_end: t?.week_end,
            timesheet_status: t?.status,
            reviewer_name: ru?.name || null,
          };
        });
    }
    return [];
  };

  const mockExecuteRawUnsafe = async (sql: string, ...params: any[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const now = new Date();

    if (q.startsWith('INSERT IGNORE INTO timesheet_idempotency_keys')) {
      const [request_id, action, entity_id, response_data] = params;
      if (!store.idempotencyKeys.some((k) => k.request_id === request_id)) {
        store.idempotencyKeys.push({ request_id, action, entity_id, response_data, created_at: now });
      }
      return 1;
    }
    if (q.startsWith('INSERT INTO timesheets')) {
      const [id, user_id, branch_id, branch_timezone, week_start, week_end] = params;
      store.timesheets.push({
        id,
        user_id,
        branch_id,
        branch_timezone,
        week_start,
        week_end,
        status: 'open',
        total_planned_hours: 0,
        total_actual_hours: 0,
        total_regular_hours: 0,
        total_overtime_hours: 0,
        total_break_minutes: 0,
        total_lunch_deduction_minutes: 0,
        total_leave_days: 0,
        system_checkout_count: 0,
        missing_checkout_count: 0,
        submitted_by: null,
        submitted_at: null,
        approved_by: null,
        approved_at: null,
        locked_by: null,
        locked_at: null,
        unlocked_by: null,
        unlocked_at: null,
        last_synced_at: now,
        created_at: now,
        updated_at: now,
      });
      return 1;
    }
    if (q.startsWith('DELETE FROM timesheet_days WHERE timesheet_id = ? AND id NOT IN')) {
      const [timesheetId, ...keepIds] = params;
      const keep = new Set(keepIds);
      store.timesheetDays = store.timesheetDays.filter(
        (d) => d.timesheet_id !== timesheetId || keep.has(d.id)
      );
      return 1;
    }
    if (q.startsWith('DELETE FROM timesheet_days WHERE timesheet_id = ?')) {
      store.timesheetDays = store.timesheetDays.filter((d) => d.timesheet_id !== params[0]);
      return 1;
    }
    if (q.startsWith('UPDATE timesheet_days SET planned_hours = ?')) {
      const [
        planned_hours,
        is_leave_day,
        leave_request_id,
        leave_type,
        leave_type_name,
        leave_is_half_day,
        leave_half_day_period,
        id,
      ] = params;
      const d = store.timesheetDays.find((x) => x.id === id);
      if (d) {
        Object.assign(d, {
          planned_hours,
          is_leave_day,
          leave_request_id,
          leave_type,
          leave_type_name,
          leave_is_half_day,
          leave_half_day_period,
          updated_at: now,
        });
      }
      return 1;
    }
    if (q.startsWith('INSERT INTO timesheet_days')) {
      const [
        id,
        timesheet_id,
        work_date,
        shift_id,
        shift_name,
        shift_start_time,
        shift_end_time,
        planned_hours,
        attendance_id,
        attendance_status,
        actual_check_in,
        actual_check_out,
        actual_check_in_utc,
        actual_check_out_utc,
        actual_hours,
        regular_hours,
        overtime_hours,
        break_minutes,
        lunch_deduction_minutes,
        is_system_generated_checkout,
        is_missing_checkout,
        is_leave_day,
        leave_request_id,
        leave_type,
        leave_type_name,
        leave_is_half_day,
        leave_half_day_period,
        notes,
      ] = params;
      store.timesheetDays.push({
        id,
        timesheet_id,
        work_date,
        shift_id,
        shift_name,
        shift_start_time,
        shift_end_time,
        planned_hours,
        attendance_id,
        attendance_status,
        actual_check_in,
        actual_check_out,
        actual_check_in_utc,
        actual_check_out_utc,
        actual_hours,
        regular_hours,
        overtime_hours,
        break_minutes,
        lunch_deduction_minutes,
        is_system_generated_checkout,
        is_missing_checkout,
        is_leave_day,
        leave_request_id,
        leave_type,
        leave_type_name,
        leave_is_half_day,
        leave_half_day_period,
        is_corrected: false,
        correction_id: null,
        corrected_check_in: null,
        corrected_check_out: null,
        notes,
        created_at: now,
        updated_at: now,
      });
      return 1;
    }
    if (q.startsWith('UPDATE timesheet_days SET is_corrected = TRUE')) {
      const [
        correction_id,
        corrected_check_in,
        corrected_check_out,
        actual_hours,
        regular_hours,
        overtime_hours,
        break_minutes,
        lunch_deduction_minutes,
        notes,
        id,
      ] = params;
      const d = store.timesheetDays.find((x) => x.id === id);
      if (d) {
        Object.assign(d, {
          is_corrected: true,
          correction_id,
          corrected_check_in,
          corrected_check_out,
          is_missing_checkout: false,
          actual_hours,
          regular_hours,
          overtime_hours,
          break_minutes,
          lunch_deduction_minutes,
          notes,
          updated_at: now,
        });
      }
      return 1;
    }
    if (q.startsWith('UPDATE timesheets SET branch_id = ?')) {
      const [branch_id, branch_timezone, id] = params;
      const t = store.timesheets.find((x) => x.id === id);
      if (t) Object.assign(t, { branch_id, branch_timezone, last_synced_at: now });
      return 1;
    }
    if (q.startsWith('UPDATE timesheets SET total_planned_hours = ?')) {
      const [
        total_planned_hours,
        total_actual_hours,
        total_regular_hours,
        total_overtime_hours,
        total_break_minutes,
        total_lunch_deduction_minutes,
        total_leave_days,
        system_checkout_count,
        missing_checkout_count,
        id,
      ] = params;
      const t = store.timesheets.find((x) => x.id === id);
      if (t) {
        Object.assign(t, {
          total_planned_hours,
          total_actual_hours,
          total_regular_hours,
          total_overtime_hours,
          total_break_minutes,
          total_lunch_deduction_minutes,
          total_leave_days,
          system_checkout_count,
          missing_checkout_count,
          updated_at: now,
        });
      }
      return 1;
    }
    if (q.startsWith("UPDATE timesheets SET status = 'submitted'")) {
      const [submitted_by, id] = params;
      const t = store.timesheets.find((x) => x.id === id);
      if (t) Object.assign(t, { status: 'submitted', submitted_by, submitted_at: now, updated_at: now });
      return 1;
    }
    if (q.startsWith("UPDATE timesheets SET status = 'approved'")) {
      const [approved_by, id] = params;
      const t = store.timesheets.find((x) => x.id === id);
      if (t) Object.assign(t, { status: 'approved', approved_by, approved_at: now, updated_at: now });
      return 1;
    }
    if (q.startsWith("UPDATE timesheets SET status = 'locked'")) {
      const [locked_by, id] = params;
      const t = store.timesheets.find((x) => x.id === id);
      if (t) Object.assign(t, { status: 'locked', locked_by, locked_at: now, updated_at: now });
      return 1;
    }
    if (q.startsWith("UPDATE timesheets SET status = 'open', unlocked_by = ?")) {
      const [unlocked_by, id] = params;
      const t = store.timesheets.find((x) => x.id === id);
      if (t) Object.assign(t, { status: 'open', unlocked_by, unlocked_at: now, updated_at: now });
      return 1;
    }
    if (q.startsWith('INSERT INTO timesheet_corrections')) {
      const [
        id,
        timesheet_id,
        timesheet_day_id,
        user_id,
        branch_id,
        work_date,
        original_check_in,
        original_check_out,
        original_actual_hours,
        original_overtime_hours,
        requested_check_in,
        requested_check_out,
        requested_break_minutes,
        requested_lunch_deduction_minutes,
        reason,
        request_id,
      ] = params;
      store.timesheetCorrections.push({
        id,
        timesheet_id,
        timesheet_day_id,
        user_id,
        branch_id,
        work_date,
        original_check_in,
        original_check_out,
        original_actual_hours,
        original_overtime_hours,
        requested_check_in,
        requested_check_out,
        requested_break_minutes,
        requested_lunch_deduction_minutes,
        reason,
        status: 'pending',
        manager_note: null,
        reviewed_by: null,
        reviewed_at: null,
        request_id,
        created_at: now,
        updated_at: now,
      });
      return 1;
    }
    if (q.startsWith("UPDATE timesheet_corrections SET status = 'approved'")) {
      const [manager_note, reviewed_by, id] = params;
      const c = store.timesheetCorrections.find((x) => x.id === id);
      if (c) Object.assign(c, { status: 'approved', manager_note, reviewed_by, reviewed_at: now, updated_at: now });
      return 1;
    }
    if (q.startsWith("UPDATE timesheet_corrections SET status = 'rejected'")) {
      const [manager_note, reviewed_by, id] = params;
      const c = store.timesheetCorrections.find((x) => x.id === id);
      if (c) Object.assign(c, { status: 'rejected', manager_note, reviewed_by, reviewed_at: now, updated_at: now });
      return 1;
    }
    if (q.startsWith('INSERT INTO timesheet_history')) {
      const [
        id,
        timesheet_id,
        actor_id,
        actor_name,
        actor_role,
        action,
        previous_status,
        new_status,
        summary,
        reason,
        metadata,
        request_id,
      ] = params;
      store.timesheetHistory.push({
        id,
        timesheet_id,
        actor_id,
        actor_name,
        actor_role,
        action,
        previous_status,
        new_status,
        summary,
        reason,
        metadata,
        request_id,
        created_at: new Date(Date.now() + store.timesheetHistory.length),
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
            if (where?.status && u.status !== where.status) return false;
            if (where?.role?.not && u.role === where.role.not) return false;
            if (where?.branch_id && u.branch_id !== where.branch_id) return false;
            if (where?.id && u.id !== where.id) return false;
            return true;
          }),
      },
      branch: {
        findUnique: async ({ where }: any) => store.branches.find((b) => b.id === where.id) || null,
      },
      shift: {
        findUnique: async ({ where }: any) => store.shifts.find((s) => s.id === where.id) || null,
      },
      shiftAssignment: {
        findMany: async ({ where }: any) =>
          store.shiftAssignments.filter((a) => !where?.user_id || a.user_id === where.user_id),
      },
      attendance: {
        findMany: async ({ where }: any) =>
          store.attendances.filter((a) => !where?.user_id || a.user_id === where.user_id),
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

describe('Timesheets Plugin', () => {
  const guard1Token = signAccessToken({
    sub: 'guard-1',
    email: 'guard1@region.com',
    role: Role.employee,
    branch_id: 'branch-1',
    managerial_access: false,
  });

  const guard2Token = signAccessToken({
    sub: 'guard-2',
    email: 'guard2@region.com',
    role: Role.employee,
    branch_id: 'branch-1',
    managerial_access: false,
  });

  const manager1Token = signAccessToken({
    sub: 'manager-1',
    email: 'manager1@region.com',
    role: Role.manager,
    branch_id: 'branch-1',
    managerial_access: true,
  });

  const manager2Token = signAccessToken({
    sub: 'manager-2',
    email: 'manager2@region.com',
    role: Role.manager,
    branch_id: 'branch-2',
    managerial_access: true,
  });

  const suspendedToken = signAccessToken({
    sub: 'guard-suspended',
    email: 'suspended@region.com',
    role: Role.employee,
    branch_id: 'branch-1',
    managerial_access: false,
  });

  let guard1TimesheetId: string;
  let correctionId: string;

  describe('1. Timezone & DST Handling (Europe/London)', () => {
    it('computes 7 hours for overnight shift across spring-forward DST (2026-03-28 22:00 to 06:00)', () => {
      const win = computeShiftWindowInTimezone('2026-03-28', '22:00', '06:00', 'Europe/London');
      expect(win.isOvernight).toBe(true);
      expect(win.grossMinutes).toBe(420); // 7 hours due to clock jumping 01:00 -> 02:00
      expect(getLocalPartsInTimezone(win.startUtc, 'Europe/London').time).toBe('22:00');
      expect(getLocalPartsInTimezone(win.endUtc, 'Europe/London').time).toBe('06:00');
    });

    it('computes 9 hours for overnight shift across fall-back DST (2026-10-24 22:00 to 06:00)', () => {
      const win = computeShiftWindowInTimezone('2026-10-24', '22:00', '06:00', 'Europe/London');
      expect(win.isOvernight).toBe(true);
      expect(win.grossMinutes).toBe(540); // 9 hours due to clock repeating 01:00-02:00
    });

    it('normalizes any date in week to plain YYYY-MM-DD Monday-Sunday range', () => {
      const range = getWeekRange('2026-11-26', 'Europe/London'); // Thursday
      expect(range.weekStart).toBe('2026-11-23'); // Monday
      expect(range.weekEnd).toBe('2026-11-29'); // Sunday
      expect(range.dates).toHaveLength(7);
    });

    it('computes break, lunch deduction, and overtime accurately', () => {
      const res = computeWorkedHoursForDay({
        workDate: '2026-11-23',
        checkInTime: '08:00',
        checkOutTime: '18:00',
        timeZone: 'Europe/London',
        shift: {
          start_time: '08:00',
          end_time: '16:00',
          lunch_deduction_minutes: 30,
          overtime_enabled: true,
          overtime_limit_hours: 4,
        },
        breakMinutes: 0,
      });
      expect(res.grossMinutes).toBe(600);
      expect(res.lunchDeductionMinutes).toBe(30);
      expect(res.actualHours).toBe(9.5);
      expect(res.overtimeHours).toBe(1.5);
      expect(res.regularHours).toBe(8);
    });
  });

  describe('2. Guard APIs: My Timesheet & Corrections', () => {
    it('blocks suspended users from accessing timesheets', async () => {
      const res = await request(app)
        .get('/timesheets/my?week_start=2026-11-23')
        .set('Authorization', `Bearer ${suspendedToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });

    it('automatically builds weekly timesheet from real attendance, shifts, leave, system & missing check-outs', async () => {
      const res = await request(app)
        .get('/timesheets/my?week_start=2026-11-23')
        .set('Authorization', `Bearer ${guard1Token}`);

      expect(res.status).toBe(200);
      const ts: Timesheet = res.body.data;
      guard1TimesheetId = ts.id;

      expect(ts.week_start).toBe('2026-11-23');
      expect(ts.week_end).toBe('2026-11-29');
      expect(ts.status).toBe('open');
      expect(ts.branch_timezone).toBe('Europe/London');
      expect(ts.total_actual_hours).toBe(17); // 9.5 (Mon) + 7.5 (Tue) + 0 (Wed missing checkout)
      expect(ts.total_overtime_hours).toBe(1.5);
      expect(ts.total_leave_days).toBe(1); // Thu annual leave
      expect(ts.system_checkout_count).toBe(1); // Tue auto-checkout
      expect(ts.missing_checkout_count).toBe(1); // Wed missing checkout

      const tue = ts.days!.find((d) => d.work_date === '2026-11-24')!;
      expect(tue.is_system_generated_checkout).toBe(true);

      const wed = ts.days!.find((d) => d.work_date === '2026-11-25')!;
      expect(wed.is_missing_checkout).toBe(true);

      const thu = ts.days!.find((d) => d.work_date === '2026-11-26')!;
      expect(thu.is_leave_day).toBe(true);
      expect(thu.leave_type).toBe('annual');
    });

    it('allows guard to request a correction for missing check-out with idempotency', async () => {
      const payload = {
        date: '2026-11-25',
        requested_check_in: '08:00',
        requested_check_out: '16:30',
        requested_break_minutes: 0,
        reason: 'Phone died before clocking out at 16:30',
        request_id: 'req-corr-wed-001',
      };

      const res1 = await request(app)
        .post('/timesheets/corrections')
        .set('Authorization', `Bearer ${guard1Token}`)
        .send(payload);
      expect(res1.status).toBe(201);
      correctionId = res1.body.data.id;
      expect(res1.body.data.status).toBe('pending');

      // Duplicate retry with same request_id returns same correction idempotently
      const res2 = await request(app)
        .post('/timesheets/corrections')
        .set('Authorization', `Bearer ${guard1Token}`)
        .send(payload);
      expect(res2.status).toBe(201);
      expect(res2.body.data.id).toBe(correctionId);
    });

    it('lists guard personal correction requests', async () => {
      const res = await request(app)
        .get('/timesheets/my/corrections')
        .set('Authorization', `Bearer ${guard1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.corrections).toHaveLength(1);
      expect(res.body.data.corrections[0].id).toBe(correctionId);
    });

    it('prevents another guard from viewing guard-1 timesheet', async () => {
      const res = await request(app)
        .get(`/timesheets/${guard1TimesheetId}`)
        .set('Authorization', `Bearer ${guard2Token}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('3. Manager Review, Corrections, Branch Scope, Approve, Lock & Unlock', () => {
    it('enforces branch scope when another branch manager tries to access branch-1 timesheet', async () => {
      const res = await request(app)
        .get(`/timesheets/${guard1TimesheetId}`)
        .set('Authorization', `Bearer ${manager2Token}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('BRANCH_ACCESS_DENIED');
    });

    it('blocks approval while pending correction exists', async () => {
      const res = await request(app)
        .post(`/timesheets/${guard1TimesheetId}/approve`)
        .set('Authorization', `Bearer ${manager1Token}`)
        .send({});
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PENDING_CORRECTIONS_EXIST');
    });

    it('approves correction on timesheet without ever mutating original attendance record', async () => {
      const res = await request(app)
        .post(`/timesheets/corrections/${correctionId}/approve`)
        .set('Authorization', `Bearer ${manager1Token}`)
        .send({ manager_note: 'Confirmed with gate supervisor', request_id: 'req-app-corr-1' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('approved');

      // Original attendance record for Wed MUST remain untouched (check_out_at is still null)
      const wedAttendance = store.attendances.find((a) => a.id === 'att-wed')!;
      expect(wedAttendance.check_out_at).toBeNull();
      expect(wedAttendance.status).toBe('checked_in');

      // Timesheet totals updated: 08:00-16:30 (8.5h) - 0.5h lunch = 8.0h => total 17 + 8 = 25h
      const tsRes = await request(app)
        .get(`/timesheets/${guard1TimesheetId}`)
        .set('Authorization', `Bearer ${manager1Token}`);
      expect(tsRes.body.data.total_actual_hours).toBe(25);
      expect(tsRes.body.data.missing_checkout_count).toBe(0);
    });

    it('prevents locking before approval, then approves and locks, then blocks changes on locked timesheet', async () => {
      const lockEarly = await request(app)
        .post(`/timesheets/${guard1TimesheetId}/lock`)
        .set('Authorization', `Bearer ${manager1Token}`)
        .send({});
      expect(lockEarly.status).toBe(400);
      expect(lockEarly.body.error.code).toBe('MUST_BE_APPROVED_BEFORE_LOCK');

      const approveRes = await request(app)
        .post(`/timesheets/${guard1TimesheetId}/approve`)
        .set('Authorization', `Bearer ${manager1Token}`)
        .send({ note: 'Week approved', request_id: 'req-approve-ts-1' });
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.status).toBe('approved');

      const lockRes = await request(app)
        .post(`/timesheets/${guard1TimesheetId}/lock`)
        .set('Authorization', `Bearer ${manager1Token}`)
        .send({ note: 'Locked for payroll handoff', request_id: 'req-lock-ts-1' });
      expect(lockRes.status).toBe(200);
      expect(lockRes.body.data.status).toBe('locked');

      // Guard cannot submit correction on locked timesheet
      const corrLocked = await request(app)
        .post('/timesheets/corrections')
        .set('Authorization', `Bearer ${guard1Token}`)
        .send({
          date: '2026-11-27',
          requested_check_in: '08:00',
          requested_check_out: '16:00',
          reason: 'Late fix attempt',
        });
      expect(corrLocked.status).toBe(409);
      expect(corrLocked.body.error.code).toBe('TIMESHEET_LOCKED');
    });

    it('requires a reason to unlock, unlocks to open, and records full history', async () => {
      const badUnlock = await request(app)
        .post(`/timesheets/${guard1TimesheetId}/unlock`)
        .set('Authorization', `Bearer ${manager1Token}`)
        .send({});
      expect(badUnlock.status).toBe(400);
      expect(badUnlock.body.error.code).toBe('VALIDATION_ERROR');

      const unlockRes = await request(app)
        .post(`/timesheets/${guard1TimesheetId}/unlock`)
        .set('Authorization', `Bearer ${manager1Token}`)
        .send({ reason: 'Guard submitted late Friday adjustment', request_id: 'req-unlock-ts-1' });
      expect(unlockRes.status).toBe(200);
      expect(unlockRes.body.data.status).toBe('open');

      const histRes = await request(app)
        .get(`/timesheets/${guard1TimesheetId}/history`)
        .set('Authorization', `Bearer ${manager1Token}`);
      expect(histRes.status).toBe(200);
      const actions = histRes.body.data.map((h: any) => h.action);
      expect(actions).toContain('GENERATED');
      expect(actions).toContain('CORRECTION_REQUESTED');
      expect(actions).toContain('CORRECTION_APPROVED');
      expect(actions).toContain('APPROVED');
      expect(actions).toContain('LOCKED');
      expect(actions).toContain('UNLOCKED');
    });

    it('bulk approves eligible timesheets for a branch week', async () => {
      const res = await request(app)
        .post('/timesheets/bulk-approve')
        .set('Authorization', `Bearer ${manager1Token}`)
        .send({ branch_id: 'branch-1', week_start: '2026-11-23', note: 'Branch-1 batch sign-off' });
      expect(res.status).toBe(200);
      expect(res.body.data.approved_count).toBeGreaterThanOrEqual(2); // guard-1 and guard-2
    });
  });

  describe('4. Approved Exports (CSV & Excel)', () => {
    it('exports approved timesheets to CSV with required disclaimer label and no pay columns', async () => {
      const res = await request(app)
        .get('/timesheets/export?format=csv&week_start=2026-11-23')
        .set('Authorization', `Bearer ${manager1Token}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain(TIMESHEET_EXPORT_LABEL);
      expect(res.text.toLowerCase()).not.toContain('hourly_rate');
      expect(res.text.toLowerCase()).not.toContain('gross pay');
    });

    it('exports approved timesheets to Excel (.xlsx) with required disclaimer label and no pay columns', () => {
      const sample: Timesheet = {
        id: 'ts-sample',
        user_id: 'guard-1',
        user_name: 'John Smith',
        user_email: 'guard1@region.com',
        branch_id: 'branch-1',
        branch_name: 'London HQ',
        branch_timezone: 'Europe/London',
        week_start: '2026-11-23',
        week_end: '2026-11-29',
        status: 'approved',
        total_planned_hours: 32,
        total_actual_hours: 25,
        total_regular_hours: 23.5,
        total_overtime_hours: 1.5,
        total_break_minutes: 0,
        total_lunch_deduction_minutes: 90,
        total_leave_days: 1,
        system_checkout_count: 1,
        missing_checkout_count: 0,
        submitted_by: null,
        submitted_at: null,
        approved_by: 'manager-1',
        approved_at: '2026-11-30T10:00:00.000Z',
        locked_by: null,
        locked_at: null,
        unlocked_by: null,
        unlocked_at: null,
        last_synced_at: '2026-11-30T09:00:00.000Z',
        created_at: '2026-11-23T08:00:00.000Z',
        updated_at: '2026-11-30T10:00:00.000Z',
        days: [],
      };

      const csv = generateTimesheetsCsv([sample]).toString('utf8');
      expect(csv).toContain(TIMESHEET_EXPORT_LABEL);

      const buf = generateTimesheetsExcel([sample]);
      const wb = XLSX.read(buf, { type: 'buffer' });
      expect(wb.SheetNames).toContain('Weekly Summary');
      expect(wb.SheetNames).toContain('Daily Breakdown');
      const summaryArr = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['Weekly Summary'], { header: 1 });
      expect(JSON.stringify(summaryArr)).toContain(TIMESHEET_EXPORT_LABEL);
    });
  });
});
