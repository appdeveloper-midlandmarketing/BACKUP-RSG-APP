import crypto from 'crypto';
import cron from 'node-cron';
import { Role } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { payrollService } from './payroll.service';
import { payrollPhaseCService } from './payroll.phase-c.service';
import { emitPayrollEvent } from './payroll.events';
import { invalidateLivePayrollCache } from './payroll.live.service';
import { resolveAttendanceWorkDate, type EngineShiftAssignmentInput, type EngineShiftInput } from './payroll.engine';
import { addDaysPlainDate, getLocalPartsInTimezone, resolveTimezone } from './payroll.timezone';

let jobStarted = false;
let isRunning = false;
let isWatcherRunning = false;
const lastRunLocalDateByBranch = new Map<string, string>();

function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

const toPlainDate = (val: unknown): string => {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
};

const toIso = (val: unknown): string => {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
};

/**
 * Checks each active branch's local time in its own IANA time zone against
 * settings.daily_pay_generation_time (default 06:00) and triggers the nightly daily-pay job
 * per branch once per branch-local day.
 */
export async function tickPayrollDailyPayCron(nowOverride?: Date): Promise<{
  triggered: boolean;
  target_date?: string;
  triggered_branches?: Array<{ branch_id: string; timezone: string; target_date: string }>;
}> {
  if (isRunning) return { triggered: false };
  isRunning = true;

  try {
    const settings = await payrollService.getSettings();
    const now = nowOverride || new Date();
    const targetTime = settings.daily_pay_generation_time || '06:00';

    const branches = await prisma.branch.findMany({
      where: { deleted_at: null, is_active: true },
      select: { id: true, name: true, timezone: true },
    });

    const triggeredBranches: Array<{ branch_id: string; timezone: string; target_date: string }> = [];
    let lastTargetDate: string | undefined;

    for (const branch of branches) {
      const branchTz = resolveTimezone(branch.timezone || settings.timezone);
      const local = getLocalPartsInTimezone(now, branchTz);
      if (local.time !== targetTime || lastRunLocalDateByBranch.get(branch.id) === local.date) {
        continue;
      }

      lastRunLocalDateByBranch.set(branch.id, local.date);
      const yesterday = addDaysPlainDate(local.date, -1);
      const result = await payrollPhaseCService.runNightlyDailyPayJobForBranch(
        branch.id,
        branchTz,
        yesterday
      );
      lastTargetDate = result.target_date;
      triggeredBranches.push({
        branch_id: branch.id,
        timezone: branchTz,
        target_date: result.target_date,
      });

      // eslint-disable-next-line no-console
      console.log(
        `💷 [PayrollCron] Nightly daily pay generated for branch '${branch.name}' (${branchTz}) on ${result.regenerated_dates.join(', ')} (${result.total_records} records).`
      );
    }

    // Fallback when no branches exist (e.g. unit/smoke environments): preserve global check
    if (branches.length === 0) {
      const fallbackTz = resolveTimezone(settings.timezone);
      const local = getLocalPartsInTimezone(now, fallbackTz);
      if (local.time === targetTime && lastRunLocalDateByBranch.get('__default__') !== local.date) {
        lastRunLocalDateByBranch.set('__default__', local.date);
        const yesterday = addDaysPlainDate(local.date, -1);
        const result = await payrollPhaseCService.runNightlyDailyPayJob(yesterday);
        lastTargetDate = result.target_date;
        return { triggered: true, target_date: result.target_date };
      }
    }

    if (triggeredBranches.length === 0) {
      return { triggered: false };
    }

    return {
      triggered: true,
      target_date: lastTargetDate,
      triggered_branches: triggeredBranches,
    };
  } finally {
    isRunning = false;
  }
}

/**
 * 1-minute watcher job that inspects recently closed or edited attendance records
 * (without modifying any core attendance code) and generates/regenerates daily pay idempotently.
 * - Generates final daily pay within 1 minute of clock-out if missed by the event hook
 * - Regenerates automatically if a clock-out is corrected later (while period is OPEN / IN_REVIEW)
 * - Never duplicates records and never alters APPROVED or LOCKED weeks
 */
