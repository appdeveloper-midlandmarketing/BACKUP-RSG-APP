import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import jsonwebtoken from 'jsonwebtoken';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';
import { assertClientBranchScope } from './client-portal.middleware';
import {
  addDaysPlainDate,
  clipMonthWeeks,
  computeShiftWindowInTimezone,
  DEFAULT_REPORT_TIMEZONE,
  enumeratePlainDates,
  getCurrentMondayPlainDate,
  getDayOfWeekPlainDate,
  getLocalPartsInTimezone,
  getMonthBounds,
  getTwentyFourMonthsAgoDate,
  getTwentyFourMonthsAgoMonth,
  isValidPlainDate,
  parseHhmmToMinutes,
  resolveTimezone,
} from './client-portal.reports.timezone';
import type {
  ClientAuthPayload,
  CoverageRange,
  DailyBranchReport,
  DailyReportResponse,
  GuardCoverageTimeline,
  GuardHoursItem,
  LogEntriesByType,
  MonthComparisonMetric,
  MonthlyReportResponse,
  MonthlyWeekItem,
  ReportDaySummaryItem,
  ReportExceptionItem,
  ReportIncidentItem,
  ReportIncidentPhoto,
  ReportSummary,
  SecurityLogAttachment,
  SecurityLogEntry,
  WeeklyReportResponse,
  WorkingTimeRow,
  WorkingTimeStatus,
} from './types';

// ──────────────────────────────────────────────────────────────────────────────
// CONSTANTS & HELPERS
// ──────────────────────────────────────────────────────────────────────────────

const LATE_GRACE_MINUTES = 15;
const LEFT_EARLY_GRACE_MINUTES = 15;
const SIGNED_URL_TTL_SECONDS = 3600; // 60 minutes (exceeds max 15m finished-period cache)
const CACHE_TTL_PARTIAL_MS = 60 * 1000; // 60 seconds for current period
const CACHE_TTL_FINISHED_MS = 15 * 60 * 1000; // 15 minutes for finished periods
const MAX_CACHE_ENTRIES = 500;

const OB_ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);
const OB_ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const OB_TYPE_LABELS: Record<string, string> = {
  visitor: 'Visitor',
  vehicle: 'Vehicle',
  delivery: 'Delivery',
  cctv_check: 'CCTV check',
  keys: 'Keys',
  fire_alarm: 'Fire alarm',
  gate: 'Gate',
  hazard: 'Hazard',
  instruction: 'Instruction',
  other: 'Other',
};

const ATTACHMENT_HMAC_KEY = crypto
  .createHmac('sha256', env.JWT_ACCESS_SECRET)
  .update('rsg-client-report-attachment-v1')
  .digest();

function roundHours(val: number): number {
  return Math.round(val * 100) / 100;
}

function emptySummary(): ReportSummary {
  return {
    shifts_planned: 0,
    shifts_delivered: 0,
    hours_on_site: 0,
    guards_on_duty: 0,
    late_count: 0,
    absent_count: 0,
    log_entries: 0,
    incidents: 0,
  };
}

function addSummary(acc: ReportSummary, item: ReportSummary): ReportSummary {
  return {
    shifts_planned: acc.shifts_planned + item.shifts_planned,
    shifts_delivered: acc.shifts_delivered + item.shifts_delivered,
    hours_on_site: roundHours(acc.hours_on_site + item.hours_on_site),
    guards_on_duty: acc.guards_on_duty + item.guards_on_duty,
    late_count: acc.late_count + item.late_count,
    absent_count: acc.absent_count + item.absent_count,
    log_entries: acc.log_entries + item.log_entries,
    incidents: acc.incidents + item.incidents,
  };
}

function truncateText(text: string | null | undefined, maxLen = 220): string {
  const clean = (text || '').trim().replace(/\s+/g, ' ');
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trimEnd()}...`;
}

/**
 * Defensive client-specific redaction on occurrence narratives and incident descriptions.
 * Removes internal markers, email addresses, and phone numbers.
 */
export function redactForClient(text: string | null | undefined): string {
  if (!text) return '';
  let out = String(text);
  // Strip explicit internal/hidden/redacted tagged blocks
  out = out.replace(/\[(INTERNAL|HIDDEN|REDACTED)\][\s\S]*?\[\/\1\]/gi, '[REDACTED]');
  // Strip email addresses
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[REDACTED EMAIL]');
  // Strip UK / international phone numbers
  out = out.replace(/(?:\+44\s?7\d{3}|\b07\d{3}|\+44\s?\d{2,4}|\b0[1238]\d{2,3})[\s-]?\d{3}[\s-]?\d{3,4}\b/g, '[REDACTED PHONE]');
  out = out.replace(/\+\d{1,3}[\s-]?\d{3,4}[\s-]?\d{3,4}(?:[\s-]?\d{1,4})?\b/g, '[REDACTED PHONE]');
  return out;
}

export function isOccurrenceBookPluginEnabled(): boolean {
  try {
    // Lazy require avoids circular import with plugin.list.ts
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { plugins } = require('../plugin.list') as {
      plugins: Array<{ name: string; enabled: boolean }>;
    };
    return Boolean(plugins.find((p) => p.name === 'occurrence-book')?.enabled);
  } catch {
    return false;
  }
}

export function isIncidentsPluginEnabled(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { plugins } = require('../plugin.list') as {
      plugins: Array<{ name: string; enabled: boolean }>;
    };
    return Boolean(plugins.find((p) => p.name === 'incidents')?.enabled);
  } catch {
    return false;
  }
}

function parseJsonArray<T = unknown>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toPlainDateVal(val: Date | string): string {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

// ──────────────────────────────────────────────────────────────────────────────
// CLIENT-SCOPED CACHE (never shared across clients)
// ──────────────────────────────────────────────────────────────────────────────

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const reportCache = new Map<string, CacheEntry<unknown>>();

export function clearClientReportCache(): void {
  reportCache.clear();
}

function getCached<T>(key: string): T | null {
  const entry = reportCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    reportCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  if (reportCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = reportCache.keys().next().value;
    if (oldestKey) reportCache.delete(oldestKey);
  }
  reportCache.set(key, {
    expiresAt: Date.now() + ttlMs,
    value,
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// SIGNED ATTACHMENT URLS (CLIENT-ONLY, TIME-LIMITED)
// ──────────────────────────────────────────────────────────────────────────────

export function buildSignedAttachmentUrl(
  kind: 'ob' | 'incident',
  attachmentId: string,
  clientId: string,
  ttlSeconds = SIGNED_URL_TTL_SECONDS
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${kind}:${attachmentId}:${clientId}:${exp}`;
  const sig = crypto.createHmac('sha256', ATTACHMENT_HMAC_KEY).update(payload).digest('hex');
  return `/client/reports/attachments/${kind}/${encodeURIComponent(attachmentId)}?clientId=${encodeURIComponent(clientId)}&exp=${exp}&sig=${sig}`;
}

function verifyAttachmentSignature(
  kind: string,
  attachmentId: string,
  clientId: string,
  expStr: string,
  sig: string
): void {
  if (kind !== 'ob' && kind !== 'incident') {
    throw new AppError('BAD_REQUEST', 'Invalid attachment kind', 400);
  }
  const exp = Number(expStr);
  if (!clientId || !Number.isInteger(exp) || !sig || !/^[0-9a-f]{64}$/i.test(sig)) {
    throw new AppError('FORBIDDEN', 'Invalid or missing attachment signature', 403);
  }
  const expected = crypto
    .createHmac('sha256', ATTACHMENT_HMAC_KEY)
    .update(`${kind}:${attachmentId}:${clientId}:${exp}`)
    .digest('hex');

  const sigBuf = Buffer.from(sig.toLowerCase(), 'utf8');
  const expBuf = Buffer.from(expected.toLowerCase(), 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new AppError('FORBIDDEN', 'Invalid attachment signature', 403);
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec > exp) {
    throw new AppError('LINK_EXPIRED', 'Signed attachment download link has expired', 403);
  }
}

function inferMimeType(filePath: string, storedType?: string | null): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.pdf') return 'application/pdf';
  return storedType || 'application/octet-stream';
}

// ──────────────────────────────────────────────────────────────────────────────
// INTERNAL PRELOADED DATA TYPES (STRICTLY PRIVACY-MINIMIZED)
// ──────────────────────────────────────────────────────────────────────────────

interface LoadedBranch {
  id: string;
  name: string;
  timezone: string;
}

