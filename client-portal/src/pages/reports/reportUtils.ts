import type {
  ClientBranchItem,
  DailyBranchReport,
  DailyReportResponse,
  GuardCoverageTimeline,
  GuardHoursItem,
  LogEntriesByType,
  MonthlyReportResponse,
  MonthlyWeekItem,
  PreviousMonthComparison,
  ReportDaySummaryItem,
  ReportExceptionItem,
  ReportIncidentItem,
  ReportPeriodType,
  ReportSummary,
  SecurityLogEntry,
  SecurityLogSection,
  WeeklyReportResponse,
  WorkingTimeRow,
  WorkingTimeStatus,
} from '../../types';
import {
  FALLBACK_BRANCH_TIMEZONE,
  formatTimeInZone,
  getTodayInZone,
  getViewerTimeZone,
} from '../../utils/timezone';

const VIEW_STORAGE_KEY = 'rsg_client_reports_last_view';
const BRANCH_STORAGE_KEY = 'rsg_client_reports_last_branch';

const memoryPrefs: { view: ReportPeriodType; branchId: string } = {
  view: 'daily',
  branchId: '',
};

export function loadStoredReportPrefs(): { view: ReportPeriodType; branchId: string } {
  let view: ReportPeriodType = memoryPrefs.view;
  let branchId = memoryPrefs.branchId;
  try {
    const v = localStorage.getItem(VIEW_STORAGE_KEY);
    if (v === 'daily' || v === 'weekly' || v === 'monthly') {
      view = v;
    }
    const b = localStorage.getItem(BRANCH_STORAGE_KEY);
    if (typeof b === 'string') {
      branchId = b;
    }
  } catch {
    // Fallback to in-memory prefs
  }
  return { view, branchId };
}

export function saveStoredReportPrefs(view: ReportPeriodType, branchId: string): void {
  memoryPrefs.view = view;
  memoryPrefs.branchId = branchId;
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, view);
    localStorage.setItem(BRANCH_STORAGE_KEY, branchId);
  } catch {
    // Ignore storage quota / restricted storage errors
  }
}

export function getTodayInTimezone(timeZone = FALLBACK_BRANCH_TIMEZONE): string {
  return getTodayInZone(timeZone || FALLBACK_BRANCH_TIMEZONE);
}

export function isValidPlainDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidPlainMonth(monthStr: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return false;
  const m = Number(monthStr.slice(5, 7));
  return m >= 1 && m <= 12;
}

