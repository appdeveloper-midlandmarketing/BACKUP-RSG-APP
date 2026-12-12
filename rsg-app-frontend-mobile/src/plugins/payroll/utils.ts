import { theme } from '../../theme';
import type {
  DayDisplayStatus,
  GuardDailyPayView,
  LiveShiftEarnings,
  PayLineType,
  PayPeriodChipStatus,
  PayQueryCategory,
  PayQueryOutcome,
  PayQueryStatus,
} from './types';

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function getTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function getMondayOfWeekYmd(ymd: string): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  return addDaysYmd(ymd, diffToMon);
}

export function enumerateWeekDates(mondayYmd: string): string[] {
  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    days.push(addDaysYmd(mondayYmd, i));
  }
  return days;
}

/**
 * Formats YYYY-MM-DD as "Mon 30 Nov" (or with year when includeYear=true).
 */
export function formatShortDayDate(ymd?: string | null, includeYear = false): string {
  if (!ymd) return '—';
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayName = SHORT_DAYS[dt.getUTCDay()];
  const monthName = SHORT_MONTHS[dt.getUTCMonth()];
  return includeYear ? `${dayName} ${d} ${monthName} ${y}` : `${dayName} ${d} ${monthName}`;
}

/**
 * Formats Monday..Sunday span as "Mon 30 Nov to Sun 6 Dec".
 */
export function formatWeekRange(startYmd: string, endYmd: string): string {
  const sy = startYmd.slice(0, 4);
  const ey = endYmd.slice(0, 4);
  return `${formatShortDayDate(startYmd, sy !== ey)} to ${formatShortDayDate(endYmd, false)}`;
}

export function formatMoneyPence(
  pence: number | null | undefined,
  hideAmounts = false,
  currency = 'GBP'
): string {
  if (hideAmounts) return '£••••';
  if (pence === null || pence === undefined) return '—';
  const neg = pence < 0;
  const abs = Math.abs(Math.round(pence));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const sym = currency === 'GBP' ? '£' : `${currency} `;
  return `${neg ? '-' : ''}${sym}${whole}.${frac}`;
}

export function formatHoursFromMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '0h';
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const sign = minutes < 0 ? '-' : '';
  if (m === 0) return `${sign}${h}h`;
  return `${sign}${h}h ${m}m`;
}