interface LoadedAssignment {
  id: string;
  shift_id: string;
  user_id: string;
  guard_name: string;
  branch_id: string;
  shift_name: string;
  start_time: string;
  end_time: string;
  start_date: string;
  end_date: string | null;
  excluded_dates: string[];
  days_of_week: number[] | null;
}

interface LoadedAttendance {
  id: string;
  user_id: string;
  guard_name: string;
  branch_id: string;
  shift_id: string | null;
  shift_name: string | null;
  start_time: string | null;
  end_time: string | null;
  check_in_at: Date | null;
  check_out_at: Date | null;
  device_time: Date;
  server_time: Date;
  status: string;
  work_date: string; // resolved local start date in branch timezone
}

interface LoadedOccurrenceEntry {
  id: string;
  entry_number: string;
  branch_id: string;
  branch_name: string;
  guard_name: string;
  type: string;
  type_label: string;
  narrative: string;
  time_of_event: Date;
  local_time: string;
  work_date: string; // resolved in branch timezone (overnight belongs to shift start day)
  attachments: SecurityLogAttachment[];
}

interface LoadedIncident {
  id: string;
  incident_number: string;
  branch_id: string;
  branch_name: string;
  category: string;
  severity: string;
  status: 'approved' | 'closed';
  time_of_event: Date;
  local_time: string;
  work_date: string; // resolved in branch timezone
  title: string;
  short_description: string;
  photos: ReportIncidentPhoto[];
  pdf_url: string;
}

interface LoadedReportDataset {
  branches: LoadedBranch[];
  assignmentsByBranch: Map<string, LoadedAssignment[]>;
  attendancesByBranchDate: Map<string, LoadedAttendance[]>;
  occurrencesByBranchDate: Map<string, LoadedOccurrenceEntry[]>;
  incidentsByBranchDate: Map<string, LoadedIncident[]>;
  obAvailable: boolean;
  obUnavailableReason?: string;
}

// ──────────────────────────────────────────────────────────────────────────────
// SERVICE CLASS
// ──────────────────────────────────────────────────────────────────────────────

