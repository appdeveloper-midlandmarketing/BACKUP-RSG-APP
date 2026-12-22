import zlib from 'zlib';
import * as XLSX from 'xlsx';
import type {
  DailyReportResponse,
  MonthlyReportResponse,
  WeeklyReportResponse,
} from './types';

// ──────────────────────────────────────────────────────────────────────────────
// LEGACY MONTHLY EXPORT INTERFACE (patrol content removed per requirement 6)
// ──────────────────────────────────────────────────────────────────────────────

export interface MonthlyReportExportData {
  clientName: string;
  clientCode: string;
  month: string;
  totalHours: number;
  totalShifts: number;
  totalIncidents: number;
  branches: Array<{
    name: string;
    address: string | null;
    hours: number;
    shifts: number;
    incidents: number;
  }>;
  attendances: Array<{
    branch: string;
    guard: string;
    shift: string;
    clockIn: string;
    clockOut: string | null;
    hours: number;
    status: string;
  }>;
  incidents: Array<{
    reference: string;
    category: string;
    severity: string;
    title: string;
    branch: string;
    guard: string;
    date: string;
    approvedAt: string | null;
  }>;
}

// ──────────────────────────────────────────────────────────────────────────────
// SPREADSHEET FORMULA INJECTION PROTECTION & TYPED CELL HELPERS
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Neutralizes spreadsheet formula injection: any text starting with =, +, -, @,
 * tab, or carriage return (even after leading spaces) is prefixed with `'`
 * and stored as plain text.
 */
export function sanitizeSpreadsheetText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.length === 0) return '';
  const leadingStripped = str.replace(/^[\t\r ]+/, '');
  if (
    /^[=+\-@]/.test(str) ||
    /^[\t\r]/.test(str) ||
    /^[=+\-@]/.test(leadingStripped)
  ) {
    return `'${str}`;
  }
  return str;
}

type ExcelCellSpec =
  | { kind: 'text'; value: string }
  | { kind: 'number'; value: number; numFmt: string }
  | { kind: 'date'; value: Date; numFmt: string }
  | { kind: 'empty' };

const textCell = (val: unknown): ExcelCellSpec => ({
  kind: 'text',
  value: sanitizeSpreadsheetText(val),
});

const intCell = (n: number): ExcelCellSpec => ({
  kind: 'number',
  value: Math.round(Number(n) || 0),
  numFmt: '0',
});

const hoursCell = (n: number): ExcelCellSpec => ({
  kind: 'number',
  value: Math.round((Number(n) || 0) * 100) / 100,
  numFmt: '0.00',
});

const plainDateCell = (ymd: string | null | undefined): ExcelCellSpec => {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return { kind: 'empty' };
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  return {
    kind: 'date',
    value: new Date(Date.UTC(y, m - 1, d, 0, 0, 0)),
    numFmt: 'yyyy-mm-dd',
  };
};

const dateTimeCell = (isoOrDate: string | Date | null | undefined): ExcelCellSpec => {
  if (!isoOrDate) return { kind: 'empty' };
  const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(dt.getTime())) return textCell(String(isoOrDate));
  return {
    kind: 'date',
    value: dt,
    numFmt: 'yyyy-mm-dd hh:mm',
  };
};

function buildSheet(headers: string[], rows: ExcelCellSpec[][]): XLSX.WorkSheet {
  const aoa: Array<Array<XLSX.CellObject | undefined>> = [];

  aoa.push(
    headers.map((h) => ({
      t: 's',
      v: sanitizeSpreadsheetText(h),
    }))
  );

  for (const row of rows) {
    aoa.push(
      row.map((cell) => {
        if (cell.kind === 'number') {
          return { t: 'n', v: cell.value, z: cell.numFmt };
        }
        if (cell.kind === 'date') {
          return { t: 'd', v: cell.value, z: cell.numFmt };
        }
        if (cell.kind === 'empty') {
          return undefined;
        }
        return { t: 's', v: cell.value };
      })
    );
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  const colWidths = headers.map((h) => Math.max(12, h.length + 3));
  for (const row of rows) {
    row.forEach((cell, idx) => {
      let len = 10;
      if (cell.kind === 'text') len = cell.value.length + 2;
      else if (cell.kind === 'number') len = String(cell.value).length + 4;
      else if (cell.kind === 'date') len = cell.numFmt.length + 2;
      else if (cell.kind === 'empty') len = 4;
      if (len > colWidths[idx]) {
        colWidths[idx] = Math.min(55, len);
      }
    });
  }

  ws['!cols'] = colWidths.map((wch) => ({ wch }));
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  ws['!views'] = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];

  return ws;
}

