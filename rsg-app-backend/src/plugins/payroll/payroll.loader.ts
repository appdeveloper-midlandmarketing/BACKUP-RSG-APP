import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { payrollService } from './payroll.service';
import { addDaysPlainDate, enumeratePlainDates } from './payroll.timezone';
import type {
  EngineApprovedLeaveDayInput,
  EngineAttendanceInput,
  EngineBranchInput,
  EngineEmployeeInput,
  EngineShiftAssignmentInput,
  EngineShiftInput,
  PayrollEngineInput,
} from './payroll.engine';
import type { BranchRateOverride, EmployeeRateCard } from './types';

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const toPlainDate = (val: unknown): string => {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
};

const toIso = (val: unknown): string | null => {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const parseJsonSafe = <T>(val: unknown, fallback: T): T => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
};

export interface LoadPayrollInputsParams {
  from_date: string;
  to_date: string;
  user_id?: string;
  branch_id?: string;
  leavePluginEnabledOverride?: boolean;
}

/**
 * Read-only data loader for Payroll calculation.
 * Collects settings, rates, branches, employees, shifts, assignments, attendance, and approved leave.
 * Never writes or mutates any source or payroll tables.
 */
export class PayrollDataLoader {
  private isLeavePluginEnabled(override?: boolean): boolean {
    if (typeof override === 'boolean') return override;
    try {
      // Lazy require avoids circular dependency with plugin.list.ts
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { plugins } = require('../plugin.list') as {
        plugins: Array<{ name: string; enabled: boolean }>;
      };
      return Boolean(plugins.find((p) => p.name === 'leave')?.enabled);
    } catch {
      return false;
    }
  }