export class ClientPortalReportsService {
  /**
   * Resolves target client and branches (checking strict branch scope when branchId provided).
   */
  private async resolveClientAndBranches(
    clientId: string,
    branchId?: string
  ): Promise<{
    client: { id: string; name: string; code: string };
    branches: LoadedBranch[];
    branchDisplayName: string;
  }> {
    if (branchId) {
      await assertClientBranchScope(clientId, branchId);
    }

    const clientRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, code FROM clients WHERE id = ? LIMIT 1`,
      clientId
    );
    if (!clientRows || clientRows.length === 0) {
      throw new AppError('NOT_FOUND', 'Client account not found', 404);
    }
    const client = {
      id: String(clientRows[0].id),
      name: String(clientRows[0].name),
      code: String(clientRows[0].code),
    };

    const branchRows = await prisma.branch.findMany({
      where: {
        client_id: clientId,
        deleted_at: null,
        ...(branchId ? { id: branchId } : {}),
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        timezone: true,
      },
    });

    const branches: LoadedBranch[] = branchRows.map((b) => ({
      id: b.id,
      name: b.name,
      timezone: resolveTimezone(b.timezone),
    }));

    const branchDisplayName = branchId
      ? branches[0]?.name || 'Selected Branch'
      : 'All Branches';

    return { client, branches, branchDisplayName };
  }

  /**
   * Resolves reference "today" across target branches (uses branch timezone if single branch,
   * or Europe/London when querying all branches / client has no branches).
   */
  private getReferenceToday(branches: LoadedBranch[], now = new Date()): string {
    if (branches.length === 1) {
      return getLocalPartsInTimezone(now, branches[0].timezone).date;
    }
    return getLocalPartsInTimezone(now, DEFAULT_REPORT_TIMEZONE).date;
  }

  private validateDailyDate(dateInput: string | undefined, branches: LoadedBranch[], now = new Date()): {
    date: string;
    referenceToday: string;
  } {
    const referenceToday = this.getReferenceToday(branches, now);
    const date = dateInput?.trim() || referenceToday;

    if (!isValidPlainDate(date)) {
      throw new AppError('VALIDATION_ERROR', 'date must be a valid calendar date in YYYY-MM-DD format.', 400);
    }
    if (date > referenceToday) {
      throw new AppError('FUTURE_DATE_NOT_ALLOWED', `Reports cannot be generated for future dates (${date}).`, 400);
    }
    const minDate = getTwentyFourMonthsAgoDate(referenceToday);
    if (date < minDate) {
      throw new AppError(
        'DATE_TOO_OLD',
        `Reports are only available for the past 24 months (earliest allowed date: ${minDate}).`,
        400
      );
    }
    return { date, referenceToday };
  }

  private validateWeeklyStart(weekStartInput: string | undefined, branches: LoadedBranch[], now = new Date()): {
    weekStart: string;
    weekEnd: string;
    referenceToday: string;
  } {
    const referenceToday = this.getReferenceToday(branches, now);
    const weekStart = weekStartInput?.trim() || getCurrentMondayPlainDate(referenceToday);

    if (!isValidPlainDate(weekStart)) {
      throw new AppError('VALIDATION_ERROR', 'weekStart must be a valid calendar date in YYYY-MM-DD format.', 400);
    }
    if (getDayOfWeekPlainDate(weekStart) !== 1) {
      throw new AppError('INVALID_WEEK_START', 'weekStart must be a Monday (YYYY-MM-DD).', 400);
    }
    if (weekStart > referenceToday) {
      throw new AppError('FUTURE_DATE_NOT_ALLOWED', `Reports cannot be generated for future weeks (${weekStart}).`, 400);
    }
    const minDate = getTwentyFourMonthsAgoDate(referenceToday);
    if (weekStart < minDate) {
      throw new AppError(
        'DATE_TOO_OLD',
        `Reports are only available for the past 24 months (earliest allowed weekStart: ${minDate}).`,
        400
      );
    }
    return {
      weekStart,
      weekEnd: addDaysPlainDate(weekStart, 6),
      referenceToday,
    };
  }

  private validateMonth(monthInput: string | undefined, branches: LoadedBranch[], now = new Date()): {
    month: string;
    referenceToday: string;
    currentMonth: string;
  } {
    const referenceToday = this.getReferenceToday(branches, now);
    const currentMonth = referenceToday.slice(0, 7);
    const month = monthInput?.trim() || currentMonth;

    if (!/^\d{4}-\d{2}$/.test(month)) {
      throw new AppError('VALIDATION_ERROR', 'month must be in YYYY-MM format (e.g. 2026-12).', 400);
    }
    const mNum = Number(month.slice(5, 7));
    if (mNum < 1 || mNum > 12) {
      throw new AppError('VALIDATION_ERROR', 'month must have a valid month between 01 and 12.', 400);
    }
    if (month > currentMonth) {
      throw new AppError('FUTURE_DATE_NOT_ALLOWED', `Reports cannot be generated for future months (${month}).`, 400);
    }
    const minMonth = getTwentyFourMonthsAgoMonth(currentMonth);
    if (month < minMonth) {
      throw new AppError(
        'DATE_TOO_OLD',
        `Reports are only available for the past 24 months (earliest allowed month: ${minMonth}).`,
        400
      );
    }
    return { month, referenceToday, currentMonth };
  }

  /**
   * Resolves local shift occurrence date (YYYY-MM-DD) for an attendance or occurrence timestamp.
   * Overnight shifts (end_time <= start_time) attribute early-morning timestamps before end_time
   * to the previous calendar day when the shift started.
   */
  private resolveLocalOccurrenceDate(
    utcDate: Date,
    branchTz: string,
    shift?: { start_time: string; end_time: string } | null
  ): string {
    const local = getLocalPartsInTimezone(utcDate, branchTz);
    if (!shift) return local.date;

    const isOvernight = shift.end_time <= shift.start_time;
    if (isOvernight) {
      const endMins = parseHhmmToMinutes(shift.end_time);
      if (local.minutesFromMidnight <= endMins) {
        return addDaysPlainDate(local.date, -1);
      }
    }
    return local.date;
  }

  /**
   * Set-based data loader for an entire range [fromDate, toDate].
   * Executes a fixed small number of queries regardless of range length (zero per-day loops).
   */
  private async loadClientReportRangeData(
    clientId: string,
    branches: LoadedBranch[],
    fromDate: string,
    toDate: string
  ): Promise<LoadedReportDataset> {
    const branchMap = new Map(branches.map((b) => [b.id, b]));
    const branchIds = branches.map((b) => b.id);

    const assignmentsByBranch = new Map<string, LoadedAssignment[]>();
    const attendancesByBranchDate = new Map<string, LoadedAttendance[]>();
    const occurrencesByBranchDate = new Map<string, LoadedOccurrenceEntry[]>();
    const incidentsByBranchDate = new Map<string, LoadedIncident[]>();

    const obEnabled = isOccurrenceBookPluginEnabled();
    const obUnavailableReason = obEnabled ? undefined : 'Occurrence Book plugin is disabled';

    if (branchIds.length === 0) {
      return {
        branches,
        assignmentsByBranch,
        attendancesByBranchDate,
        occurrencesByBranchDate,
        incidentsByBranchDate,
        obAvailable: obEnabled,
        obUnavailableReason,
      };
    }

    const rangeStartObj = new Date(`${fromDate}T00:00:00.000Z`);
    const rangeEndObj = new Date(`${toDate}T23:59:59.999Z`);
    const utcWindowStart = new Date(`${addDaysPlainDate(fromDate, -1)}T00:00:00.000Z`);
    const utcWindowEnd = new Date(`${addDaysPlainDate(toDate, 2)}T23:59:59.999Z`);

    // 1. Shift assignments overlapping [fromDate, toDate] (strictly minimal fields: guard name only)
    const assignmentRows =
      typeof (prisma as any).shiftAssignment?.findMany === 'function'
        ? await prisma.shiftAssignment.findMany({
            where: {
              shift: {
                branch_id: { in: branchIds },
                deleted_at: null,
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
              shift: {
                select: {
                  branch_id: true,
                  name: true,
                  start_time: true,
                  end_time: true,
                },
              },
              user: {
                select: {
                  name: true,
                },
              },
            },
            orderBy: [{ shift: { start_time: 'asc' } }, { user: { name: 'asc' } }],
          })
        : [];

    for (const a of assignmentRows) {
      const list = assignmentsByBranch.get(a.shift.branch_id) || [];
      list.push({
        id: a.id,
        shift_id: a.shift_id,
        user_id: a.user_id,
        guard_name: a.user?.name || 'Security Officer',
        branch_id: a.shift.branch_id,
        shift_name: a.shift.name,
        start_time: a.shift.start_time,
        end_time: a.shift.end_time,
        start_date: toPlainDateVal(a.start_date),
        end_date: a.end_date ? toPlainDateVal(a.end_date) : null,
        excluded_dates: parseJsonArray<string>(a.excluded_dates),
        days_of_week: Array.isArray(a.days_of_week) ? (a.days_of_week as number[]) : null,
      });
      assignmentsByBranch.set(a.shift.branch_id, list);
    }

    // 2. Attendance rows in padded UTC window (stored rounded check_in_at / check_out_at)
    // Strictly select only needed fields; NEVER select notes, lat/lng, photos, phone, or pay
    const attendanceRows = await prisma.attendance.findMany({
      where: {
        OR: [
          { shift: { branch_id: { in: branchIds } } },
          { shift_id: null, user: { branch_id: { in: branchIds } } },
        ],
        AND: [
          {
            OR: [
              { check_in_at: { gte: utcWindowStart, lte: utcWindowEnd } },
              { check_in_at: null, device_time: { gte: utcWindowStart, lte: utcWindowEnd } },
              { check_in_at: null, server_time: { gte: utcWindowStart, lte: utcWindowEnd } },
            ],
          },
        ],
      },
      select: {
        id: true,
        user_id: true,
        shift_id: true,
        check_in_at: true,
        check_out_at: true,
        device_time: true,
        server_time: true,
        status: true,
        user: {
          select: {
            name: true,
            branch_id: true,
          },
        },
        shift: {
          select: {
            branch_id: true,
            name: true,
            start_time: true,
            end_time: true,
          },
        },
      },
      orderBy: [{ check_in_at: 'asc' }, { server_time: 'asc' }],
    });

    for (const att of attendanceRows) {
      const bId = att.shift?.branch_id || att.user?.branch_id;
      if (!bId || !branchMap.has(bId)) continue;
      const bInfo = branchMap.get(bId)!;
      const refDate = att.check_in_at || att.device_time || att.server_time;
      if (!refDate) continue;
      const workDate = this.resolveLocalOccurrenceDate(
        refDate,
        bInfo.timezone,
        att.shift ? { start_time: att.shift.start_time, end_time: att.shift.end_time } : null
      );
      if (workDate < fromDate || workDate > toDate) continue;

      const key = `${bId}::${workDate}`;
      const list = attendancesByBranchDate.get(key) || [];
      list.push({
        id: att.id,
        user_id: att.user_id,
        guard_name: att.user?.name || 'Security Officer',
        branch_id: bId,
        shift_id: att.shift_id,
        shift_name: att.shift?.name || null,
        start_time: att.shift?.start_time || null,
        end_time: att.shift?.end_time || null,
        check_in_at: att.check_in_at,
        check_out_at: att.check_out_at,
        device_time: att.device_time,
        server_time: att.server_time,
        status: att.status,
        work_date: workDate,
      });
      attendancesByBranchDate.set(key, list);
    }

    // 3. Occurrence Book entries & attachments (only if plugin enabled; never query version history!)
    let obActuallyAvailable = obEnabled;
    let obActualReason = obUnavailableReason;

    if (obEnabled) {
      try {
        const placeholders = branchIds.map(() => '?').join(',');
        const entryRows: any[] = await prisma.$queryRawUnsafe(
          `SELECT e.id, e.entry_number, e.branch_id, e.type, e.narrative, e.time_of_event,
                  b.name AS branch_name,
                  COALESCE(u.name, 'Security Officer') AS guard_name,
                  s.start_time AS shift_start_time,
                  s.end_time AS shift_end_time
           FROM occurrence_entries e
           JOIN branches b ON b.id = e.branch_id
           LEFT JOIN users u ON u.id = e.author_id
           LEFT JOIN shifts s ON s.id = e.shift_id
           WHERE e.branch_id IN (${placeholders})
             AND e.is_hidden_from_report = FALSE
             AND e.time_of_event >= ?
             AND e.time_of_event <= ?
           ORDER BY e.time_of_event ASC`,
          ...branchIds,
          utcWindowStart,
          utcWindowEnd
        );

        // Load configured type labels if available
        const typeLabelMap = new Map<string, string>(Object.entries(OB_TYPE_LABELS));
        try {
          const typeRows: any[] = await prisma.$queryRawUnsafe(
            `SELECT \`key\`, label FROM occurrence_entry_types`
          );
          for (const tr of typeRows || []) {
            if (tr.key && tr.label) {
              typeLabelMap.set(String(tr.key), String(tr.label));
            }
          }
        } catch {
          // fallback to default label map
        }

        // Batch-load attachments for visible entries (JPG, PNG, PDF only)
        const entryIds = (entryRows || []).map((r) => String(r.id));
        const attMap = new Map<string, SecurityLogAttachment[]>();
        if (entryIds.length > 0) {
          const attPlaceholders = entryIds.map(() => '?').join(',');
          const attRows: any[] = await prisma.$queryRawUnsafe(
            `SELECT id, entry_id, original_name, file_name, file_type, file_size
             FROM occurrence_entry_attachments
             WHERE entry_id IN (${attPlaceholders})
             ORDER BY created_at ASC`,
            ...entryIds
          );
          for (const att of attRows || []) {
            const origName = String(att.original_name || att.file_name || 'attachment');
            const ext = path.extname(origName).toLowerCase();
            const mime = String(att.file_type || '').toLowerCase();
            if (!OB_ALLOWED_EXTENSIONS.has(ext) && !OB_ALLOWED_MIMES.has(mime)) {
              continue;
            }
            const list = attMap.get(String(att.entry_id)) || [];
            list.push({
              id: String(att.id),
              file_name: origName,
              file_type: String(att.file_type || ''),
              file_size: Number(att.file_size || 0),
              download_url: buildSignedAttachmentUrl('ob', String(att.id), clientId),
            });
            attMap.set(String(att.entry_id), list);
          }
        }

        for (const r of entryRows || []) {
          const bId = String(r.branch_id);
          const bInfo = branchMap.get(bId);
          if (!bInfo) continue;

          const eventDate = new Date(r.time_of_event);
          const shiftInfo =
            r.shift_start_time && r.shift_end_time
              ? { start_time: String(r.shift_start_time), end_time: String(r.shift_end_time) }
              : null;
          const workDate = this.resolveLocalOccurrenceDate(eventDate, bInfo.timezone, shiftInfo);
          if (workDate < fromDate || workDate > toDate) continue;

          const localParts = getLocalPartsInTimezone(eventDate, bInfo.timezone);
          const typeKey = String(r.type || 'other');
          const key = `${bId}::${workDate}`;
          const list = occurrencesByBranchDate.get(key) || [];
          list.push({
            id: String(r.id),
            entry_number: String(r.entry_number),
            branch_id: bId,
            branch_name: bInfo.name,
            guard_name: String(r.guard_name || 'Security Officer'),
            type: typeKey,
            type_label: typeLabelMap.get(typeKey) || typeKey.replace(/_/g, ' '),
            narrative: redactForClient(String(r.narrative || '')),
            time_of_event: eventDate,
            local_time: localParts.time,
            work_date: workDate,
            attachments: attMap.get(String(r.id)) || [],
          });
          occurrencesByBranchDate.set(key, list);
        }
      } catch {
        obActuallyAvailable = false;
        obActualReason = 'Occurrence Book data is currently unavailable';
      }
    }

    // 4. Incidents: strictly APPROVED or CLOSED only (never select internal review/approval/closing notes or witnesses)
    if (isIncidentsPluginEnabled()) {
      try {
        const placeholders = branchIds.map(() => '?').join(',');
        const incRows: any[] = await prisma.$queryRawUnsafe(
          `SELECT i.id, i.incident_number, i.severity, i.status, i.title, i.description,
                  i.time_of_event, i.branch_id,
                  COALESCE(c.name, 'General Security Incident') AS category_name,
                  b.name AS branch_name
           FROM incidents i
           LEFT JOIN incident_categories c ON i.category_id = c.id
           JOIN branches b ON i.branch_id = b.id
           WHERE i.branch_id IN (${placeholders})
             AND i.status IN ('approved', 'closed')
             AND i.time_of_event >= ?
             AND i.time_of_event <= ?
           ORDER BY i.time_of_event ASC`,
          ...branchIds,
          utcWindowStart,
          utcWindowEnd
        );

        const incIds = (incRows || []).map((r) => String(r.id));
        const photoMap = new Map<string, ReportIncidentPhoto[]>();
        if (incIds.length > 0) {
          const attPlaceholders = incIds.map(() => '?').join(',');
          const attRows: any[] = await prisma.$queryRawUnsafe(
            `SELECT id, incident_id, original_name, file_name, file_type
             FROM incident_attachments
             WHERE incident_id IN (${attPlaceholders})
             ORDER BY created_at ASC`,
            ...incIds
          );
          for (const att of attRows || []) {
            const origName = String(att.original_name || att.file_name || 'photo');
            const ext = path.extname(origName).toLowerCase();
            const mime = String(att.file_type || '').toLowerCase();
            if (!mime.startsWith('image/') && !IMAGE_EXTENSIONS.has(ext)) {
              continue;
            }
            const list = photoMap.get(String(att.incident_id)) || [];
            list.push({
              id: String(att.id),
              file_name: origName,
              file_type: String(att.file_type || 'image/jpeg'),
              download_url: buildSignedAttachmentUrl('incident', String(att.id), clientId),
            });
            photoMap.set(String(att.incident_id), list);
          }
        }

        for (const r of incRows || []) {
          const bId = String(r.branch_id);
          const bInfo = branchMap.get(bId);
          if (!bInfo) continue;

          const eventDate = new Date(r.time_of_event);
          const localParts = getLocalPartsInTimezone(eventDate, bInfo.timezone);
          const workDate = localParts.date;
          if (workDate < fromDate || workDate > toDate) continue;

          const key = `${bId}::${workDate}`;
          const list = incidentsByBranchDate.get(key) || [];
          const cleanDesc = redactForClient(String(r.description || ''));
          list.push({
            id: String(r.id),
            incident_number: String(r.incident_number),
            branch_id: bId,
            branch_name: bInfo.name,
            category: String(r.category_name || 'General Security Incident'),
            severity: String(r.severity || 'medium'),
            status: String(r.status).toLowerCase() === 'closed' ? 'closed' : 'approved',
            time_of_event: eventDate,
            local_time: localParts.time,
            work_date: workDate,
            title: String(r.title || ''),
            short_description: truncateText(cleanDesc, 220),
            photos: photoMap.get(String(r.id)) || [],
            pdf_url: `/client/incidents/${encodeURIComponent(String(r.id))}/pdf`,
          });
          incidentsByBranchDate.set(key, list);
        }
      } catch {
        // Incidents table may not exist if incidents plugin hasn't initialized
      }
    }

    return {
      branches,
      assignmentsByBranch,
      attendancesByBranchDate,
      occurrencesByBranchDate,
      incidentsByBranchDate,
      obAvailable: obActuallyAvailable,
      obUnavailableReason: obActualReason,
    };
  }

  /**
   * Checks whether a shift assignment is active on plain calendar date `dateStr`.
   */
  private isAssignmentActiveOnDate(a: LoadedAssignment, dateStr: string): boolean {
    if (dateStr < a.start_date) return false;
    if (a.end_date && dateStr > a.end_date) return false;
    if (a.excluded_dates.includes(dateStr)) return false;
    if (a.days_of_week && a.days_of_week.length > 0) {
      const dow = getDayOfWeekPlainDate(dateStr);
      if (!a.days_of_week.includes(dow)) return false;
    }
    return true;
  }

  /**
   * Single core calculation function for ONE branch on ONE plain calendar day.
   * Weekly and Monthly reports are built strictly by aggregating this function's output.
   */
  private computeDailyBranchReport(
    dateStr: string,
    branch: LoadedBranch,
    dataset: LoadedReportDataset,
    now: Date
  ): {
    branchReport: DailyBranchReport;
    guardMinutesByUser: Map<string, { guardName: string; hoursOnSite: number }>;
  } {
    const branchToday = getLocalPartsInTimezone(now, branch.timezone).date;
    const isFutureDay = dateStr > branchToday;
    const isPartial = dateStr === branchToday;

    const key = `${branch.id}::${dateStr}`;
    const guardMinutesByUser = new Map<string, { guardName: string; hoursOnSite: number }>();

    const recordGuardHours = (userKey: string, guardName: string, hrs: number) => {
      const prev = guardMinutesByUser.get(userKey);
      if (prev) {
        prev.hoursOnSite = roundHours(prev.hoursOnSite + hrs);
      } else {
        guardMinutesByUser.set(userKey, { guardName, hoursOnSite: hrs });
      }
    };

    // For future days inside a partial current week/month, return clean zeroes
    if (isFutureDay) {
      return {
        branchReport: {
          branch_id: branch.id,
          branch_name: branch.name,
          timezone: branch.timezone,
          is_partial: false,
          summary: emptySummary(),
          working_time: [],
          coverage: [],
          security_log: {
            available: dataset.obAvailable,
            ...(dataset.obUnavailableReason ? { unavailable_reason: dataset.obUnavailableReason } : {}),
            entries: [],
          },
          incidents: [],
          exceptions: [],
        },
        guardMinutesByUser,
      };
    }

    const branchAssignments = (dataset.assignmentsByBranch.get(branch.id) || []).filter((a) =>
      this.isAssignmentActiveOnDate(a, dateStr)
    );
    const dayAttendances = dataset.attendancesByBranchDate.get(key) || [];
    const dayOccurrences = dataset.occurrencesByBranchDate.get(key) || [];
    const dayIncidents = dataset.incidentsByBranchDate.get(key) || [];

    // Group attendances by (user_id, shift_id)
    const attByUserShift = new Map<string, LoadedAttendance[]>();
    const unlinkedAttendances: LoadedAttendance[] = [];

    const plannedPairKeys = new Set<string>();
    for (const a of branchAssignments) {
      plannedPairKeys.add(`${a.user_id}::${a.shift_id}`);
    }

    for (const att of dayAttendances) {
      if (att.shift_id && plannedPairKeys.has(`${att.user_id}::${att.shift_id}`)) {
        const pairKey = `${att.user_id}::${att.shift_id}`;
        const list = attByUserShift.get(pairKey) || [];
        list.push(att);
        attByUserShift.set(pairKey, list);
      } else {
        unlinkedAttendances.push(att);
      }
    }

    // Group unlinked attendances by (user_id, shift_id || 'unscheduled')
    const unlinkedGroups = new Map<string, LoadedAttendance[]>();
    for (const att of unlinkedAttendances) {
      const uKey = `${att.user_id}::${att.shift_id || 'unscheduled'}`;
      const list = unlinkedGroups.get(uKey) || [];
      list.push(att);
      unlinkedGroups.set(uKey, list);
    }

    const workingTime: WorkingTimeRow[] = [];
    const exceptions: ReportExceptionItem[] = [];
    const coverageMap = new Map<string, { guardName: string; ranges: CoverageRange[] }>();

    const addCoverageRange = (userId: string, guardName: string, range: CoverageRange) => {
      let entry = coverageMap.get(userId);
      if (!entry) {
        entry = { guardName, ranges: [] };
        coverageMap.set(userId, entry);
      }
      entry.ranges.push(range);
    };

    const summary = emptySummary();
    const onDutyUserIds = new Set<string>();
    const nowMs = now.getTime();
    const dayStartUtc = computeShiftWindowInTimezone(dateStr, '00:00', '23:59', branch.timezone).startUtc;

    const processShiftRecords = (params: {
      userId: string;
      guardName: string;
      shiftName: string;
      startTime: string | null;
      endTime: string | null;
      records: LoadedAttendance[];
      isPlanned: boolean;
    }) => {
      const { userId, guardName, shiftName, startTime, endTime, records, isPlanned } = params;
      if (isPlanned) {
        summary.shifts_planned += 1;
      }

      const shiftWindow =
        startTime && endTime
          ? computeShiftWindowInTimezone(dateStr, startTime, endTime, branch.timezone)
          : null;

      const workedRecords = records.filter(
        (r) => r.check_in_at !== null && r.status !== 'absent'
      );

      // Case 1: Planned shift with NO attendance (or auto-absent)
      if (workedRecords.length === 0) {
        workingTime.push({
          date: dateStr,
          branch_id: branch.id,
          branch_name: branch.name,
          guard_name: guardName,
          shift_name: shiftName,
          scheduled_start: startTime,
          scheduled_end: endTime,
          actual_clock_in: null,
          actual_clock_out: null,
          local_clock_in: null,
          local_clock_out: null,
          hours_on_site: 0,
          status: 'NOT_WORKED',
          late_minutes: null,
        });

        // On today (partial), only count as absent/exception once shift start + grace has passed (or explicit absent record exists)
        const hasExplicitAbsent = records.some((r) => r.status === 'absent');
        const shiftStartPassed = shiftWindow
          ? nowMs >= shiftWindow.startUtc.getTime() + LATE_GRACE_MINUTES * 60000
          : dateStr < branchToday;

        if (hasExplicitAbsent || dateStr < branchToday || shiftStartPassed) {
          summary.absent_count += 1;
          exceptions.push({
            type: 'NOT_WORKED',
            date: dateStr,
            branch_id: branch.id,
            branch_name: branch.name,
            guard_name: guardName,
            shift_name: shiftName,
            scheduled_start: startTime,
            scheduled_end: endTime,
            actual_clock_in: null,
            late_minutes: null,
          });
        }
        return;
      }

      // Case 2: Guard attended
      summary.shifts_delivered += 1;

      const sortedWorked = [...workedRecords].sort(
        (a, b) => a.check_in_at!.getTime() - b.check_in_at!.getTime()
      );
      const earliestIn = sortedWorked[0].check_in_at!;
      const missingOutSeg = sortedWorked.find(
        (r) => r.check_out_at === null && r.status !== 'checked_in'
      );

      // Determine whether an open segment is actively ON_DUTY or stale NO_CLOCK_OUT
      const isSegmentActivelyOnDuty = (seg: LoadedAttendance): boolean => {
        if (seg.check_out_at !== null || seg.status !== 'checked_in') return false;
        const elapsedMs = nowMs - seg.check_in_at!.getTime();
        if (elapsedMs < -15 * 60 * 1000 || elapsedMs > 24 * 3600 * 1000) return false;
        if (dateStr === branchToday) return true;
        if (shiftWindow && nowMs <= shiftWindow.endUtc.getTime() + 4 * 3600 * 1000) return true;
        return false;
      };

      let totalSegmentHours = 0;
      let hasActiveOnDuty = false;
      let hasNoClockOut = Boolean(missingOutSeg);

      for (const seg of sortedWorked) {
        const segIn = seg.check_in_at!;
        if (seg.check_out_at) {
          const hrs = roundHours(Math.max(0, (seg.check_out_at.getTime() - segIn.getTime()) / 3600000));
          totalSegmentHours = roundHours(totalSegmentHours + hrs);
        } else if (isSegmentActivelyOnDuty(seg)) {
          hasActiveOnDuty = true;
          const hrs = roundHours(Math.max(0, (nowMs - segIn.getTime()) / 3600000));
          totalSegmentHours = roundHours(totalSegmentHours + hrs);
        } else {
          hasNoClockOut = true;
        }
      }

      if (hasActiveOnDuty) {
        onDutyUserIds.add(userId);
      }

      const completedOuts = sortedWorked
        .map((r) => r.check_out_at)
        .filter((d): d is Date => d !== null)
        .sort((a, b) => b.getTime() - a.getTime());
      const latestOut = hasActiveOnDuty || hasNoClockOut ? null : (completedOuts[0] || null);

      // Evaluate late rule (15-minute grace after scheduled start, matching RosterCard/Attendance)
      let lateMinutes: number | null = null;
      let isLate = sortedWorked.some((r) => r.status === 'late');
      if (shiftWindow) {
        const diffMin = Math.round((earliestIn.getTime() - shiftWindow.startUtc.getTime()) / 60000);
        if (diffMin > LATE_GRACE_MINUTES) {
          isLate = true;
          lateMinutes = diffMin;
        } else if (isLate) {
          lateMinutes = Math.max(0, diffMin);
        }
      } else if (isLate) {
        lateMinutes = 0;
      }

      // Evaluate left-early rule (when completed clock-out exists)
      let leftEarly = false;
      if (!hasActiveOnDuty && !hasNoClockOut && latestOut && shiftWindow) {
        const earlyMin = Math.round((shiftWindow.endUtc.getTime() - latestOut.getTime()) / 60000);
        if (earlyMin > LEFT_EARLY_GRACE_MINUTES) {
          leftEarly = true;
        }
      }

      let rowStatus: WorkingTimeStatus;
      if (hasActiveOnDuty) {
        rowStatus = 'ON_DUTY';
      } else if (hasNoClockOut || !latestOut) {
        rowStatus = 'NO_CLOCK_OUT';
      } else if (isLate) {
        rowStatus = 'LATE';
      } else if (leftEarly) {
        rowStatus = 'LEFT_EARLY';
      } else {
        rowStatus = 'ON_TIME';
      }

      // If no clock-out (stale unclosed shift), hours on site is 0 since clock-out minus clock-in is unavailable
      const finalHours = rowStatus === 'NO_CLOCK_OUT' ? 0 : totalSegmentHours;

      const inLocal = getLocalPartsInTimezone(earliestIn, branch.timezone);
      const outLocal = latestOut ? getLocalPartsInTimezone(latestOut, branch.timezone) : null;

      workingTime.push({
        date: dateStr,
        branch_id: branch.id,
        branch_name: branch.name,
        guard_name: guardName,
        shift_name: shiftName,
        scheduled_start: startTime,
        scheduled_end: endTime,
        actual_clock_in: earliestIn.toISOString(),
        actual_clock_out: latestOut ? latestOut.toISOString() : null,
        local_clock_in: inLocal.time,
        local_clock_out: outLocal ? outLocal.time : null,
        hours_on_site: finalHours,
        status: rowStatus,
        late_minutes: isLate ? lateMinutes : null,
      });

      summary.hours_on_site = roundHours(summary.hours_on_site + finalHours);
      recordGuardHours(userId, guardName, finalHours);

      if (isLate) {
        summary.late_count += 1;
        exceptions.push({
          type: 'LATE',
          date: dateStr,
          branch_id: branch.id,
          branch_name: branch.name,
          guard_name: guardName,
          shift_name: shiftName,
          scheduled_start: startTime,
          scheduled_end: endTime,
          actual_clock_in: earliestIn.toISOString(),
          late_minutes: lateMinutes,
        });
      }

      // Add 24-hour timeline coverage segments
      for (const seg of sortedWorked) {
        const segIn = seg.check_in_at!;
        const segInLocal = getLocalPartsInTimezone(segIn, branch.timezone);
        const segStartMin = Math.round((segIn.getTime() - dayStartUtc.getTime()) / 60000);

        const segOngoing = !seg.check_out_at && isSegmentActivelyOnDuty(seg);
        const segEndDate = seg.check_out_at || (segOngoing ? now : null);
        const segEndLocal = segEndDate ? getLocalPartsInTimezone(segEndDate, branch.timezone) : null;
        const segEndMin = segEndDate
          ? Math.max(segStartMin, Math.round((segEndDate.getTime() - dayStartUtc.getTime()) / 60000))
          : null;

        addCoverageRange(userId, guardName, {
          shift_name: shiftName,
          start: segIn.toISOString(),
          end: segEndDate ? segEndDate.toISOString() : null,
          local_start: segInLocal.time,
          local_end: segEndLocal ? segEndLocal.time : null,
          start_minute: segStartMin,
          end_minute: segEndMin,
          is_ongoing: segOngoing,
          status: rowStatus,
        });
      }
    };

    // Process planned assignments first
    for (const a of branchAssignments) {
      const pairKey = `${a.user_id}::${a.shift_id}`;
      const records = attByUserShift.get(pairKey) || [];
      processShiftRecords({
        userId: a.user_id,
        guardName: a.guard_name,
        shiftName: a.shift_name,
        startTime: a.start_time,
        endTime: a.end_time,
        records,
        isPlanned: true,
      });
    }

    // Process unlinked/unscheduled attendance rows
    for (const records of unlinkedGroups.values()) {
      const first = records[0];
      processShiftRecords({
        userId: first.user_id,
        guardName: first.guard_name,
        shiftName: first.shift_name || 'Unscheduled Shift',
        startTime: first.start_time,
        endTime: first.end_time,
        records,
        isPlanned: false,
      });
    }

    summary.guards_on_duty = onDutyUserIds.size;

    // Security log entries (already chronological & non-hidden)
    const securityEntries: SecurityLogEntry[] = dataset.obAvailable
      ? dayOccurrences.map((e) => ({
          id: e.id,
          entry_number: e.entry_number,
          branch_id: e.branch_id,
          branch_name: e.branch_name,
          time: e.time_of_event.toISOString(),
          local_time: e.local_time,
          type: e.type,
          type_label: e.type_label,
          narrative: e.narrative,
          guard_name: e.guard_name,
          attachments: e.attachments,
        }))
      : [];

    summary.log_entries = securityEntries.length;

    // Incidents (strictly APPROVED or CLOSED)
    const incidentItems: ReportIncidentItem[] = dayIncidents.map((inc) => ({
      id: inc.id,
      incident_number: inc.incident_number,
      branch_id: inc.branch_id,
      branch_name: inc.branch_name,
      category: inc.category,
      severity: inc.severity,
      status: inc.status,
      time: inc.time_of_event.toISOString(),
      local_time: inc.local_time,
      date: inc.work_date,
      title: inc.title,
      short_description: inc.short_description,
      photos: inc.photos,
      pdf_url: inc.pdf_url,
    }));

    summary.incidents = incidentItems.length;

    const coverage: GuardCoverageTimeline[] = Array.from(coverageMap.values())
      .map((c) => ({
        guard_name: c.guardName,
        ranges: c.ranges.sort((a, b) => a.start_minute - b.start_minute),
      }))
      .sort((a, b) => a.guard_name.localeCompare(b.guard_name));

    return {
      branchReport: {
        branch_id: branch.id,
        branch_name: branch.name,
        timezone: branch.timezone,
        is_partial: isPartial,
        summary,
        working_time: workingTime,
        coverage,
        security_log: {
          available: dataset.obAvailable,
          ...(dataset.obUnavailableReason ? { unavailable_reason: dataset.obUnavailableReason } : {}),
          entries: securityEntries,
        },
        incidents: incidentItems,
        exceptions,
      },
      guardMinutesByUser,
    };
  }

  /**
   * Computes a full DailyReportResponse across all target branches for `dateStr` from a preloaded dataset.
   */
  private buildDailyReportFromDataset(
    dateStr: string,
    branchId: string | undefined,
    branchDisplayName: string,
    dataset: LoadedReportDataset,
    now: Date
  ): {
    report: DailyReportResponse;
    guardHoursByUser: Map<string, { guardName: string; hoursOnSite: number }>;
  } {
    let summary = emptySummary();
    const branchReports: DailyBranchReport[] = [];
    const allWorkingTime: WorkingTimeRow[] = [];
    const allCoverage: GuardCoverageTimeline[] = [];
    const allLogEntries: SecurityLogEntry[] = [];
    const allIncidents: ReportIncidentItem[] = [];
    const allExceptions: ReportExceptionItem[] = [];
    const guardHoursByUser = new Map<string, { guardName: string; hoursOnSite: number }>();

    let anyPartial = false;
    for (const branch of dataset.branches) {
      const { branchReport, guardMinutesByUser } = this.computeDailyBranchReport(
        dateStr,
        branch,
        dataset,
        now
      );
      branchReports.push(branchReport);
      summary = addSummary(summary, branchReport.summary);
      if (branchReport.is_partial) anyPartial = true;
      allWorkingTime.push(...branchReport.working_time);
      allCoverage.push(...branchReport.coverage);
      allLogEntries.push(...branchReport.security_log.entries);
      allIncidents.push(...branchReport.incidents);
      allExceptions.push(...branchReport.exceptions);

      for (const [uId, info] of guardMinutesByUser.entries()) {
        const prev = guardHoursByUser.get(uId);
        if (prev) {
          prev.hoursOnSite = roundHours(prev.hoursOnSite + info.hoursOnSite);
        } else {
          guardHoursByUser.set(uId, { ...info });
        }
      }
    }

    // If client has 0 branches, still mark today partial in default tz
    if (dataset.branches.length === 0) {
      const todayDefault = getLocalPartsInTimezone(now, DEFAULT_REPORT_TIMEZONE).date;
      anyPartial = dateStr === todayDefault;
    }

    allLogEntries.sort((a, b) => a.time.localeCompare(b.time));
    allIncidents.sort((a, b) => a.time.localeCompare(b.time));

    const report: DailyReportResponse = {
      report_type: 'daily',
      date: dateStr,
      branch_id: branchId || null,
      branch_name: branchDisplayName,
      isPartial: anyPartial,
      generatedAt: now.toISOString(),
      summary,
      security_log_available: dataset.obAvailable,
      ...(dataset.obUnavailableReason ? { security_log_unavailable_reason: dataset.obUnavailableReason } : {}),
      branches: branchReports,
      working_time: allWorkingTime,
      coverage: allCoverage,
      security_log: {
        available: dataset.obAvailable,
        ...(dataset.obUnavailableReason ? { unavailable_reason: dataset.obUnavailableReason } : {}),
        entries: allLogEntries,
      },
      incidents: allIncidents,
      exceptions: allExceptions,
    };

    return { report, guardHoursByUser };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // PUBLIC REPORT APIS (DAILY / WEEKLY / MONTHLY)
  // ──────────────────────────────────────────────────────────────────────────

  async getDailyReport(
    clientId: string,
    params: { date?: string; branchId?: string }
  ): Promise<DailyReportResponse> {
    const now = new Date();
    const { branches, branchDisplayName } = await this.resolveClientAndBranches(
      clientId,
      params.branchId
    );
    const { date } = this.validateDailyDate(params.date, branches, now);
    const obEnabled = isOccurrenceBookPluginEnabled();
    const cacheKey = `${clientId}::daily::${date}::${params.branchId || 'ALL'}::ob=${obEnabled ? 1 : 0}`;
    const cached = getCached<DailyReportResponse>(cacheKey);
    if (cached) return cached;

    const dataset = await this.loadClientReportRangeData(clientId, branches, date, date);
    const { report } = this.buildDailyReportFromDataset(
      date,
      params.branchId,
      branchDisplayName,
      dataset,
      now
    );

    const ttl = report.isPartial ? CACHE_TTL_PARTIAL_MS : CACHE_TTL_FINISHED_MS;
    setCached(cacheKey, report, ttl);
    return report;
  }

  async getWeeklyReport(
    clientId: string,
    params: { weekStart?: string; branchId?: string }
  ): Promise<{ report: WeeklyReportResponse; dailyReports: DailyReportResponse[] }> {
    const now = new Date();
    const { branches, branchDisplayName } = await this.resolveClientAndBranches(
      clientId,
      params.branchId
    );
    const { weekStart, weekEnd, referenceToday } = this.validateWeeklyStart(
      params.weekStart,
      branches,
      now
    );
    const obEnabled = isOccurrenceBookPluginEnabled();
    const cacheKey = `${clientId}::weekly::${weekStart}::${params.branchId || 'ALL'}::ob=${obEnabled ? 1 : 0}`;
    const cached = getCached<{ report: WeeklyReportResponse; dailyReports: DailyReportResponse[] }>(cacheKey);
    if (cached) return cached;

    const dataset = await this.loadClientReportRangeData(clientId, branches, weekStart, weekEnd);
    const dates = enumeratePlainDates(weekStart, weekEnd);

    let totalSummary = emptySummary();
    const days: ReportDaySummaryItem[] = [];
    const dailyReports: DailyReportResponse[] = [];
    const guardHoursAcc = new Map<string, { guardName: string; hoursOnSite: number }>();
    const logCountsByType: Record<string, number> = {};
    const allIncidents: ReportIncidentItem[] = [];
    const allExceptions: ReportExceptionItem[] = [];

    for (const d of dates) {
      const { report: dayRep, guardHoursByUser } = this.buildDailyReportFromDataset(
        d,
        params.branchId,
        branchDisplayName,
        dataset,
        now
      );
      dailyReports.push(dayRep);
      totalSummary = addSummary(totalSummary, dayRep.summary);
      days.push({
        date: d,
        isPartial: dayRep.isPartial,
        summary: dayRep.summary,
      });

      for (const [uId, info] of guardHoursByUser.entries()) {
        const prev = guardHoursAcc.get(uId);
        if (prev) {
          prev.hoursOnSite = roundHours(prev.hoursOnSite + info.hoursOnSite);
        } else {
          guardHoursAcc.set(uId, { ...info });
        }
      }

      for (const entry of dayRep.security_log.entries) {
        logCountsByType[entry.type] = (logCountsByType[entry.type] || 0) + 1;
      }
      allIncidents.push(...dayRep.incidents);
      allExceptions.push(...dayRep.exceptions);
    }

    const isPartial =
      (referenceToday >= weekStart && referenceToday <= weekEnd) ||
      days.some((d) => d.isPartial);

    const hoursPerGuard: GuardHoursItem[] = Array.from(guardHoursAcc.values())
      .map((g) => ({ guard_name: g.guardName, hours_on_site: g.hoursOnSite }))
      .sort((a, b) => b.hours_on_site - a.hours_on_site || a.guard_name.localeCompare(b.guard_name));

    const logEntriesByType: LogEntriesByType = {
      available: dataset.obAvailable,
      ...(dataset.obUnavailableReason ? { unavailable_reason: dataset.obUnavailableReason } : {}),
      total: totalSummary.log_entries,
      counts: logCountsByType,
    };

    const report: WeeklyReportResponse = {
      report_type: 'weekly',
      week_start: weekStart,
      week_end: weekEnd,
      branch_id: params.branchId || null,
      branch_name: branchDisplayName,
      isPartial,
      generatedAt: now.toISOString(),
      summary: totalSummary,
      days,
      hours_per_guard: hoursPerGuard,
      log_entries_by_type: logEntriesByType,
      incidents: allIncidents,
      exceptions: allExceptions,
    };

    const result = { report, dailyReports };
    const ttl = isPartial ? CACHE_TTL_PARTIAL_MS : CACHE_TTL_FINISHED_MS;
    setCached(cacheKey, result, ttl);
    return result;
  }

  async getMonthlyReportJson(
    clientId: string,
    params: { month?: string; branchId?: string }
  ): Promise<{ report: MonthlyReportResponse; dailyReports: DailyReportResponse[] }> {
    const now = new Date();
    const { branches, branchDisplayName } = await this.resolveClientAndBranches(
      clientId,
      params.branchId
    );
    const { month, currentMonth } = this.validateMonth(params.month, branches, now);
    const obEnabled = isOccurrenceBookPluginEnabled();
    const cacheKey = `${clientId}::monthly::${month}::${params.branchId || 'ALL'}::ob=${obEnabled ? 1 : 0}`;
    const cached = getCached<{ report: MonthlyReportResponse; dailyReports: DailyReportResponse[] }>(cacheKey);
    if (cached) return cached;

    const curBounds = getMonthBounds(month);
    const prevBounds = getMonthBounds(curBounds.previousMonth);

    // One set-based DB load covering [prevMonthStart, curMonthEnd]
    const dataset = await this.loadClientReportRangeData(
      clientId,
      branches,
      prevBounds.startDate,
      curBounds.endDate
    );

    // 1. Aggregate Previous Month using the exact same day function
    let prevSummary = emptySummary();
    for (const d of enumeratePlainDates(prevBounds.startDate, prevBounds.endDate)) {
      const { report: prevDay } = this.buildDailyReportFromDataset(
        d,
        params.branchId,
        branchDisplayName,
        dataset,
        now
      );
      prevSummary = addSummary(prevSummary, prevDay.summary);
    }

    // 2. Aggregate Current Month using the exact same day function
    let curSummary = emptySummary();
    const days: ReportDaySummaryItem[] = [];
    const dailyReports: DailyReportResponse[] = [];
    const dayReportMap = new Map<string, DailyReportResponse>();
    const guardHoursAcc = new Map<string, { guardName: string; hoursOnSite: number }>();
    const logCountsByType: Record<string, number> = {};
    const allIncidents: ReportIncidentItem[] = [];
    const allExceptions: ReportExceptionItem[] = [];

    for (const d of enumeratePlainDates(curBounds.startDate, curBounds.endDate)) {
      const { report: dayRep, guardHoursByUser } = this.buildDailyReportFromDataset(
        d,
        params.branchId,
        branchDisplayName,
        dataset,
        now
      );
      dailyReports.push(dayRep);
      dayReportMap.set(d, dayRep);
      curSummary = addSummary(curSummary, dayRep.summary);
      days.push({
        date: d,
        isPartial: dayRep.isPartial,
        summary: dayRep.summary,
      });

      for (const [uId, info] of guardHoursByUser.entries()) {
        const prev = guardHoursAcc.get(uId);
        if (prev) {
          prev.hoursOnSite = roundHours(prev.hoursOnSite + info.hoursOnSite);
        } else {
          guardHoursAcc.set(uId, { ...info });
        }
      }

      for (const entry of dayRep.security_log.entries) {
        logCountsByType[entry.type] = (logCountsByType[entry.type] || 0) + 1;
      }
      allIncidents.push(...dayRep.incidents);
      allExceptions.push(...dayRep.exceptions);
    }

    // 3. Group into weeks clipped to the month
    const isCurrentMonth = month === currentMonth;
    const refToday = this.getReferenceToday(branches, now);
    const clippedWeeks = clipMonthWeeks(month);
    const weeks: MonthlyWeekItem[] = clippedWeeks.map((w) => {
      let wSummary = emptySummary();
      let containsTodayOrFuture = false;
      for (const d of w.dates) {
        const dRep = dayReportMap.get(d);
        if (dRep) {
          wSummary = addSummary(wSummary, dRep.summary);
          if (dRep.isPartial || d >= refToday) {
            containsTodayOrFuture = true;
          }
        }
      }
      const partialReasons: Array<'clipped_month_boundary' | 'current_period'> = [];
      if (w.isClipped) partialReasons.push('clipped_month_boundary');
      if (isCurrentMonth && containsTodayOrFuture) partialReasons.push('current_period');

      return {
        week_number: w.weekNumber,
        start_date: w.startDate,
        end_date: w.endDate,
        days_count: w.dates.length,
        is_clipped: w.isClipped,
        isPartial: partialReasons.length > 0,
        partial_reasons: partialReasons,
        summary: wSummary,
      };
    });

    const isPartial = isCurrentMonth || days.some((d) => d.isPartial);

    const buildMetric = (cur: number, prev: number): MonthComparisonMetric => {
      const delta = roundHours(cur - prev);
      const percent_change =
        prev === 0
          ? cur === 0
            ? 0
            : null
          : roundHours(((cur - prev) / prev) * 100);
      return { current: cur, previous: prev, delta, percent_change };
    };

    const hoursPerGuard: GuardHoursItem[] = Array.from(guardHoursAcc.values())
      .map((g) => ({ guard_name: g.guardName, hours_on_site: g.hoursOnSite }))
      .sort((a, b) => b.hours_on_site - a.hours_on_site || a.guard_name.localeCompare(b.guard_name));

    const logEntriesByType: LogEntriesByType = {
      available: dataset.obAvailable,
      ...(dataset.obUnavailableReason ? { unavailable_reason: dataset.obUnavailableReason } : {}),
      total: curSummary.log_entries,
      counts: logCountsByType,
    };

    const report: MonthlyReportResponse = {
      report_type: 'monthly',
      month,
      start_date: curBounds.startDate,
      end_date: curBounds.endDate,
      branch_id: params.branchId || null,
      branch_name: branchDisplayName,
      isPartial,
      generatedAt: now.toISOString(),
      summary: curSummary,
      weeks,
      days,
      hours_per_guard: hoursPerGuard,
      log_entries_by_type: logEntriesByType,
      incidents: allIncidents,
      exceptions: allExceptions,
      previous_month_comparison: {
        previous_month: curBounds.previousMonth,
        hours_on_site: buildMetric(curSummary.hours_on_site, prevSummary.hours_on_site),
        late: buildMetric(curSummary.late_count, prevSummary.late_count),
        absent: buildMetric(curSummary.absent_count, prevSummary.absent_count),
        incidents: buildMetric(curSummary.incidents, prevSummary.incidents),
      },
    };

    const result = { report, dailyReports };
    const ttl = isPartial ? CACHE_TTL_PARTIAL_MS : CACHE_TTL_FINISHED_MS;
    setCached(cacheKey, result, ttl);
    return result;
  }

  /**
   * Resolves and authorizes a signed attachment download for the owning client only.
   */
  async resolveSignedAttachmentDownload(params: {
    kind: string;
    attachmentId: string;
    clientId: string;
    exp: string;
    sig: string;
    authHeader?: string;
  }): Promise<{ absPath: string; fileName: string; mimeType: string }> {
    verifyAttachmentSignature(
      params.kind,
      params.attachmentId,
      params.clientId,
      params.exp,
      params.sig
    );

    // If an Authorization header is sent, strictly ensure it is the owning client's token
    if (params.authHeader) {
      if (!params.authHeader.startsWith('Bearer ')) {
        throw new AppError('UNAUTHORIZED', 'Malformed Authorization header', 401);
      }
      const token = params.authHeader.split(' ')[1];
      let payload: ClientAuthPayload;
      try {
        payload = jsonwebtoken.verify(token, env.JWT_ACCESS_SECRET) as ClientAuthPayload;
      } catch (err: any) {
        if (err?.name === 'TokenExpiredError') {
          throw new AppError('TOKEN_EXPIRED', 'Client access token has expired', 401);
        }
        throw new AppError('INVALID_TOKEN', 'Invalid access token', 401);
      }
      if (
        payload.type !== 'client_access' ||
        payload.role !== 'client' ||
        payload.sub !== params.clientId
      ) {
        throw new AppError(
          'FORBIDDEN',
          'Access denied: this attachment download link belongs to another client.',
          403
        );
      }
    }

    // Verify client is active & portal enabled
    const clientRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, status, portal_access FROM clients WHERE id = ? LIMIT 1`,
      params.clientId
    );
    if (!clientRows || clientRows.length === 0) {
      throw new AppError('UNAUTHORIZED', 'Client account not found', 401);
    }
    const client = clientRows[0];
    if (client.status !== 'active' || !Boolean(client.portal_access ?? true)) {
      throw new AppError('FORBIDDEN', 'Client portal access is disabled or inactive.', 403);
    }

    let fileUrl = '';
    let fileName = 'attachment';
    let storedMime = '';

    if (params.kind === 'ob') {
      if (!isOccurrenceBookPluginEnabled()) {
        throw new AppError('NOT_FOUND', 'Occurrence Book plugin is disabled', 404);
      }
      const rows: any[] = await prisma.$queryRawUnsafe(
        `SELECT a.file_url, a.original_name, a.file_name, a.file_type,
                e.is_hidden_from_report, b.client_id
         FROM occurrence_entry_attachments a
         JOIN occurrence_entries e ON e.id = a.entry_id
         JOIN branches b ON b.id = e.branch_id
         WHERE a.id = ?
         LIMIT 1`,
        params.attachmentId
      );
      if (!rows || rows.length === 0) {
        throw new AppError('NOT_FOUND', 'Attachment not found', 404);
      }
      const row = rows[0];
      if (row.client_id !== params.clientId) {
        throw new AppError('FORBIDDEN', 'Access denied: attachment belongs to another client.', 403);
      }
      if (Boolean(row.is_hidden_from_report)) {
        throw new AppError('FORBIDDEN', 'This attachment is not available in client reports.', 403);
      }
      fileUrl = String(row.file_url || '');
      fileName = String(row.original_name || row.file_name || 'attachment');
      storedMime = String(row.file_type || '');
      const ext = path.extname(fileName).toLowerCase();
      if (!OB_ALLOWED_EXTENSIONS.has(ext) && !OB_ALLOWED_MIMES.has(storedMime.toLowerCase())) {
        throw new AppError('FORBIDDEN', 'Unsupported attachment type for client download.', 403);
      }
    } else {
      if (!isIncidentsPluginEnabled()) {
        throw new AppError('NOT_FOUND', 'Incidents plugin is disabled', 404);
      }
      const rows: any[] = await prisma.$queryRawUnsafe(
        `SELECT a.file_url, a.original_name, a.file_name, a.file_type,
                i.status, b.client_id
         FROM incident_attachments a
         JOIN incidents i ON i.id = a.incident_id
         JOIN branches b ON b.id = i.branch_id
         WHERE a.id = ?
         LIMIT 1`,
        params.attachmentId
      );
      if (!rows || rows.length === 0) {
        throw new AppError('NOT_FOUND', 'Incident attachment not found', 404);
      }
      const row = rows[0];
      if (row.client_id !== params.clientId) {
        throw new AppError('FORBIDDEN', 'Access denied: attachment belongs to another client.', 403);
      }
      if (row.status !== 'approved' && row.status !== 'closed') {
        throw new AppError('FORBIDDEN', 'Only approved or closed incident attachments are available.', 403);
      }
      fileUrl = String(row.file_url || '');
      fileName = String(row.original_name || row.file_name || 'photo');
      storedMime = String(row.file_type || '');
    }

    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    const relPath = fileUrl.replace(/^\/+/, '');
    const absPath = path.resolve(process.cwd(), relPath);
    if (!absPath.startsWith(uploadsRoot + path.sep) || !fs.existsSync(absPath)) {
      throw new AppError('NOT_FOUND', 'Attachment file could not be located on server', 404);
    }

    return {
      absPath,
      fileName,
      mimeType: inferMimeType(absPath, storedMime),
    };
  }

  /**
   * Helper to load client info (for export headers & access logging).
   */
  async getClientInfoForReport(clientId: string): Promise<{
    id: string;
    name: string;
    code: string;
    contact_name: string;
    contact_email: string;
  }> {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, code, contact_name, contact_email FROM clients WHERE id = ? LIMIT 1`,
      clientId
    );
    if (!rows || rows.length === 0) {
      throw new AppError('NOT_FOUND', 'Client account not found', 404);
    }
    const c = rows[0];
    return {
      id: String(c.id),
      name: String(c.name),
      code: String(c.code),
      contact_name: String(c.contact_name || c.name),
      contact_email: String(c.contact_email || ''),
    };
  }

  /**
   * Internal-only helper for Daily PDF export to embed small JPG/PNG thumbnails
   * from occurrence book attachments without exposing server paths in JSON APIs.
   */
  async getObAttachmentDiskPaths(attachmentIds: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (attachmentIds.length === 0 || !isOccurrenceBookPluginEnabled()) return map;
    try {
      const placeholders = attachmentIds.map(() => '?').join(',');
      const rows: any[] = await prisma.$queryRawUnsafe(
        `SELECT a.id, a.file_url
         FROM occurrence_entry_attachments a
         JOIN occurrence_entries e ON e.id = a.entry_id
         WHERE a.id IN (${placeholders}) AND e.is_hidden_from_report = FALSE`,
        ...attachmentIds
      );
      const uploadsRoot = path.resolve(process.cwd(), 'uploads');
      for (const r of rows || []) {
        const rel = String(r.file_url || '').replace(/^\/+/, '');
        if (!rel) continue;
        const abs = path.resolve(process.cwd(), rel);
        if (abs.startsWith(uploadsRoot + path.sep) && fs.existsSync(abs)) {
          map.set(String(r.id), abs);
        }
      }
    } catch {
      // gracefully ignore if occurrence-book tables are absent
    }
    return map;
  }
}

export const clientPortalReportsService = new ClientPortalReportsService();