// ──────────────────────────────────────────────────────────────────────────────
// SELF-CONTAINED OOXML FROZEN HEADER ROW INJECTOR (for SheetJS xlsx buffers)
// ──────────────────────────────────────────────────────────────────────────────

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

function readZipEntries(zipBuf: Buffer): ZipEntry[] {
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const entries: ZipEntry[] = [];
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (zipBuf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = zipBuf.readUInt16LE(ptr + 10);
    const compSize = zipBuf.readUInt32LE(ptr + 20);
    const nameLen = zipBuf.readUInt16LE(ptr + 28);
    const extraLen = zipBuf.readUInt16LE(ptr + 30);
    const commentLen = zipBuf.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(ptr + 42);
    const name = zipBuf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = zipBuf.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? zlib.inflateRawSync(rawSlice) : Buffer.from(rawSlice);

    entries.push({ name, data });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function buildZipBuffer(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const now = new Date();
  const dosTime =
    (((now.getUTCHours() & 0x1f) << 11) |
      ((now.getUTCMinutes() & 0x3f) << 5) |
      (Math.floor(now.getUTCSeconds() / 2) & 0x1f)) &
    0xffff;
  const dosDate =
    ((((Math.max(1980, now.getUTCFullYear()) - 1980) & 0x7f) << 9) |
      (((now.getUTCMonth() + 1) & 0x0f) << 5) |
      (now.getUTCDate() & 0x1f)) &
    0xffff;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const uncompressed = entry.data;
    const compressed = zlib.deflateRawSync(uncompressed);
    const crc = crc32(uncompressed);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}

function finalizeWorkbookWithFrozenHeader(wb: XLSX.WorkBook): Buffer {
  const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const rawBuf = Buffer.isBuffer(out) ? out : Buffer.from(out);
  const entries = readZipEntries(rawBuf);
  if (entries.length === 0) return rawBuf;

  const updated = entries.map((entry) => {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/i.test(entry.name)) {
      return entry;
    }
    const xml = entry.data.toString('utf8');
    if (xml.includes('state="frozen"')) {
      return entry;
    }
    const patched = xml.replace(
      /<sheetView\s+workbookViewId="0"\s*\/>/,
      '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>'
    );
    return { name: entry.name, data: Buffer.from(patched, 'utf8') };
  });

  return buildZipBuffer(updated);
}

// ──────────────────────────────────────────────────────────────────────────────
// LEGACY MONTHLY EXCEL GENERATOR (kept compatible, patrol content removed)
// ──────────────────────────────────────────────────────────────────────────────

export function generateClientMonthlyReportExcel(data: MonthlyReportExportData): Buffer {
  const wb = XLSX.utils.book_new();

  // 1. Executive Summary
  const summaryRows = [
    ['REGION SECURITY GUARDING - MONTHLY CLIENT PERFORMANCE REPORT'],
    ['Approved hours only'],
    ['Client Name:', sanitizeSpreadsheetText(data.clientName)],
    ['Client Code:', sanitizeSpreadsheetText(data.clientCode)],
    ['Report Period:', sanitizeSpreadsheetText(data.month)],
    ['Report Generated (UTC):', new Date().toISOString()],
    [],
    ['METRIC', 'VALUE'],
    ['Total Delivered Hours (Approved hours only)', Number(data.totalHours.toFixed(2))],
    ['Total Completed Shifts (Approved)', data.totalShifts],
    ['Total Approved Security Incidents', data.totalIncidents],
    [],
    ['BRANCH BREAKDOWN (Approved hours only)'],
    ['Branch Name', 'Delivered Hours (Approved)', 'Shifts', 'Approved Incidents'],
    ...data.branches.map((b) => [
      sanitizeSpreadsheetText(b.name),
      Number(b.hours.toFixed(2)),
      b.shifts,
      b.incidents,
    ]),
  ];
  const summaryWs = XLSX.utils.aoa_to_sheet(summaryRows);
  summaryWs['!cols'] = [{ wch: 42 }, { wch: 24 }, { wch: 14 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Executive Summary');

  // 2. Attendance Logs
  const attendanceRows = [
    ['Approved hours only'],
    ['Branch', 'Guard Name', 'Shift', 'Date / Clock In', 'Clock Out', 'Approved Hours', 'Status'],
    ...data.attendances.map((a) => [
      sanitizeSpreadsheetText(a.branch),
      sanitizeSpreadsheetText(a.guard),
      sanitizeSpreadsheetText(a.shift),
      sanitizeSpreadsheetText(a.clockIn),
      sanitizeSpreadsheetText(a.clockOut || 'N/A'),
      Number(a.hours.toFixed(2)),
      sanitizeSpreadsheetText(a.status),
    ]),
  ];
  const attWs = XLSX.utils.aoa_to_sheet(attendanceRows);
  attWs['!cols'] = [
    { wch: 24 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 16 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, attWs, 'Attendance Logs');

  // 3. Approved Incidents
  const incidentRows = [
    ['Incident Ref', 'Category', 'Severity', 'Title', 'Branch', 'Reporting Guard', 'Time of Event (UTC)', 'Approved Date (UTC)'],
    ...data.incidents.map((i) => [
      sanitizeSpreadsheetText(i.reference),
      sanitizeSpreadsheetText(i.category),
      sanitizeSpreadsheetText(i.severity.toUpperCase()),
      sanitizeSpreadsheetText(i.title),
      sanitizeSpreadsheetText(i.branch),
      sanitizeSpreadsheetText(i.guard),
      sanitizeSpreadsheetText(i.date),
      sanitizeSpreadsheetText(i.approvedAt || 'N/A'),
    ]),
  ];
  const incidentWs = XLSX.utils.aoa_to_sheet(incidentRows);
  incidentWs['!cols'] = [
    { wch: 18 },
    { wch: 24 },
    { wch: 12 },
    { wch: 30 },
    { wch: 24 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, incidentWs, 'Approved Incidents');

  const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.isBuffer(out) ? out : Buffer.from(out);
}

// ──────────────────────────────────────────────────────────────────────────────
// NEW OPERATIONAL REPORTS EXCEL EXPORTS (Daily / Weekly / Monthly)
// Sheets: Summary, Working time, Security log, Incidents, Exceptions, Breakdown
// ──────────────────────────────────────────────────────────────────────────────

function appendSecurityLogSheet(
  wb: XLSX.WorkBook,
  available: boolean,
  unavailableReason: string | undefined,
  entries: DailyReportResponse['security_log']['entries']
): void {
  if (!available) {
    const ws = buildSheet(
      ['Status', 'Reason'],
      [[textCell('Unavailable'), textCell(unavailableReason || 'Occurrence Book plugin is disabled')]]
    );
    XLSX.utils.book_append_sheet(wb, ws, 'Security log');
    return;
  }

  const ws = buildSheet(
    ['Date', 'Time (UTC)', 'Local Time', 'Branch', 'Type', 'Guard Name', 'Narrative', 'Attachments'],
    entries.map((e) => [
      plainDateCell(e.time.slice(0, 10)),
      dateTimeCell(e.time),
      textCell(e.local_time),
      textCell(e.branch_name),
      textCell(e.type_label || e.type),
      textCell(e.guard_name),
      textCell(e.narrative),
      intCell(e.attachments.length),
    ])
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Security log');
}

function appendIncidentsSheet(
  wb: XLSX.WorkBook,
  incidents: DailyReportResponse['incidents']
): void {
  const ws = buildSheet(
    [
      'Date',
      'Time (UTC)',
      'Local Time',
      'Incident Ref',
      'Branch',
      'Category',
      'Severity',
      'Status',
      'Title',
      'Short Description',
      'Photos Count',
    ],
    incidents.map((inc) => [
      plainDateCell(inc.date),
      dateTimeCell(inc.time),
      textCell(inc.local_time),
      textCell(inc.incident_number),
      textCell(inc.branch_name),
      textCell(inc.category),
      textCell(inc.severity.toUpperCase()),
      textCell(inc.status.toUpperCase()),
      textCell(inc.title),
      textCell(inc.short_description),
      intCell(inc.photos.length),
    ])
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Incidents');
}

function appendExceptionsSheet(
  wb: XLSX.WorkBook,
  exceptions: DailyReportResponse['exceptions']
): void {
  const ws = buildSheet(
    [
      'Date',
      'Branch',
      'Exception Type',
      'Guard Name',
      'Shift',
      'Scheduled Start',
      'Scheduled End',
      'Actual Clock In (UTC)',
      'Late (mins)',
    ],
    exceptions.map((ex) => [
      plainDateCell(ex.date),
      textCell(ex.branch_name),
      textCell(ex.type),
      textCell(ex.guard_name),
      textCell(ex.shift_name),
      textCell(ex.scheduled_start || ''),
      textCell(ex.scheduled_end || ''),
      ex.actual_clock_in ? dateTimeCell(ex.actual_clock_in) : { kind: 'empty' },
      ex.late_minutes !== null ? intCell(ex.late_minutes) : { kind: 'empty' },
    ])
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Exceptions');
}

/**
 * Generates Daily Operational Excel workbook.
 */
export function generateClientDailyReportExcel(
  client: { name: string; code: string },
  report: DailyReportResponse
): Buffer {
  const wb = XLSX.utils.book_new();

  // 1. Summary
  const summaryRows: ExcelCellSpec[][] = [
    [textCell('Company'), textCell('Region Security Guarding'), textCell('Operational report, not an invoice')],
    [textCell('Client Name'), textCell(client.name), textCell(client.code)],
    [textCell('Branch'), textCell(report.branch_name), textCell('')],
    [textCell('Report Type'), textCell('Daily'), textCell('')],
    [textCell('Date'), plainDateCell(report.date), textCell(report.isPartial ? 'Partial (today so far)' : 'Final')],
    [textCell('Generated At (UTC)'), dateTimeCell(report.generatedAt), textCell('')],
    [textCell('Shifts Planned'), intCell(report.summary.shifts_planned), textCell('')],
    [textCell('Shifts Delivered'), intCell(report.summary.shifts_delivered), textCell('')],
    [textCell('Hours on Site'), hoursCell(report.summary.hours_on_site), textCell('')],
    [textCell('Guards on Duty'), intCell(report.summary.guards_on_duty), textCell('')],
    [textCell('Late Count'), intCell(report.summary.late_count), textCell('')],
    [textCell('Absent Count'), intCell(report.summary.absent_count), textCell('')],
    [
      textCell('Security Log Entries'),
      intCell(report.summary.log_entries),
      textCell(report.security_log_available ? 'Available' : report.security_log_unavailable_reason || 'Unavailable'),
    ],
    [textCell('Approved/Closed Incidents'), intCell(report.summary.incidents), textCell('')],
  ];
  XLSX.utils.book_append_sheet(wb, buildSheet(['Metric', 'Value', 'Notes'], summaryRows), 'Summary');

  // 2. Working time (daily only: one row per guard shift)
  const workingRows: ExcelCellSpec[][] = report.working_time.map((w) => [
    plainDateCell(w.date),
    textCell(w.branch_name),
    textCell(w.guard_name),
    textCell(w.shift_name),
    textCell(w.scheduled_start || ''),
    textCell(w.scheduled_end || ''),
    dateTimeCell(w.actual_clock_in),
    dateTimeCell(w.actual_clock_out),
    textCell(w.local_clock_in || ''),
    textCell(w.local_clock_out || ''),
    hoursCell(w.hours_on_site),
    textCell(w.status),
    w.late_minutes !== null ? intCell(w.late_minutes) : { kind: 'empty' },
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      [
        'Date',
        'Branch',
        'Guard Name',
        'Shift',
        'Scheduled Start',
        'Scheduled End',
        'Clock In (UTC)',
        'Clock Out (UTC)',
        'Local Clock In',
        'Local Clock Out',
        'Hours on Site',
        'Status',
        'Late (mins)',
      ],
      workingRows
    ),
    'Working time'
  );

  // 3. Security log
  appendSecurityLogSheet(
    wb,
    report.security_log.available,
    report.security_log.unavailable_reason,
    report.security_log.entries
  );

  // 4. Incidents
  appendIncidentsSheet(wb, report.incidents);

  // 5. Exceptions
  appendExceptionsSheet(wb, report.exceptions);

  // 6. Breakdown (by branch)
  const breakdownRows: ExcelCellSpec[][] = report.branches.map((b) => [
    textCell(b.branch_name),
    textCell(b.timezone),
    intCell(b.summary.shifts_planned),
    intCell(b.summary.shifts_delivered),
    hoursCell(b.summary.hours_on_site),
    intCell(b.summary.guards_on_duty),
    intCell(b.summary.late_count),
    intCell(b.summary.absent_count),
    intCell(b.summary.log_entries),
    intCell(b.summary.incidents),
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      [
        'Branch',
        'Timezone',
        'Shifts Planned',
        'Shifts Delivered',
        'Hours on Site',
        'Guards on Duty',
        'Late Count',
        'Absent Count',
        'Log Entries',
        'Incidents',
      ],
      breakdownRows
    ),
    'Breakdown'
  );

  return finalizeWorkbookWithFrozenHeader(wb);
}

/**
 * Helper to collapse working time rows into one row per guard and day for weekly & monthly Excel exports.
 */
function buildGuardDayWorkingRows(dailyReports: DailyReportResponse[]): ExcelCellSpec[][] {
  const grouped = new Map<
    string,
    {
      date: string;
      branchName: string;
      guardName: string;
      hoursOnSite: number;
      shiftsCount: number;
      lateCount: number;
      absentCount: number;
      statuses: Set<string>;
    }
  >();

  for (const dayRep of dailyReports) {
    for (const w of dayRep.working_time) {
      const key = `${w.date}::${w.branch_id}::${w.guard_name}`;
      let agg = grouped.get(key);
      if (!agg) {
        agg = {
          date: w.date,
          branchName: w.branch_name,
          guardName: w.guard_name,
          hoursOnSite: 0,
          shiftsCount: 0,
          lateCount: 0,
          absentCount: 0,
          statuses: new Set<string>(),
        };
        grouped.set(key, agg);
      }
      agg.hoursOnSite = Math.round((agg.hoursOnSite + w.hours_on_site) * 100) / 100;
      agg.shiftsCount += 1;
      if (w.status === 'LATE' || (w.late_minutes !== null && w.late_minutes > 15)) {
        agg.lateCount += 1;
      }
      if (w.status === 'NOT_WORKED') {
        agg.absentCount += 1;
      }
      agg.statuses.add(w.status);
    }
  }

  return Array.from(grouped.values()).map((g) => [
    plainDateCell(g.date),
    textCell(g.branchName),
    textCell(g.guardName),
    hoursCell(g.hoursOnSite),
    intCell(g.shiftsCount),
    intCell(g.lateCount),
    intCell(g.absentCount),
    textCell(Array.from(g.statuses).join(', ')),
  ]);
}

/**
 * Generates Weekly Operational Excel workbook.
 */
export function generateClientWeeklyReportExcel(
  client: { name: string; code: string },
  report: WeeklyReportResponse,
  dailyReports: DailyReportResponse[]
): Buffer {
  const wb = XLSX.utils.book_new();

  // 1. Summary
  const summaryRows: ExcelCellSpec[][] = [
    [textCell('Company'), textCell('Region Security Guarding'), textCell('Operational report, not an invoice')],
    [textCell('Client Name'), textCell(client.name), textCell(client.code)],
    [textCell('Branch'), textCell(report.branch_name), textCell('')],
    [textCell('Report Type'), textCell('Weekly (Mon-Sun)'), textCell(report.isPartial ? 'Partial (current week)' : 'Final')],
    [textCell('Week Start'), plainDateCell(report.week_start), textCell('')],
    [textCell('Week End'), plainDateCell(report.week_end), textCell('')],
    [textCell('Generated At (UTC)'), dateTimeCell(report.generatedAt), textCell('')],
    [textCell('Shifts Planned'), intCell(report.summary.shifts_planned), textCell('')],
    [textCell('Shifts Delivered'), intCell(report.summary.shifts_delivered), textCell('')],
    [textCell('Hours on Site'), hoursCell(report.summary.hours_on_site), textCell('')],
    [textCell('Guards on Duty'), intCell(report.summary.guards_on_duty), textCell('')],
    [textCell('Late Count'), intCell(report.summary.late_count), textCell('')],
    [textCell('Absent Count'), intCell(report.summary.absent_count), textCell('')],
    [
      textCell('Security Log Entries'),
      intCell(report.summary.log_entries),
      textCell(report.log_entries_by_type.available ? 'Available' : report.log_entries_by_type.unavailable_reason || 'Unavailable'),
    ],
    [textCell('Approved/Closed Incidents'), intCell(report.summary.incidents), textCell('')],
  ];
  XLSX.utils.book_append_sheet(wb, buildSheet(['Metric', 'Value', 'Notes'], summaryRows), 'Summary');

  // 2. Working time (weekly: one row per guard and day)
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      ['Date', 'Branch', 'Guard Name', 'Hours on Site', 'Shifts Count', 'Late Count', 'Absent Count', 'Statuses'],
      buildGuardDayWorkingRows(dailyReports)
    ),
    'Working time'
  );

  // 3. Security log
  const allLogEntries = dailyReports.flatMap((d) => d.security_log.entries);
  appendSecurityLogSheet(
    wb,
    report.log_entries_by_type.available,
    report.log_entries_by_type.unavailable_reason,
    allLogEntries
  );

  // 4. Incidents
  appendIncidentsSheet(wb, report.incidents);

  // 5. Exceptions
  appendExceptionsSheet(wb, report.exceptions);

  // 6. Breakdown (days)
  const breakdownRows: ExcelCellSpec[][] = report.days.map((d) => [
    plainDateCell(d.date),
    textCell(d.isPartial ? 'Yes' : 'No'),
    intCell(d.summary.shifts_planned),
    intCell(d.summary.shifts_delivered),
    hoursCell(d.summary.hours_on_site),
    intCell(d.summary.guards_on_duty),
    intCell(d.summary.late_count),
    intCell(d.summary.absent_count),
    intCell(d.summary.log_entries),
    intCell(d.summary.incidents),
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      [
        'Date',
        'Partial',
        'Shifts Planned',
        'Shifts Delivered',
        'Hours on Site',
        'Guards on Duty',
        'Late Count',
        'Absent Count',
        'Log Entries',
        'Incidents',
      ],
      breakdownRows
    ),
    'Breakdown'
  );

  return finalizeWorkbookWithFrozenHeader(wb);
}

/**
 * Generates Monthly Operational Excel workbook.
 */
export function generateClientMonthlyOperationalExcel(
  client: { name: string; code: string },
  report: MonthlyReportResponse,
  dailyReports: DailyReportResponse[]
): Buffer {
  const wb = XLSX.utils.book_new();
  const cmp = report.previous_month_comparison;

  // 1. Summary
  const summaryRows: ExcelCellSpec[][] = [
    [textCell('Company'), textCell('Region Security Guarding'), textCell('Operational report, not an invoice')],
    [textCell('Client Name'), textCell(client.name), textCell(client.code)],
    [textCell('Branch'), textCell(report.branch_name), textCell('')],
    [textCell('Report Type'), textCell('Monthly'), textCell(report.isPartial ? 'Partial (current month)' : 'Final')],
    [textCell('Month'), textCell(report.month), textCell('')],
    [textCell('Period Start'), plainDateCell(report.start_date), textCell('')],
    [textCell('Period End'), plainDateCell(report.end_date), textCell('')],
    [textCell('Generated At (UTC)'), dateTimeCell(report.generatedAt), textCell('')],
    [textCell('Shifts Planned'), intCell(report.summary.shifts_planned), textCell('')],
    [textCell('Shifts Delivered'), intCell(report.summary.shifts_delivered), textCell('')],
    [textCell('Hours on Site'), hoursCell(report.summary.hours_on_site), textCell('')],
    [textCell('Guards on Duty'), intCell(report.summary.guards_on_duty), textCell('')],
    [textCell('Late Count'), intCell(report.summary.late_count), textCell('')],
    [textCell('Absent Count'), intCell(report.summary.absent_count), textCell('')],
    [
      textCell('Security Log Entries'),
      intCell(report.summary.log_entries),
      textCell(report.log_entries_by_type.available ? 'Available' : report.log_entries_by_type.unavailable_reason || 'Unavailable'),
    ],
    [textCell('Approved/Closed Incidents'), intCell(report.summary.incidents), textCell('')],
    [textCell(`vs Previous Month (${cmp.previous_month}) - Hours on Site Delta`), hoursCell(cmp.hours_on_site.delta), cmp.hours_on_site.percent_change !== null ? hoursCell(cmp.hours_on_site.percent_change) : textCell('N/A')],
    [textCell(`vs Previous Month (${cmp.previous_month}) - Late Delta`), intCell(cmp.late.delta), cmp.late.percent_change !== null ? hoursCell(cmp.late.percent_change) : textCell('N/A')],
    [textCell(`vs Previous Month (${cmp.previous_month}) - Absent Delta`), intCell(cmp.absent.delta), cmp.absent.percent_change !== null ? hoursCell(cmp.absent.percent_change) : textCell('N/A')],
    [textCell(`vs Previous Month (${cmp.previous_month}) - Incidents Delta`), intCell(cmp.incidents.delta), cmp.incidents.percent_change !== null ? hoursCell(cmp.incidents.percent_change) : textCell('N/A')],
  ];
  XLSX.utils.book_append_sheet(wb, buildSheet(['Metric', 'Value', 'Notes / % Change'], summaryRows), 'Summary');

  // 2. Working time (monthly: one row per guard and day)
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      ['Date', 'Branch', 'Guard Name', 'Hours on Site', 'Shifts Count', 'Late Count', 'Absent Count', 'Statuses'],
      buildGuardDayWorkingRows(dailyReports)
    ),
    'Working time'
  );

  // 3. Security log
  const allLogEntries = dailyReports.flatMap((d) => d.security_log.entries);
  appendSecurityLogSheet(
    wb,
    report.log_entries_by_type.available,
    report.log_entries_by_type.unavailable_reason,
    allLogEntries
  );

  // 4. Incidents
  appendIncidentsSheet(wb, report.incidents);

  // 5. Exceptions
  appendExceptionsSheet(wb, report.exceptions);

  // 6. Breakdown (weeks and days)
  const breakdownRows: ExcelCellSpec[][] = [
    ...report.weeks.map((w) => [
      textCell('Week'),
      textCell(`Week ${w.week_number}`),
      plainDateCell(w.start_date),
      plainDateCell(w.end_date),
      intCell(w.days_count),
      textCell(w.isPartial ? 'Yes' : 'No'),
      textCell(w.partial_reasons.join(', ')),
      intCell(w.summary.shifts_planned),
      intCell(w.summary.shifts_delivered),
      hoursCell(w.summary.hours_on_site),
      intCell(w.summary.late_count),
      intCell(w.summary.absent_count),
      intCell(w.summary.log_entries),
      intCell(w.summary.incidents),
    ]),
    ...report.days.map((d) => [
      textCell('Day'),
      plainDateCell(d.date),
      plainDateCell(d.date),
      plainDateCell(d.date),
      intCell(1),
      textCell(d.isPartial ? 'Yes' : 'No'),
      textCell(d.isPartial ? 'current_period' : ''),
      intCell(d.summary.shifts_planned),
      intCell(d.summary.shifts_delivered),
      hoursCell(d.summary.hours_on_site),
      intCell(d.summary.late_count),
      intCell(d.summary.absent_count),
      intCell(d.summary.log_entries),
      intCell(d.summary.incidents),
    ]),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      [
        'Level',
        'Period',
        'Start Date',
        'End Date',
        'Days',
        'Partial',
        'Partial Reason',
        'Shifts Planned',
        'Shifts Delivered',
        'Hours on Site',
        'Late Count',
        'Absent Count',
        'Log Entries',
        'Incidents',
      ],
      breakdownRows
    ),
    'Breakdown'
  );

  return finalizeWorkbookWithFrozenHeader(wb);
}