  async loadInputs(params: LoadPayrollInputsParams): Promise<PayrollEngineInput> {
    const { from_date, to_date, user_id, branch_id } = params;
    if (from_date > to_date) {
      throw new AppError('INVALID_DATE_RANGE', 'from_date cannot be after to_date', 400);
    }

    const warnings: string[] = [];
    const settings = await payrollService.getSettings();

    // 1. Branches
    const branchRows = await prisma.branch.findMany({
      where: {
        deleted_at: null,
        ...(branch_id ? { id: branch_id } : {}),
      },
      select: {
        id: true,
        name: true,
        timezone: true,
        lat: true,
        lng: true,
        radius_m: true,
      },
      orderBy: { id: 'asc' },
    });

    const branchGeoMap = new Map<
      string,
      { lat: number; lng: number; radius_m: number; timezone: string }
    >();
    const branches: EngineBranchInput[] = branchRows.map((b) => {
      const tz = b.timezone || settings.timezone || 'Europe/London';
      branchGeoMap.set(b.id, {
        lat: Number(b.lat),
        lng: Number(b.lng),
        radius_m: Number(b.radius_m),
        timezone: tz,
      });
      return {
        id: b.id,
        name: b.name,
        timezone: tz,
      };
    });

    // 2. Employees
    const userWhere: any = {};
    if (user_id) {
      userWhere.id = user_id;
    } else {
      userWhere.role = { not: 'admin' };
      userWhere.status = 'active';
      if (branch_id) {
        userWhere.branch_id = branch_id;
      }
    }

    const userRows = await prisma.user.findMany({
      where: userWhere,
      select: {
        id: true,
        name: true,
        email: true,
        branch_id: true,
        status: true,
      },
      orderBy: { id: 'asc' },
    });

    const employees: EngineEmployeeInput[] = userRows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      branch_id: u.branch_id,
      status: u.status,
    }));

    const employeeIds = employees.map((e) => e.id);
    if (employeeIds.length === 0) {
      return {
        from_date,
        to_date,
        settings,
        branches,
        employees: [],
        shifts: [],
        shift_assignments: [],
        attendances: [],
        approved_leaves: [],
        employee_rates: [],
        branch_rates: [],
        warnings,
      };
    }

    // 3. Shifts & Shift Assignments
    const shiftRows = await prisma.shift.findMany({
      where: {
        deleted_at: null,
        ...(branch_id ? { branch_id } : {}),
      },
      select: {
        id: true,
        branch_id: true,
        name: true,
        start_time: true,
        end_time: true,
        lunch_deduction_minutes: true,
        overtime_enabled: true,
        overtime_limit_hours: true,
        check_type: true,
      },
      orderBy: { id: 'asc' },
    });

    const shifts: EngineShiftInput[] = shiftRows.map((s) => ({
      id: s.id,
      branch_id: s.branch_id,
      name: s.name,
      start_time: s.start_time,
      end_time: s.end_time,
      lunch_deduction_minutes: Number(s.lunch_deduction_minutes || 0),
      overtime_enabled: Boolean(s.overtime_enabled),
      overtime_limit_hours: Number(s.overtime_limit_hours || 0),
      check_type: s.check_type,
    }));

    const rangeStartObj = new Date(`${from_date}T00:00:00.000Z`);
    const rangeEndObj = new Date(`${to_date}T23:59:59.999Z`);

    const assignmentRows = await prisma.shiftAssignment.findMany({
      where: {
        user_id: { in: employeeIds },
        shift: {
          deleted_at: null,
          ...(branch_id ? { branch_id } : {}),
        },
        start_date: { lte: rangeEndObj },
        OR: [{ end_date: null }, { end_date: { gte: rangeStartObj } }],
      },
      select: {
        id: true,
        shift_id: true,
        user_id: true,
        start_date: true,
        end_date: true,
        excluded_dates: true,
        days_of_week: true,
      },
      orderBy: { id: 'asc' },
    });

    const shift_assignments: EngineShiftAssignmentInput[] = assignmentRows.map((a) => ({
      id: a.id,
      shift_id: a.shift_id,
      user_id: a.user_id,
      start_date: toPlainDate(a.start_date),
      end_date: a.end_date ? toPlainDate(a.end_date) : null,
      excluded_dates: parseJsonSafe<string[]>(a.excluded_dates, []),
      days_of_week: Array.isArray(a.days_of_week) ? (a.days_of_week as number[]) : null,
    }));

    // 4. Attendance records (padded by -1 / +2 days for timezone & overnight shifts)
    const windowStartUtc = new Date(`${addDaysPlainDate(from_date, -1)}T00:00:00.000Z`);
    const windowEndUtc = new Date(`${addDaysPlainDate(to_date, 2)}T23:59:59.999Z`);

    const attendanceRows = await prisma.attendance.findMany({
      where: {
        user_id: { in: employeeIds },
        ...(branch_id ? { shift: { branch_id } } : {}),
        OR: [
          { check_in_at: { gte: windowStartUtc, lte: windowEndUtc } },
          { device_time: { gte: windowStartUtc, lte: windowEndUtc } },
          { server_time: { gte: windowStartUtc, lte: windowEndUtc } },
        ],
      },
      include: {
        shift: { select: { branch_id: true, check_type: true } },
      },
      orderBy: { id: 'asc' },
    });

    const attendances: EngineAttendanceInput[] = attendanceRows.map((att) => {
      const attBranchId = att.shift?.branch_id || null;
      const geo = attBranchId ? branchGeoMap.get(attBranchId) : undefined;
      let insideGeofence: boolean | null = null;

      if (
        (att.shift?.check_type === 'gps' || att.method === 'gps') &&
        att.in_lat !== null &&
        att.in_lng !== null &&
        geo
      ) {
        const dist = haversineMeters(
          Number(att.in_lat),
          Number(att.in_lng),
          geo.lat,
          geo.lng
        );
        insideGeofence = dist <= geo.radius_m;
      }

      return {
        id: att.id,
        user_id: att.user_id,
        shift_id: att.shift_id,
        branch_id: attBranchId,
        check_in_at: toIso(att.check_in_at),
        check_out_at: toIso(att.check_out_at),
        method: att.method,
        status: att.status,
        sync_status: att.sync_status || 'synced',
        system_generated: Boolean(att.system_generated),
        inside_geofence: insideGeofence,
        geofence_authorized: false,
        fraud_flag: false,
        fraud_reason: null,
        notes: att.notes ?? null,
        device_time: toIso(att.device_time),
        server_time: toIso(att.server_time),
      };
    });

    // 5. Approved Leave Days (Read-only from Leave plugin if enabled)
    const approved_leaves: EngineApprovedLeaveDayInput[] = [];
    const leaveEnabled = this.isLeavePluginEnabled(params.leavePluginEnabledOverride);

    if (!leaveEnabled) {
      warnings.push(
        'Leave plugin is disabled; approved leave days were treated as none and no leave pay lines were generated.'
      );
    } else {
      let leaveRows: any[] = [];
      try {
        const placeholders = employeeIds.map(() => '?').join(', ');
        leaveRows = await prisma.$queryRawUnsafe(
          `SELECT r.*, lt.\`key\` AS leave_type_key, lt.name AS leave_type_name
           FROM leave_requests r
           JOIN leave_types lt ON lt.id = r.leave_type_id
           WHERE r.status = 'approved'
             AND r.user_id IN (${placeholders})
             AND r.start_date <= ?
             AND r.end_date >= ?
           ORDER BY r.start_date ASC, r.id ASC`,
          ...employeeIds,
          to_date,
          from_date
        );
      } catch {
        warnings.push(
          'Leave plugin tables could not be queried; approved leave days were treated as none.'
        );
        leaveRows = [];
      }

      for (const lr of leaveRows) {
        const lrStart = toPlainDate(lr.start_date);
        const lrEnd = toPlainDate(lr.end_date);
        const effStart = lrStart > from_date ? lrStart : from_date;
        const effEnd = lrEnd < to_date ? lrEnd : to_date;
        const dates = enumeratePlainDates(effStart, effEnd);

        const clashShifts = parseJsonSafe<any[] | null>(lr.clash_shifts, null);
        const rowPlannedMinutes =
          lr.planned_minutes !== undefined && lr.planned_minutes !== null
            ? Number(lr.planned_minutes)
            : null;

        for (const d of dates) {
          if (rowPlannedMinutes !== null && Number.isFinite(rowPlannedMinutes)) {
            approved_leaves.push({
              leave_request_id: lr.id,
              user_id: lr.user_id,
              leave_type_id: lr.leave_type_id,
              leave_type_key: lr.leave_type_key || 'leave',
              leave_type_name: lr.leave_type_name || 'Leave',
              date: d,
              is_half_day: Boolean(lr.is_half_day),
              half_day_period: lr.half_day_period ?? null,
              planned_minutes: Math.round(rowPlannedMinutes),
              branch_id: lr.branch_id ?? null,
            });
            continue;
          }

          if (!Array.isArray(clashShifts)) {
            throw new AppError(
              'LEAVE_PLANNED_MINUTES_MISSING',
              `Approved leave request '${lr.request_number || lr.id}' for user '${lr.user_id}' on ${d} does not contain planned_minutes or clash_shifts from the Leave plugin.`,
              422,
              {
                leave_request_id: lr.id,
                request_number: lr.request_number || null,
                user_id: lr.user_id,
                date: d,
                missing:
                  'leave_requests.planned_minutes (or clash_shifts[].planned_minutes) must be saved by the Leave plugin when leave is approved.',
              }
            );
          }

          const dayClashes = clashShifts.filter((c) => c && toPlainDate(c.date) === d);
          if (dayClashes.length === 0) {
            // No shift planned that day -> 0 planned minutes (per Section 7: "No shift planned that day: no leave pay")
            approved_leaves.push({
              leave_request_id: lr.id,
              user_id: lr.user_id,
              leave_type_id: lr.leave_type_id,
              leave_type_key: lr.leave_type_key || 'leave',
              leave_type_name: lr.leave_type_name || 'Leave',
              date: d,
              is_half_day: Boolean(lr.is_half_day),
              half_day_period: lr.half_day_period ?? null,
              planned_minutes: 0,
              branch_id: lr.branch_id ?? null,
            });
            continue;
          }

          // Check whether the Leave plugin saved planned_minutes on every clashing shift for this day
          let totalDayPlannedMinutes = 0;
          for (const clash of dayClashes) {
            if (
              typeof clash.planned_minutes !== 'number' ||
              !Number.isFinite(clash.planned_minutes)
            ) {
              throw new AppError(
                'LEAVE_PLANNED_MINUTES_MISSING',
                `Cannot calculate leave pay for approved leave '${lr.request_number || lr.id}' on ${d}: Leave plugin clash_shifts entry for shift '${clash.shift_name || clash.shift_id}' is missing planned_minutes (and lunch_deduction_minutes).`,
                422,
                {
                  leave_request_id: lr.id,
                  request_number: lr.request_number || null,
                  user_id: lr.user_id,
                  date: d,
                  shift_id: clash.shift_id || null,
                  missing:
                    'Leave plugin does not save planned_minutes (or lunch_deduction_minutes) in leave_requests / clash_shifts at approval time.',
                }
              );
            }
            totalDayPlannedMinutes += Math.round(clash.planned_minutes);
          }

          approved_leaves.push({
            leave_request_id: lr.id,
            user_id: lr.user_id,
            leave_type_id: lr.leave_type_id,
            leave_type_key: lr.leave_type_key || 'leave',
            leave_type_name: lr.leave_type_name || 'Leave',
            date: d,
            is_half_day: Boolean(lr.is_half_day),
            half_day_period: lr.half_day_period ?? null,
            planned_minutes: totalDayPlannedMinutes,
            branch_id: dayClashes[0]?.branch_id ?? lr.branch_id ?? null,
          });
        }
      }
    }

    // 6. Rate cards (employee_rates & branch_rates)
    const empPlaceholders = employeeIds.map(() => '?').join(', ');
    const empRateRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_employee_rates WHERE user_id IN (${empPlaceholders}) ORDER BY effective_from DESC, created_at DESC`,
      ...employeeIds
    );
    const branchRateRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT * FROM payroll_branch_rates ORDER BY effective_from DESC, created_at DESC`
    );

    const employee_rates: EmployeeRateCard[] = empRateRows.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      hourly_rate_pence: Number(r.hourly_rate_pence),
      overtime_type: r.overtime_type ?? null,
      overtime_rate_pence:
        r.overtime_rate_pence !== null && r.overtime_rate_pence !== undefined
          ? Number(r.overtime_rate_pence)
          : null,
      overtime_multiplier:
        r.overtime_multiplier !== null && r.overtime_multiplier !== undefined
          ? Number(r.overtime_multiplier)
          : null,
      effective_from: toPlainDate(r.effective_from),
      effective_from_time: r.effective_from_time ? String(r.effective_from_time).slice(0, 5) : null,
      effective_to: r.effective_to ? toPlainDate(r.effective_to) : null,
      reason: r.reason,
      created_by: r.created_by ?? null,
      request_id: r.request_id,
      created_at: toIso(r.created_at) || '',
    }));

    const branch_rates: BranchRateOverride[] = branchRateRows.map((r) => ({
      id: r.id,
      branch_id: r.branch_id,
      user_id: r.user_id ?? null,
      hourly_rate_pence:
        r.hourly_rate_pence !== null && r.hourly_rate_pence !== undefined
          ? Number(r.hourly_rate_pence)
          : null,
      overtime_type: r.overtime_type ?? null,
      overtime_rate_pence:
        r.overtime_rate_pence !== null && r.overtime_rate_pence !== undefined
          ? Number(r.overtime_rate_pence)
          : null,
      overtime_multiplier:
        r.overtime_multiplier !== null && r.overtime_multiplier !== undefined
          ? Number(r.overtime_multiplier)
          : null,
      effective_from: toPlainDate(r.effective_from),
      effective_from_time: r.effective_from_time ? String(r.effective_from_time).slice(0, 5) : null,
      effective_to: r.effective_to ? toPlainDate(r.effective_to) : null,
      reason: r.reason,
      created_by: r.created_by ?? null,
      request_id: r.request_id,
      created_at: toIso(r.created_at) || '',
    }));

    return {
      from_date,
      to_date,
      settings,
      branches,
      employees,
      shifts,
      shift_assignments,
      attendances,
      approved_leaves,
      employee_rates,
      branch_rates,
      warnings,
    };
  }
}

export const payrollDataLoader = new PayrollDataLoader();
