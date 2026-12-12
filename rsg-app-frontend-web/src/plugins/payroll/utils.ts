import type {
  LiveRateKind,
  PayrollAdjustmentType,
  PayrollDailyPayStatus,
  PayrollPeriodStatus,
  PayrollTicketCategory,
  PayrollTicketOutcome,
  PayrollTicketStatus,
  PayrollUiStage,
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

/**
 * Formats YYYY-MM-DD as "Mon 30 Nov" (or "Mon 30 Nov 2026" when includeYear=true).
 */
export function formatShortDayDate(ymd?: string | null, includeYear = false): string {
  if (!ymd) return '—';
  const clean = ymd.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return ymd;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayName = SHORT_DAYS[dt.getUTCDay()];
  const monthName = SHORT_MONTHS[dt.getUTCMonth()];
  return includeYear ? `${dayName} ${d} ${monthName} ${y}` : `${dayName} ${d} ${monthName}`;
}

/**
 * Formats a period span like "Mon 30 Nov to Sun 6 Dec 2026".
 */
export function formatPeriodRange(startDate?: string | null, endDate?: string | null): string {
  if (!startDate || !endDate) return '—';
  const startYear = startDate.slice(0, 4);
  const endYear = endDate.slice(0, 4);
  const includeStartYear = startYear !== endYear;
  return `${formatShortDayDate(startDate, includeStartYear)} to ${formatShortDayDate(endDate, true)}`;
}

/**
 * Formats integer pence as GBP with sign, e.g. £153.00 or -£15.00.
 */
export function formatMoneyPence(pence: number | null | undefined, currency = 'GBP'): string {
  if (pence === null || pence === undefined) return '—';
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(pence);
  const symbol = currency === 'GBP' ? '£' : `${currency} `;
  return `${sign}${symbol}${(abs / 100).toFixed(2)}`;
}

/**
 * Converts a signed pounds string (e.g. "18.50" or "-15.00") to integer pence.
 */
export function signedPoundsToPence(val: string): number | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (!/^-?\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const isNeg = trimmed.startsWith('-');
  const unsigned = isNeg ? trimmed.slice(1) : trimmed;
  const [whole, frac = ''] = unsigned.split('.');
  const pence = (Number(whole) * 100 + Number(frac.padEnd(2, '0'))) * (isNeg ? -1 : 1);
  return Number.isSafeInteger(pence) ? pence : null;
}

/**
 * Formats integer minutes into compact hours, e.g. "11.5h" or "11h 30m".
 */
export function formatMinutesAsHours(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '0h';
  const sign = minutes < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (m === 0) return `${sign}${h}h`;
  return `${sign}${h}h ${m}m`;
}

export function formatDateTimeUk(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeOnly(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function enumerateDatesBetween(startDate: string, endDate: string): string[] {
  const res: string[] = [];
  const [sy, sm, sd] = startDate.slice(0, 10).split('-').map(Number);
  const [ey, em, ed] = endDate.slice(0, 10).split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  while (cur <= end) {
    res.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return res;
}

export function getInitials(name?: string | null): string {
  if (!name) return 'SO';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function isPeriodApprovedFrozen(status?: PayrollPeriodStatus | null): boolean {
  return status === 'APPROVED' || status === 'LOCKED';
}

export function getPeriodUiStage(status: PayrollPeriodStatus): PayrollUiStage {
  if (status === 'APPROVED' || status === 'LOCKED') return 'APPROVED';
  if (status === 'IN_REVIEW') return 'CHECK';
  return 'WEEK_RUNNING';
}

export function getPeriodStatusLabel(status: PayrollPeriodStatus): string {
  switch (status) {
    case 'OPEN':
      return 'Week running';
    case 'IN_REVIEW':
      return 'Check';
    case 'APPROVED':
    case 'LOCKED':
      return 'Approved';
    default:
      return status;
  }
}

export function getPeriodStatusTooltip(status: PayrollPeriodStatus): string {
  switch (status) {
    case 'OPEN':
      return 'The week is still going on; pay updates automatically as shifts finish.';
    case 'IN_REVIEW':
      return 'Check this week’s pay, fix any problems, and approve when everything is ready.';
    case 'APPROVED':
    case 'LOCKED':
      return 'Pay amounts are frozen and this week’s worked hours appear in Billing.';
    default:
      return '';
  }
}

export function getPeriodStatusBadgeClass(status: PayrollPeriodStatus): string {
  switch (status) {
    case 'OPEN':
      return 'badge-neutral';
    case 'IN_REVIEW':
      return 'badge-info';
    case 'APPROVED':
    case 'LOCKED':
      return 'badge-success';
    default:
      return 'badge-neutral';
  }
}

export function getPeriodHistoryActionLabel(action: string): string {
  switch (action) {
    case 'CALCULATED':
      return 'Checked';
    case 'APPROVED':
    case 'LOCKED':
    case 'APPROVED_AND_LOCKED':
      return 'Approved';
    case 'UNLOCKED':
      return 'Reopened';
    default:
      return action.replace(/_/g, ' ');
  }
}

export function getDayStatusLabel(status: PayrollDailyPayStatus): string {
  switch (status) {
    case 'PROVISIONAL':
      return 'Final (waiting for week approval)';
    case 'PENDING_REVIEW':
      return 'Needs checking';
    case 'IN_PROGRESS':
      return 'Live';
    case 'APPROVED':
    case 'LOCKED':
      return 'Approved';
    default:
      return status;
  }
}

export function getDayStatusBadgeClass(status: PayrollDailyPayStatus): string {
  switch (status) {
    case 'PROVISIONAL':
      return 'badge-info';
    case 'PENDING_REVIEW':
      return 'badge-warning';
    case 'IN_PROGRESS':
      return 'badge-success';
    case 'APPROVED':
    case 'LOCKED':
      return 'badge-success';
    default:
      return 'badge-neutral';
  }
}

export const EXCEPTION_META: Record<
  string,
  { label: string; whyBlocks: string; resolveHint: string }
> = {
  missing_clock_out: {
    label: 'Missing clock-out',
    whyBlocks: 'Guard clocked in without a clock-out; unpaid until payable end time or unpaid confirmed.',
    resolveHint: 'Enter the verified payable end time (creates a time correction) or mark unpaid.',
  },
  system_generated_clock_out: {
    label: 'System-generated clock-out',
    whyBlocks: 'Auto clock-out proves nothing; requires admin confirmation of payable time.',
    resolveHint: 'Enter the verified payable end time (creates a time correction) or mark unpaid.',
  },
  pending_sync_or_unverified: {
    label: 'Pending sync / unverified',
    whyBlocks: 'Offline attendance record has not been verified by the server.',
    resolveHint: 'Wait for device sync, or approve / mark unpaid with a reason.',
  },
  outside_geofence: {
    label: 'Outside geofence',
    whyBlocks: 'GPS clock-in was outside the branch geofence without prior authorisation.',
    resolveHint: 'Approve with a reason or mark unpaid.',
  },
  fraud_flag: {
    label: 'Fraud flag',
    whyBlocks: 'Attendance triggered a GPS/travel/duplicate integrity flag.',
    resolveHint: 'Review attendance evidence, then approve or mark unpaid.',
  },
  overlapping_attendance: {
    label: 'Overlapping attendance',
    whyBlocks: 'Two attendance records overlap for the same guard.',
    resolveHint: 'Approve the valid attendance record and mark the duplicate unpaid.',
  },
  no_pay_rate: {
    label: 'No pay rate',
    whyBlocks: 'No active hourly rate card exists for this guard on the work date.',
    resolveHint: 'Add a rate card in Rates and Rules and recalculate, or mark unpaid/ignore.',
  },
  extra_time_above_limit: {
    label: 'Extra time above limit',
    whyBlocks: 'Minutes worked after scheduled end exceeded the shift overtime limit.',
    resolveHint: 'Approve extra minutes as overtime or ignore.',
  },
  extra_time_not_allowed: {
    label: 'Extra time not allowed',
    whyBlocks: 'Shift has overtime disabled; extra minutes after shift end are held.',
    resolveHint: 'Approve extra minutes as overtime or ignore.',
  },
  absent_without_leave: {
    label: 'Absent without leave',
    whyBlocks: 'Planned shift had no attendance and no approved leave record.',
    resolveHint: 'Confirm unpaid (e.g. no-show/sick call) or add approved leave in Leave plugin.',
  },
};

export function getExceptionLabel(type: string): string {
  return EXCEPTION_META[type]?.label || type.replace(/_/g, ' ');
}

export function getAdjustmentTypeLabel(type: PayrollAdjustmentType): string {
  switch (type) {
    case 'TIME_CORRECTION':
      return 'Time correction';
    case 'BONUS':
      return 'Bonus';
    case 'DEDUCTION':
      return 'Deduction';
    case 'PREVIOUS_PERIOD_CORRECTION':
      return 'Previous period correction';
    case 'ADVANCE_REPAYMENT':
      return 'Advance repayment';
    default:
      return type;
  }
}

export function getTicketCategoryLabel(cat: PayrollTicketCategory): string {
  switch (cat) {
    case 'missing_hours':
      return 'Missing hours';
    case 'wrong_rate':
      return 'Wrong rate';
    case 'overtime_not_paid':
      return 'Overtime not paid';
    case 'leave_pay':
      return 'Leave pay';
    case 'deduction':
      return 'Deduction';
    case 'other':
      return 'Other';
    default:
      return cat;
  }
}

export function getTicketStatusLabel(status: PayrollTicketStatus): string {
  switch (status) {
    case 'OPEN':
      return 'Open';
    case 'IN_REVIEW':
      return 'Checking';
    case 'ANSWERED':
      return 'Answered';
    case 'RESOLVED':
      return 'Resolved';
    case 'REOPENED':
      return 'Reopened';
    default:
      return status;
  }
}

export function getTicketStatusBadgeClass(status: PayrollTicketStatus): string {
  switch (status) {
    case 'OPEN':
      return 'badge-danger';
    case 'REOPENED':
      return 'badge-danger';
    case 'IN_REVIEW':
      return 'badge-warning';
    case 'ANSWERED':
      return 'badge-info';
    case 'RESOLVED':
      return 'badge-success';
    default:
      return 'badge-neutral';
  }
}

export function getTicketOutcomeLabel(outcome: PayrollTicketOutcome | null): string {
  if (!outcome) return '—';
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
      return outcome;
  }
}

export function formatTicketAge(ageDays?: number): string {
  if (ageDays === undefined || ageDays === null) return '—';
  if (ageDays === 0) return 'Today';
  if (ageDays === 1) return '1 day';
  return `${ageDays} days`;
}

export function formatDurationHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function getLiveRateKindLabel(kind: LiveRateKind): string {
  switch (kind) {
    case 'normal':
      return 'Normal';
    case 'overtime':
      return 'Overtime';
    case 'night':
      return 'Night';
    case 'weekend':
      return 'Weekend';
    case 'bank_holiday':
      return 'Bank holiday';
    default:
      return 'No rate';
  }
}

export function getLiveRateKindClass(kind: LiveRateKind): string {
  if (kind === 'overtime') return 'pr-rate-kind-pill pr-rate-kind-pill--overtime';
  if (kind === 'night' || kind === 'weekend' || kind === 'bank_holiday') {
    return 'pr-rate-kind-pill pr-rate-kind-pill--premium';
  }
  return 'pr-rate-kind-pill';
}