export function addDaysPlain(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function addMonthsPlain(monthStr: string, deltaMonths: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getDayOfWeekPlain(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

export function getMondayOfWeek(dateStr: string): string {
  const dow = getDayOfWeekPlain(dateStr);
  const daysSinceMonday = dow === 0 ? 6 : dow - 1;
  return addDaysPlain(dateStr, -daysSinceMonday);
}

export function getTwentyFourMonthsAgoDate(todayStr: string): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  const targetYear = y - 2;
  const maxDay = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  return `${String(targetYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
}

export function getTwentyFourMonthsAgoMonth(currentMonthStr: string): string {
  const [y, m] = currentMonthStr.split('-').map(Number);
  return `${String(y - 2).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

export function getMinAllowedMonday(todayStr: string): string {
  const minDate = getTwentyFourMonthsAgoDate(todayStr);
  const mon = getMondayOfWeek(minDate);
  return mon < minDate ? addDaysPlain(mon, 7) : mon;
}

export function validatePeriodRange(
  view: ReportPeriodType,
  period: string,
  todayStr: string
): { valid: boolean; reason?: string } {
  const minDate = getTwentyFourMonthsAgoDate(todayStr);
  const currentMonth = todayStr.slice(0, 7);
  const minMonth = getTwentyFourMonthsAgoMonth(currentMonth);

  if (view === 'daily') {
    if (!isValidPlainDate(period)) {
      return { valid: false, reason: 'Please choose a valid calendar date (YYYY-MM-DD).' };
    }
    if (period > todayStr) {
      return { valid: false, reason: `Future dates (${period}) are not available.` };
    }
    if (period < minDate) {
      return { valid: false, reason: `Reports are only available for the past 24 months (earliest: ${minDate}).` };
    }
    return { valid: true };
  }

  if (view === 'weekly') {
    if (!isValidPlainDate(period)) {
      return { valid: false, reason: 'Please choose a valid week start date (YYYY-MM-DD).' };
    }
    if (getDayOfWeekPlain(period) !== 1) {
      return { valid: false, reason: 'Weekly reports must start on a Monday.' };
    }
    if (period > todayStr) {
      return { valid: false, reason: `Future weeks starting ${period} are not available.` };
    }
    if (period < minDate) {
      return { valid: false, reason: `Reports are only available for the past 24 months (earliest week: ${getMinAllowedMonday(todayStr)}).` };
    }
    return { valid: true };
  }

  if (!isValidPlainMonth(period)) {
    return { valid: false, reason: 'Please choose a valid month (YYYY-MM).' };
  }
  if (period > currentMonth) {
    return { valid: false, reason: `Future months (${period}) are not available.` };
  }
  if (period < minMonth) {
    return { valid: false, reason: `Reports are only available for the past 24 months (earliest: ${minMonth}).` };
  }
  return { valid: true };
}

export function switchPeriodNearest(
  fromView: ReportPeriodType,
  fromPeriod: string,
  toView: ReportPeriodType,
  todayStr: string
): string {
  const minDate = getTwentyFourMonthsAgoDate(todayStr);
  const currentMonth = todayStr.slice(0, 7);
  const minMonth = getTwentyFourMonthsAgoMonth(currentMonth);
  const currentMonday = getMondayOfWeek(todayStr);
  const minMonday = getMinAllowedMonday(todayStr);

  if (fromView === toView) return fromPeriod;

  if (toView === 'daily') {
    let candidate = todayStr;
    if (fromView === 'weekly' && isValidPlainDate(fromPeriod)) {
      const weekEnd = addDaysPlain(fromPeriod, 6);
      candidate = todayStr >= fromPeriod && todayStr <= weekEnd ? todayStr : fromPeriod;
    } else if (fromView === 'monthly' && isValidPlainMonth(fromPeriod)) {
      candidate = fromPeriod === currentMonth ? todayStr : `${fromPeriod}-01`;
    }
    if (candidate > todayStr) candidate = todayStr;
    if (candidate < minDate) candidate = minDate;
    return candidate;
  }

  if (toView === 'weekly') {
    let candidate = currentMonday;
    if (fromView === 'daily' && isValidPlainDate(fromPeriod)) {
      candidate = getMondayOfWeek(fromPeriod);
    } else if (fromView === 'monthly' && isValidPlainMonth(fromPeriod)) {
      if (fromPeriod === currentMonth) {
        candidate = currentMonday;
      } else {
        const firstDay = `${fromPeriod}-01`;
        const dow = getDayOfWeekPlain(firstDay);
        candidate = dow === 1 ? firstDay : addDaysPlain(firstDay, dow === 0 ? 1 : 8 - dow);
      }
    }
    if (candidate > currentMonday) candidate = currentMonday;
    if (candidate < minMonday) candidate = minMonday;
    return candidate;
  }

  // toView === 'monthly'
  let candidate = currentMonth;
  if (fromView === 'daily' && isValidPlainDate(fromPeriod)) {
    candidate = fromPeriod.slice(0, 7);
  } else if (fromView === 'weekly' && isValidPlainDate(fromPeriod)) {
    candidate = fromPeriod.slice(0, 7);
  }
  if (candidate > currentMonth) candidate = currentMonth;
  if (candidate < minMonth) candidate = minMonth;
  return candidate;
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatDayShort(dateStr: string): string {
  if (!isValidPlainDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = getDayOfWeekPlain(dateStr);
  return `${SHORT_WEEKDAYS[dow]} ${d} ${SHORT_MONTHS[m - 1]}`;
}

export function formatDayWithYear(dateStr: string): string {
  if (!isValidPlainDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = getDayOfWeekPlain(dateStr);
  return `${SHORT_WEEKDAYS[dow]} ${d} ${SHORT_MONTHS[m - 1]} ${y}`;
}

export function formatWeekRangeLabel(weekStart: string): string {
  if (!isValidPlainDate(weekStart)) return weekStart;
  const weekEnd = addDaysPlain(weekStart, 6);
  const [sy, sm, sd] = weekStart.split('-').map(Number);
  const [ey, em, ed] = weekEnd.split('-').map(Number);
  const sDow = SHORT_WEEKDAYS[getDayOfWeekPlain(weekStart)];
  const eDow = SHORT_WEEKDAYS[getDayOfWeekPlain(weekEnd)];

  if (sy === ey) {
    return `${sDow} ${sd} ${SHORT_MONTHS[sm - 1]} to ${eDow} ${ed} ${SHORT_MONTHS[em - 1]} ${ey}`;
  }
  return `${sDow} ${sd} ${SHORT_MONTHS[sm - 1]} ${sy} to ${eDow} ${ed} ${SHORT_MONTHS[em - 1]} ${ey}`;
}

export function formatWeekBreadcrumbLabel(startDate: string, endDate: string): string {
  if (!isValidPlainDate(startDate) || !isValidPlainDate(endDate)) return `${startDate} to ${endDate}`;
  const [, sm, sd] = startDate.split('-').map(Number);
  const [, em, ed] = endDate.split('-').map(Number);
  if (sm === em) {
    return `Week ${sd} to ${ed} ${SHORT_MONTHS[em - 1]}`;
  }
  return `Week ${sd} ${SHORT_MONTHS[sm - 1]} to ${ed} ${SHORT_MONTHS[em - 1]}`;
}

export function formatShortMonthLabel(monthStr: string): string {
  if (!isValidPlainMonth(monthStr)) return monthStr;
  const [y, m] = monthStr.split('-').map(Number);
  return `${SHORT_MONTHS[m - 1]} ${y}`;
}

export function formatLongMonthLabel(monthStr: string): string {
  if (!isValidPlainMonth(monthStr)) return monthStr;
  const [y, m] = monthStr.split('-').map(Number);
  return `${LONG_MONTHS[m - 1]} ${y}`;
}

export function formatHhmm(
  isoStr: string | null | undefined,
  timeZone?: string | null
): string {
  if (!isoStr) return '--:--';
  return formatTimeInZone(isoStr, timeZone || getViewerTimeZone());
}

export function parseReportsHash(hash: string): {
  view?: ReportPeriodType;
  period?: string;
  branchId?: string;
} {
  try {
    const clean = (hash || '').replace(/^#/, '').trim();
    if (!clean) return {};
    const params = new URLSearchParams(clean);
    const rawBranch = params.get('branch');
    const branchId =
      typeof rawBranch === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(rawBranch.trim())
        ? rawBranch.trim()
        : undefined;

    if (params.has('daily')) {
      const val = (params.get('daily') || '').trim();
      if (isValidPlainDate(val)) {
        return { view: 'daily', period: val, branchId };
      }
      return { branchId };
    }
    if (params.has('weekly')) {
      const val = (params.get('weekly') || '').trim();
      if (isValidPlainDate(val)) {
        return { view: 'weekly', period: getMondayOfWeek(val), branchId };
      }
      return { branchId };
    }
    if (params.has('monthly')) {
      const val = (params.get('monthly') || '').trim();
      if (isValidPlainMonth(val)) {
        return { view: 'monthly', period: val, branchId };
      }
      return { branchId };
    }
    return { branchId };
  } catch {
    return {};
  }
}

export function buildReportsHash(
  view: ReportPeriodType,
  period: string,
  branchId: string
): string {
  const parts = [`${view}=${encodeURIComponent(period)}`];
  if (branchId) {
    parts.push(`branch=${encodeURIComponent(branchId)}`);
  }
  return `#${parts.join('&')}`;
}

function slugifySegment(text: string): string {
  return (text || 'All-Branches')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'All-Branches';
}

export function buildFriendlyExportFilename(params: {
  period: ReportPeriodType;
  date?: string;
  weekStart?: string;
  month?: string;
  branchName: string;
  format: 'pdf' | 'xlsx';
}): string {
  const typeLabel =
    params.period === 'daily' ? 'Daily' : params.period === 'weekly' ? 'Weekly' : 'Monthly';
  const branchSlug = slugifySegment(params.branchName);
  const periodToken =
    params.period === 'daily'
      ? params.date || ''
      : params.period === 'weekly'
      ? params.weekStart || ''
      : params.month || '';
  return `RSG-${typeLabel}-Report-${branchSlug}-${periodToken}.${params.format}`;
}

export function getInitials(name: string | null | undefined): string {
  const clean = (name || '').trim();
  if (!clean) return 'SO';
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function resolveBranchName(
  branchId: string,
  branches: ClientBranchItem[]
): string {
  if (!branchId) return 'All Branches';
  return (branches || []).find((b) => b.id === branchId)?.name || 'Selected Branch';
}

// ── API Response Validation & Safe Normalization ────────────────────────────
function isRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Blob);
}

function safeNum(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function safeStr(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : val == null ? fallback : String(val);
}

function safeStrOrNull(val: unknown): string | null {
  return typeof val === 'string' ? val : null;
}

function safeSummary(raw: unknown): ReportSummary {
  const r = isRecord(raw) ? raw : {};
  return {
    shifts_planned: safeNum(r.shifts_planned),
    shifts_delivered: safeNum(r.shifts_delivered),
    hours_on_site: safeNum(r.hours_on_site),
    guards_on_duty: safeNum(r.guards_on_duty),
    late_count: safeNum(r.late_count),
    absent_count: safeNum(r.absent_count),
    log_entries: safeNum(r.log_entries),
    incidents: safeNum(r.incidents),
  };
}

const VALID_STATUSES = new Set<WorkingTimeStatus>([
  'ON_TIME',
  'LATE',
  'LEFT_EARLY',
  'NOT_WORKED',
  'NO_CLOCK_OUT',
  'ON_DUTY',
]);

function safeStatus(val: unknown): WorkingTimeStatus {
  const s = safeStr(val) as WorkingTimeStatus;
  return VALID_STATUSES.has(s) ? s : 'NOT_WORKED';
}

function safeWorkingTimeRows(raw: unknown): WorkingTimeRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((r) => ({
    date: safeStr(r.date),
    branch_id: safeStr(r.branch_id),
    branch_name: safeStr(r.branch_name, 'Site'),
    branchTimeZone: safeStrOrNull(r.branchTimeZone ?? r.branch_timezone),
    guard_name: safeStr(r.guard_name, 'Guard'),
    shift_name: safeStr(r.shift_name, 'Shift'),
    scheduled_start: safeStrOrNull(r.scheduled_start),
    scheduled_end: safeStrOrNull(r.scheduled_end),
    actual_clock_in: safeStrOrNull(r.actual_clock_in),
    actual_clock_out: safeStrOrNull(r.actual_clock_out),
    local_clock_in: safeStrOrNull(r.local_clock_in),
    local_clock_out: safeStrOrNull(r.local_clock_out),
    hours_on_site: safeNum(r.hours_on_site),
    status: safeStatus(r.status),
    late_minutes: r.late_minutes == null ? null : safeNum(r.late_minutes),
  }));
}

function safeCoverage(raw: unknown): GuardCoverageTimeline[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((g) => ({
    guard_name: safeStr(g.guard_name, 'Guard'),
    ranges: Array.isArray(g.ranges)
      ? g.ranges.filter(isRecord).map((rg) => ({
          shift_name: safeStr(rg.shift_name, 'Shift'),
          start: safeStr(rg.start),
          end: safeStrOrNull(rg.end),
          start_minute: safeNum(rg.start_minute),
          end_minute: rg.end_minute == null ? null : safeNum(rg.end_minute),
          local_start: safeStr(rg.local_start, '--:--'),
          local_end: safeStrOrNull(rg.local_end),
          status: safeStatus(rg.status),
          is_ongoing: Boolean(rg.is_ongoing),
        }))
      : [],
  }));
}

function safeSecurityLog(raw: unknown): SecurityLogSection {
  if (!isRecord(raw)) {
    return { available: false, unavailable_reason: 'Security log data is unavailable.', entries: [] };
  }
  const entries: SecurityLogEntry[] = Array.isArray(raw.entries)
    ? raw.entries.filter(isRecord).map((e) => ({
        id: safeStr(e.id),
        entry_number: safeStr(e.entry_number),
        branch_id: safeStr(e.branch_id),
        branch_name: safeStr(e.branch_name, 'Site'),
        branchTimeZone: safeStrOrNull(e.branchTimeZone ?? e.branch_timezone),
        time: safeStr(e.time || e.occurred_at),
        local_time: safeStr(e.local_time, '--:--'),
        type: safeStr(e.type, 'other'),
        type_label: safeStr(e.type_label, 'Other'),
        narrative: safeStr(e.narrative),
        guard_name: safeStr(e.guard_name, 'Guard'),
        attachments: Array.isArray(e.attachments)
          ? e.attachments.filter(isRecord).map((a) => ({
              id: safeStr(a.id),
              file_name: safeStr(a.file_name, 'attachment'),
              file_type: safeStr(a.file_type),
              file_size: safeNum(a.file_size),
              download_url: safeStr(a.download_url),
            }))
          : [],
      }))
    : [];

  return {
    available: typeof raw.available === 'boolean' ? raw.available : true,
    unavailable_reason: safeStr(raw.unavailable_reason) || undefined,
    entries,
  };
}

function safeIncidents(raw: unknown): ReportIncidentItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((inc) => ({
    id: safeStr(inc.id),
    incident_number: safeStr(inc.incident_number, 'INC'),
    branch_id: safeStr(inc.branch_id),
    branch_name: safeStr(inc.branch_name, 'Site'),
    branchTimeZone: safeStrOrNull(inc.branchTimeZone ?? inc.branch_timezone),
    category: safeStr(inc.category, 'Incident'),
    severity: safeStr(inc.severity, 'medium'),
    status: inc.status === 'closed' ? 'closed' : 'approved',
    time: safeStr(inc.time || inc.occurred_at),
    date: safeStr(inc.date),
    local_time: safeStr(inc.local_time, '--:--'),
    title: safeStr(inc.title),
    short_description: safeStr(inc.short_description),
    photos: Array.isArray(inc.photos)
      ? inc.photos.filter(isRecord).map((p) => ({
          id: safeStr(p.id),
          file_name: safeStr(p.file_name, 'photo'),
          file_type: safeStr(p.file_type),
          download_url: safeStr(p.download_url),
        }))
      : [],
    pdf_url: safeStr(inc.pdf_url),
  }));
}

function safeExceptions(raw: unknown): ReportExceptionItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((ex) => ({
    type: ex.type === 'LATE' ? 'LATE' : 'NOT_WORKED',
    date: safeStr(ex.date),
    branch_id: safeStr(ex.branch_id),
    branch_name: safeStr(ex.branch_name, 'Site'),
    branchTimeZone: safeStrOrNull(ex.branchTimeZone ?? ex.branch_timezone),
    guard_name: safeStr(ex.guard_name, 'Guard'),
    shift_name: safeStr(ex.shift_name, 'Shift'),
    scheduled_start: safeStrOrNull(ex.scheduled_start),
    scheduled_end: safeStrOrNull(ex.scheduled_end),
    actual_clock_in: safeStrOrNull(ex.actual_clock_in),
    late_minutes: ex.late_minutes == null ? null : safeNum(ex.late_minutes),
  }));
}

function safeHoursPerGuard(raw: unknown): GuardHoursItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((g) => ({
    guard_name: safeStr(g.guard_name, 'Guard'),
    hours_on_site: safeNum(g.hours_on_site),
  }));
}

function safeLogEntriesByType(raw: unknown): LogEntriesByType {
  if (!isRecord(raw)) {
    return {
      available: false,
      unavailable_reason: 'Security log breakdown is unavailable.',
      total: 0,
      counts: {},
    };
  }
  const counts: Record<string, number> = {};
  let computedTotal = 0;
  if (isRecord(raw.counts)) {
    for (const [k, v] of Object.entries(raw.counts)) {
      const n = safeNum(v, -1);
      if (n >= 0) {
        counts[k] = n;
        computedTotal += n;
      }
    }
  }
  return {
    available: typeof raw.available === 'boolean' ? raw.available : true,
    unavailable_reason: safeStr(raw.unavailable_reason) || undefined,
    total: raw.total !== undefined ? safeNum(raw.total, computedTotal) : computedTotal,
    counts,
  };
}

function safeDaySummaries(raw: unknown): ReportDaySummaryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((d) => ({
    date: safeStr(d.date),
    isPartial: Boolean(d.isPartial),
    summary: safeSummary(d.summary),
  }));
}

export function normalizeDailyReport(raw: unknown): DailyReportResponse | null {
  if (!isRecord(raw) || !isRecord(raw.summary)) return null;
  const securityLog = safeSecurityLog(raw.security_log);
  const branches: DailyBranchReport[] = Array.isArray(raw.branches)
    ? raw.branches.filter(isRecord).map((b) => ({
        branch_id: safeStr(b.branch_id),
        branch_name: safeStr(b.branch_name, 'Site'),
        timezone: safeStr(b.timeZone ?? b.timezone, FALLBACK_BRANCH_TIMEZONE),
        timeZone: safeStrOrNull(b.timeZone) ?? undefined,
        timeZoneLabel: safeStrOrNull(b.timeZoneLabel) ?? undefined,
        is_partial: Boolean(b.is_partial ?? b.isPartial),
        summary: safeSummary(b.summary),
        working_time: safeWorkingTimeRows(b.working_time),
        coverage: safeCoverage(b.coverage),
        security_log: safeSecurityLog(b.security_log),
        incidents: safeIncidents(b.incidents),
        exceptions: safeExceptions(b.exceptions),
      }))
    : [];

  return {
    report_type: 'daily',
    date: safeStr(raw.date),
    branch_id: safeStrOrNull(raw.branch_id),
    branch_name: safeStr(raw.branch_name, 'All branches'),
    isPartial: Boolean(raw.isPartial),
    generatedAt: safeStr(raw.generatedAt),
    summary: safeSummary(raw.summary),
    security_log_available:
      typeof raw.security_log_available === 'boolean'
        ? raw.security_log_available
        : securityLog.available,
    security_log_unavailable_reason:
      safeStr(raw.security_log_unavailable_reason) || securityLog.unavailable_reason,
    branches,
    working_time: safeWorkingTimeRows(raw.working_time),
    coverage: safeCoverage(raw.coverage),
    security_log: securityLog,
    incidents: safeIncidents(raw.incidents),
    exceptions: safeExceptions(raw.exceptions),
  };
}

export function normalizeWeeklyReport(raw: unknown): WeeklyReportResponse | null {
  if (!isRecord(raw) || !isRecord(raw.summary) || !Array.isArray(raw.days)) return null;
  return {
    report_type: 'weekly',
    week_start: safeStr(raw.week_start),
    week_end: safeStr(raw.week_end),
    branch_id: safeStrOrNull(raw.branch_id),
    branch_name: safeStr(raw.branch_name, 'All branches'),
    isPartial: Boolean(raw.isPartial),
    generatedAt: safeStr(raw.generatedAt),
    summary: safeSummary(raw.summary),
    days: safeDaySummaries(raw.days),
    hours_per_guard: safeHoursPerGuard(raw.hours_per_guard),
    log_entries_by_type: safeLogEntriesByType(raw.log_entries_by_type),
    incidents: safeIncidents(raw.incidents),
    exceptions: safeExceptions(raw.exceptions),
  };
}

export function normalizeMonthlyReport(raw: unknown): MonthlyReportResponse | null {
  if (!isRecord(raw) || !isRecord(raw.summary) || !Array.isArray(raw.days)) return null;

  const weeks: MonthlyWeekItem[] = Array.isArray(raw.weeks)
    ? raw.weeks.filter(isRecord).map((w) => ({
        week_number: safeNum(w.week_number, 1),
        start_date: safeStr(w.start_date),
        end_date: safeStr(w.end_date),
        days_count: safeNum(w.days_count, 7),
        is_clipped: Boolean(w.is_clipped),
        isPartial: Boolean(w.isPartial),
        partial_reasons: Array.isArray(w.partial_reasons)
          ? w.partial_reasons.filter(
              (r): r is 'clipped_month_boundary' | 'current_period' =>
                r === 'clipped_month_boundary' || r === 'current_period'
            )
          : [],
        summary: safeSummary(w.summary),
      }))
    : [];

  let prevComp: PreviousMonthComparison | undefined;
  if (isRecord(raw.previous_month_comparison)) {
    const pmc = raw.previous_month_comparison;
    const toMetric = (m: unknown) => {
      const r = isRecord(m) ? m : {};
      return {
        current: safeNum(r.current),
        previous: safeNum(r.previous),
        delta: safeNum(r.delta),
        percent_change: r.percent_change == null ? null : safeNum(r.percent_change),
      };
    };
    prevComp = {
      previous_month: safeStr(pmc.previous_month),
      hours_on_site: toMetric(pmc.hours_on_site),
      late: toMetric(pmc.late),
      absent: toMetric(pmc.absent),
      incidents: toMetric(pmc.incidents),
    };
  }

  return {
    report_type: 'monthly',
    month: safeStr(raw.month),
    start_date: safeStr(raw.start_date),
    end_date: safeStr(raw.end_date),
    branch_id: safeStrOrNull(raw.branch_id),
    branch_name: safeStr(raw.branch_name, 'All branches'),
    isPartial: Boolean(raw.isPartial),
    generatedAt: safeStr(raw.generatedAt),
    summary: safeSummary(raw.summary),
    weeks,
    days: safeDaySummaries(raw.days),
    hours_per_guard: safeHoursPerGuard(raw.hours_per_guard),
    log_entries_by_type: safeLogEntriesByType(raw.log_entries_by_type),
    incidents: safeIncidents(raw.incidents),
    exceptions: safeExceptions(raw.exceptions),
    previous_month_comparison: prevComp,
  };
}