export async function tickClosedAttendanceWatcher(nowOverride?: Date): Promise<{
  checked_groups: number;
  generated_count: number;
  regenerated_keys: string[];
}> {
  if (isWatcherRunning) {
    return { checked_groups: 0, generated_count: 0, regenerated_keys: [] };
  }
  isWatcherRunning = true;

  try {
    const settings = await payrollService.getSettings();
    const now = nowOverride || new Date();
    const lookbackStart = new Date(now.getTime() - 48 * 3600 * 1000);

    const closedAttendances = await prisma.attendance.findMany({
      where: {
        check_out_at: { not: null },
        updated_at: { gte: lookbackStart },
        user: { role: { not: Role.admin } },
      },
      include: {
        shift: {
          include: {
            branch: { select: { id: true, timezone: true } },
          },
        },
      },
      orderBy: { updated_at: 'asc' },
    });

    if (!closedAttendances || closedAttendances.length === 0) {
      return { checked_groups: 0, generated_count: 0, regenerated_keys: [] };
    }

    const userIds = Array.from(new Set(closedAttendances.map((a) => String(a.user_id))));
    let engineAssignments: EngineShiftAssignmentInput[] = [];
    try {
      const assignRows = await prisma.shiftAssignment.findMany({
        where: { user_id: { in: userIds }, shift: { deleted_at: null } },
        select: {
          id: true,
          shift_id: true,
          user_id: true,
          start_date: true,
          end_date: true,
          excluded_dates: true,
          days_of_week: true,
        },
      });
      engineAssignments = assignRows.map((a) => ({
        id: String(a.id),
        shift_id: String(a.shift_id),
        user_id: String(a.user_id),
        start_date: toPlainDate(a.start_date),
        end_date: a.end_date ? toPlainDate(a.end_date) : null,
        excluded_dates: parseJsonSafe<string[]>(a.excluded_dates, []),
        days_of_week: Array.isArray(a.days_of_week) ? (a.days_of_week as number[]) : null,
      }));
    } catch {
      engineAssignments = [];
    }

    // Group closed attendances by (user_id, work_date)
    const groups = new Map<
      string,
      {
        userId: string;
        workDate: string;
        branchId: string | null;
        attendances: typeof closedAttendances;
      }
    >();

    for (const att of closedAttendances) {
      if (!att.check_in_at || !att.check_out_at) continue;
      const tz = resolveTimezone(att.shift?.branch?.timezone || settings.timezone);
      const shiftInput: EngineShiftInput | null = att.shift
        ? {
            id: String(att.shift.id),
            branch_id: String(att.shift.branch_id),
            name: String(att.shift.name),
            start_time: String(att.shift.start_time),
            end_time: String(att.shift.end_time),
            lunch_deduction_minutes: Number(att.shift.lunch_deduction_minutes || 0),
            overtime_enabled: Boolean(att.shift.overtime_enabled),
            overtime_limit_hours: Number(att.shift.overtime_limit_hours || 0),
            check_type: att.shift.check_type ? String(att.shift.check_type) : undefined,
          }
        : null;

      const workDate = resolveAttendanceWorkDate(
        {
          id: String(att.id),
          user_id: String(att.user_id),
          shift_id: att.shift_id ?? null,
          branch_id: att.shift?.branch_id ?? null,
          check_in_at: toIso(att.check_in_at),
          check_out_at: toIso(att.check_out_at),
          method: String(att.method || 'gps'),
          status: String(att.status || 'present'),
          sync_status: String(att.sync_status || 'synced'),
          system_generated: Boolean(att.system_generated),
        },
        shiftInput,
        tz,
        engineAssignments
      );

      if (!workDate) continue;
      const key = `${att.user_id}::${workDate}`;
      const existingGroup = groups.get(key);
      if (existingGroup) {
        existingGroup.attendances.push(att);
      } else {
        groups.set(key, {
          userId: String(att.user_id),
          workDate,
          branchId: att.shift?.branch_id ?? null,
          attendances: [att],
        });
      }
    }

    let generatedCount = 0;
    const regeneratedKeys: string[] = [];

    for (const [key, group] of groups.entries()) {
      const fingerprintParts = [...group.attendances]
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .map(
          (a) =>
            `${a.id}|${toIso(a.check_in_at)}|${toIso(a.check_out_at)}|${a.status}|${Boolean(
              a.system_generated
            )}|${a.sync_status}`
        )
        .join(';');
      const fpHash = crypto.createHash('sha256').update(fingerprintParts).digest('hex').slice(0, 24);
      const watcherRequestId = `watcher-daily-${group.userId}-${group.workDate}-${fpHash}`;

      const checkoutHookRequestIds = new Set(
        group.attendances.map(
          (a) => `checkout-daily-${a.id}-${toIso(a.check_out_at)}`
        )
      );

      const maxAttUpdatedMs = Math.max(
        ...group.attendances.map((a) =>
          a.updated_at ? new Date(a.updated_at).getTime() : 0
        )
      );

      const existingDailyRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT pdp.id, pdp.status, pdp.request_id, pdp.updated_at, pp.status AS period_status
         FROM payroll_daily_pay pdp
         LEFT JOIN payroll_periods pp ON pp.id = pdp.period_id
         WHERE pdp.user_id = ? AND pdp.work_date = ?
         LIMIT 1`,
        group.userId,
        group.workDate
      );

      if (existingDailyRows.length > 0) {
        const existing = existingDailyRows[0];
        const pStatus = String(existing.period_status || '');
        if (pStatus === 'APPROVED' || pStatus === 'LOCKED') {
          continue;
        }

        const existingReqId = existing.request_id ? String(existing.request_id) : '';
        const existingStatus = String(existing.status || '');
        const existingUpdatedMs = existing.updated_at
          ? new Date(existing.updated_at).getTime()
          : 0;

        if (
          existingStatus !== 'IN_PROGRESS' &&
          (existingReqId === watcherRequestId ||
            (group.attendances.length === 1 && checkoutHookRequestIds.has(existingReqId)) ||
            (existingUpdatedMs > 0 && existingUpdatedMs >= maxAttUpdatedMs && maxAttUpdatedMs > 0))
        ) {
          continue;
        }
      }

      try {
        const result = await payrollPhaseCService.generateDailyPayForDate({
          date: group.workDate,
          userId: group.userId,
          generatedBy: 'checkout_watcher',
          generatedByName: 'Shift Close Watcher',
          requestId: watcherRequestId,
        });

        if (!result.idempotent_replay) {
          generatedCount += 1;
          regeneratedKeys.push(key);
          invalidateLivePayrollCache();
          emitPayrollEvent({
            type: 'daily_pay_generated',
            user_id: group.userId,
            branch_id: group.branchId,
            work_date: group.workDate,
            period_id: result.period.id,
          });
        }
      } catch (err: any) {
        if (err?.code !== 'PERIOD_LOCKED') {
          // eslint-disable-next-line no-console
          console.error(
            `❌ [PayrollCron] Closed-attendance watcher failed for ${key}:`,
            err?.message || err
          );
        }
      }
    }

    return {
      checked_groups: groups.size,
      generated_count: generatedCount,
      regenerated_keys: regeneratedKeys,
    };
  } finally {
    isWatcherRunning = false;
  }
}

export function initPayrollJobs(): void {
  if (jobStarted) return;

  cron.schedule('* * * * *', async () => {
    try {
      await tickClosedAttendanceWatcher();
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.error('❌ [PayrollCron] Error in closed-attendance watcher:', err?.message || err);
    }

    try {
      await tickPayrollDailyPayCron();
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.error('❌ [PayrollCron] Error in nightly daily pay job:', err?.message || err);
    }
  });

  jobStarted = true;
  // eslint-disable-next-line no-console
  console.log('⏰ [PayrollCron] Nightly daily pay & 1-minute shift-close watcher started');
}

export function resetPayrollCronForTest(): void {
  lastRunLocalDateByBranch.clear();
  isRunning = false;
  isWatcherRunning = false;
}