export function formatTimeOnly(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTimeCompact(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function deriveDayDisplayStatus(day: GuardDailyPayView): DayDisplayStatus {
  if (day.status_chip === 'PENDING_REVIEW' || day.is_pending_review) return 'PENDING_REVIEW';
  if (day.status_chip === 'IN_PROGRESS') return 'IN_PROGRESS';
  const hasLeaveOnly =
    (day.paid_leave_minutes > 0 || day.unpaid_leave_minutes > 0) &&
    day.regular_minutes === 0 &&
    day.overtime_minutes === 0 &&
    day.premium_minutes === 0;
  if (hasLeaveOnly) return 'LEAVE';
  return day.status_chip || day.status || 'PROVISIONAL';
}

export function getDayChipMeta(status: DayDisplayStatus | PayPeriodChipStatus): {
  label: string;
  textColor: string;
  bgColor: string;
  borderColor: string;
} {
  switch (status) {
    case 'APPROVED':
    case 'LOCKED':
      return {
        label: status === 'LOCKED' ? 'Locked' : 'Approved',
        textColor: theme.colors.success,
        bgColor: theme.colors.successBg,
        borderColor: theme.colors.successBorder,
      };
    case 'PENDING_REVIEW':
      return {
        label: 'Pending review',
        textColor: theme.colors.warning,
        bgColor: theme.colors.warningBg,
        borderColor: theme.colors.warningBorder,
      };
    case 'IN_PROGRESS':
      return {
        label: 'In progress',
        textColor: theme.colors.info,
        bgColor: theme.colors.infoBg,
        borderColor: theme.colors.infoBorder,
      };
    case 'LEAVE':
      return {
        label: 'Leave',
        textColor: theme.colors.success,
        bgColor: theme.colors.successBg,
        borderColor: theme.colors.successBorder,
      };
    case 'PROVISIONAL':
    default:
      return {
        label: 'Provisional',
        textColor: theme.colors.textMuted,
        bgColor: theme.colors.backgroundDarker,
        borderColor: theme.colors.border,
      };
  }
}

export function getDayRowTitle(day: GuardDailyPayView): string {
  if (day.shift_name) return day.shift_name;
  if (day.attendance?.shift_name) return day.attendance.shift_name;
  if (day.paid_leave_minutes > 0) return 'Paid leave';
  if (day.unpaid_leave_minutes > 0) return 'Unpaid leave';
  if (day.absent_minutes > 0) return 'Absent';
  if (day.adjustment_minutes !== 0 || day.lines.some((l) => l.line_type === 'ADJUSTMENT')) {
    return 'Adjustment';
  }
  if (day.is_pending_review) return 'Shift pending review';
  if (day.total_paid_minutes === 0) return 'No shift / Rest day';
  return 'Shift worked';
}

export function explainPendingReviewSimple(day: GuardDailyPayView): string {
  const joinedNotes = [...(day.notes || []), ...(day.explanation || [])].join(' ').toLowerCase();
  if (joinedNotes.includes('missing') && joinedNotes.includes('clock-out')) {
    return 'No clock-out time was recorded for this shift. Payroll is checking your payable end time before releasing pay.';
  }
  if (joinedNotes.includes('system') && joinedNotes.includes('clock-out')) {
    return 'This shift ended with an automatic clock-out. Payroll is confirming your payable finish time.';
  }
  if (joinedNotes.includes('geofence') || joinedNotes.includes('outside')) {
    return 'Your check-in location was outside the site boundary and is being verified by your manager.';
  }
  if (joinedNotes.includes('rate')) {
    return 'Your pay rate card for this date is being confirmed by the payroll team.';
  }
  if (joinedNotes.includes('overtime') || joinedNotes.includes('extra')) {
    return 'Extra time after shift end is awaiting manager approval before pay is finalised.';
  }
  if (day.status_chip === 'IN_PROGRESS') {
    return 'This shift is still running or awaiting clock-out. Pay will update automatically after you clock out.';
  }
  return 'This day has an open payroll check and is held temporarily for review — it is not a final £0.00.';
}

export function getPayLineLabel(type: PayLineType, premiumKind?: string | null): string {
  switch (type) {
    case 'REGULAR':
      return 'Regular hours';
    case 'OVERTIME':
      return 'Overtime';
    case 'PREMIUM':
      if (premiumKind === 'night') return 'Night premium';
      if (premiumKind === 'weekend') return 'Weekend premium';
      if (premiumKind === 'bank_holiday') return 'Bank holiday premium';
      return 'Premium hours';
    case 'PAID_LEAVE':
      return 'Paid leave';
    case 'UNPAID_LEAVE':
      return 'Unpaid leave';
    case 'ABSENT':
      return 'Absent';
    case 'ADJUSTMENT':
      return 'Adjustment';
    default:
      return type;
  }
}

export const PAY_QUERY_CATEGORIES: Array<{ key: PayQueryCategory; label: string }> = [
  { key: 'missing_hours', label: 'Missing hours' },
  { key: 'wrong_rate', label: 'Wrong rate' },
  { key: 'overtime_not_paid', label: 'Overtime not paid' },
  { key: 'leave_pay', label: 'Leave pay' },
  { key: 'deduction', label: 'Deduction' },
  { key: 'other', label: 'Other' },
];

export function getQueryCategoryLabel(cat: PayQueryCategory): string {
  return PAY_QUERY_CATEGORIES.find((c) => c.key === cat)?.label || cat;
}

export function getQueryStatusMeta(status: PayQueryStatus): {
  label: string;
  textColor: string;
  bgColor: string;
  borderColor: string;
} {
  switch (status) {
    case 'OPEN':
      return {
        label: 'Open',
        textColor: theme.colors.danger,
        bgColor: theme.colors.dangerBg,
        borderColor: theme.colors.dangerBorder,
      };
    case 'REOPENED':
      return {
        label: 'Reopened',
        textColor: theme.colors.danger,
        bgColor: theme.colors.dangerBg,
        borderColor: theme.colors.dangerBorder,
      };
    case 'IN_REVIEW':
      return {
        label: 'In review',
        textColor: theme.colors.warning,
        bgColor: theme.colors.warningBg,
        borderColor: theme.colors.warningBorder,
      };
    case 'ANSWERED':
      return {
        label: 'Answered',
        textColor: theme.colors.info,
        bgColor: theme.colors.infoBg,
        borderColor: theme.colors.infoBorder,
      };
    case 'RESOLVED':
      return {
        label: 'Resolved',
        textColor: theme.colors.success,
        bgColor: theme.colors.successBg,
        borderColor: theme.colors.successBorder,
      };
    default:
      return {
        label: status,
        textColor: theme.colors.textMuted,
        bgColor: theme.colors.backgroundDarker,
        borderColor: theme.colors.border,
      };
  }
}

export function getQueryOutcomeLabel(outcome: PayQueryOutcome | null): string {
  switch (outcome) {
    case 'NO_CHANGE':
      return 'No change';
    case 'ADJUSTMENT_CREATED':
      return 'Adjustment created';
    case 'ATTENDANCE_CORRECTED':
      return 'Attendance corrected';
    case 'OTHER':
      return 'Other';
    default:
      return 'Resolved';
  }
}

export function formatDurationHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

/**
 * Computes live worked seconds and live earned pence matching the backend half-up integer math.
 */
export function computeLiveShiftMetrics(
  shift: LiveShiftEarnings,
  nowMs: number,
  clockOffsetMs = 0
): { netWorkedSeconds: number; liveGrossPence: number | null } {
  const adjustedNow = nowMs + clockOffsetMs;
  const checkInMs = new Date(shift.check_in_at).getTime();
  if (Number.isNaN(checkInMs)) {
    return {
      netWorkedSeconds: shift.net_worked_seconds,
      liveGrossPence: shift.live_gross_pence,
    };
  }
  const elapsedSeconds = Math.max(0, Math.floor((adjustedNow - checkInMs) / 1000));
  let totalBreakSeconds = Math.max(0, Math.floor(shift.accumulated_break_seconds || 0));
  if (shift.is_on_break && shift.break_started_at) {
    const breakStartMs = new Date(shift.break_started_at).getTime();
    if (!Number.isNaN(breakStartMs)) {
      totalBreakSeconds += Math.max(0, Math.floor((adjustedNow - breakStartMs) / 1000));
    }
  }
  const lunchSeconds = Math.max(0, Math.floor(shift.lunch_deduction_minutes || 0)) * 60;
  const appliedLunchSeconds =
    lunchSeconds > 0 && elapsedSeconds > lunchSeconds ? lunchSeconds : 0;
  const netWorkedSeconds = Math.max(0, elapsedSeconds - totalBreakSeconds - appliedLunchSeconds);
  const liveGrossPence =
    shift.hourly_rate_pence !== null && shift.hourly_rate_pence !== undefined
      ? netWorkedSeconds === 0
        ? 0
        : Math.floor((netWorkedSeconds * shift.hourly_rate_pence + 1800) / 3600)
      : null;
  return { netWorkedSeconds, liveGrossPence };
}
