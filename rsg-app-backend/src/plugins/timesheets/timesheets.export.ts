import * as XLSX from 'xlsx';
import type { Timesheet, TimesheetDay } from './types';

export const TIMESHEET_EXPORT_LABEL = 'Approved hours only, not final payroll';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDayFlags(day: TimesheetDay): string {
  const flags: string[] = [];
  if (day.is_missing_checkout) flags.push('MISSING_CHECKOUT');
  if (day.is_system_generated_checkout) flags.push('SYSTEM_AUTO_CHECKOUT');
  if (day.is_corrected) flags.push('CORRECTED');
  if (day.is_leave_day) {
    flags.push(day.leave_is_half_day ? `LEAVE_HALF_DAY(${day.leave_type_name || day.leave_type || 'Leave'})` : `LEAVE(${day.leave_type_name || day.leave_type || 'Leave'})`);
  }
  return flags.join('; ');
}

/**
 * Generates a CSV export buffer for approved/locked timesheets.
 * Never calculates pay. Always includes the required disclaimer banner.
 */
export function generateTimesheetsCsv(timesheets: Timesheet[]): Buffer {
  const lines: string[] = [];

  lines.push([TIMESHEET_EXPORT_LABEL].map(escapeCsvCell).join(','));
  lines.push(['Generated At (UTC)', new Date().toISOString()].map(escapeCsvCell).join(','));
  lines.push('');

  // Weekly Summary Section
  lines.push(
    [
      'Employee Name',
      'Employee Email',
      'Branch',
      'Branch Timezone',
      'Week Start',
      'Week End',
      'Status',
      'Planned Hours',
      'Regular Hours',
      'Overtime Hours',
      'Actual Hours',
      'Break Deduction (mins)',
      'Lunch Deduction (mins)',
      'Leave Days',
      'System Check-outs',
      'Missing Check-outs',
      'Approved At (UTC)',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const ts of timesheets) {
    lines.push(
      [
        ts.user_name || ts.user_id,
        ts.user_email || '',
        ts.branch_name || 'Unassigned',
        ts.branch_timezone,
        ts.week_start,
        ts.week_end,
        ts.status,
        ts.total_planned_hours.toFixed(2),
        ts.total_regular_hours.toFixed(2),
        ts.total_overtime_hours.toFixed(2),
        ts.total_actual_hours.toFixed(2),
        ts.total_break_minutes,
        ts.total_lunch_deduction_minutes,
        ts.total_leave_days.toFixed(1),
        ts.system_checkout_count,
        ts.missing_checkout_count,
        ts.approved_at || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push(['DAILY BREAKDOWN', TIMESHEET_EXPORT_LABEL].map(escapeCsvCell).join(','));
  lines.push(
    [
      'Employee Name',
      'Branch',
      'Date',
      'Shift',
      'Shift Window (Branch TZ)',
      'Planned Hours',
      'Effective Check-In',
      'Effective Check-Out',
      'Break (mins)',
      'Lunch Deduction (mins)',
      'Regular Hours',
      'Overtime Hours',
      'Actual Hours',
      'Leave',
      'Flags',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const ts of timesheets) {
    for (const day of ts.days || []) {
      const checkIn = day.is_corrected ? day.corrected_check_in : day.actual_check_in;
      const checkOut = day.is_corrected ? day.corrected_check_out : day.actual_check_out;
      lines.push(
        [
          ts.user_name || ts.user_id,
          ts.branch_name || 'Unassigned',
          day.work_date,
          day.shift_name || 'Unscheduled',
          day.shift_start_time && day.shift_end_time ? `${day.shift_start_time}-${day.shift_end_time}` : '',
          day.planned_hours.toFixed(2),
          checkIn || '',
          checkOut || '',
          day.break_minutes,
          day.lunch_deduction_minutes,
          day.regular_hours.toFixed(2),
          day.overtime_hours.toFixed(2),
          day.actual_hours.toFixed(2),
          day.is_leave_day ? `${day.leave_type_name || day.leave_type || 'Leave'}${day.leave_is_half_day ? ' (Half)' : ''}` : '',
          formatDayFlags(day),
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  return Buffer.from(lines.join('\r\n'), 'utf8');
}

/**
 * Generates an Excel (.xlsx) workbook buffer for approved/locked timesheets.
 * Never calculates pay. Always includes the required disclaimer banner on both sheets.
 */
export function generateTimesheetsExcel(timesheets: Timesheet[]): Buffer {
  const wb = XLSX.utils.book_new();

  const summaryRows: unknown[][] = [
    ['REGION SECURITY GUARDING - WEEKLY TIMESHEETS EXPORT'],
    [TIMESHEET_EXPORT_LABEL],
    ['Generated At (UTC):', new Date().toISOString()],
    [],
    [
      'Employee Name',
      'Employee Email',
      'Branch',
      'Branch Timezone',
      'Week Start',
      'Week End',
      'Status',
      'Planned Hours',
      'Regular Hours',
      'Overtime Hours',
      'Actual Hours',
      'Break Deduction (mins)',
      'Lunch Deduction (mins)',
      'Leave Days',
      'System Check-outs',
      'Missing Check-outs',
      'Approved At (UTC)',
    ],
    ...timesheets.map((ts) => [
      ts.user_name || ts.user_id,
      ts.user_email || '',
      ts.branch_name || 'Unassigned',
      ts.branch_timezone,
      ts.week_start,
      ts.week_end,
      ts.status.toUpperCase(),
      Number(ts.total_planned_hours.toFixed(2)),
      Number(ts.total_regular_hours.toFixed(2)),
      Number(ts.total_overtime_hours.toFixed(2)),
      Number(ts.total_actual_hours.toFixed(2)),
      ts.total_break_minutes,
      ts.total_lunch_deduction_minutes,
      Number(ts.total_leave_days.toFixed(1)),
      ts.system_checkout_count,
      ts.missing_checkout_count,
      ts.approved_at || '',
    ]),
  ];

  const summaryWs = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Weekly Summary');

  const dailyRows: unknown[][] = [
    ['REGION SECURITY GUARDING - DAILY TIMESHEET BREAKDOWN'],
    [TIMESHEET_EXPORT_LABEL],
    [],
    [
      'Employee Name',
      'Branch',
      'Branch Timezone',
      'Week Start',
      'Date',
      'Shift',
      'Shift Window',
      'Planned Hours',
      'Effective Check-In',
      'Effective Check-Out',
      'Break (mins)',
      'Lunch Deduction (mins)',
      'Regular Hours',
      'Overtime Hours',
      'Actual Hours',
      'Leave',
      'Flags',
    ],
  ];

  for (const ts of timesheets) {
    for (const day of ts.days || []) {
      const checkIn = day.is_corrected ? day.corrected_check_in : day.actual_check_in;
      const checkOut = day.is_corrected ? day.corrected_check_out : day.actual_check_out;
      dailyRows.push([
        ts.user_name || ts.user_id,
        ts.branch_name || 'Unassigned',
        ts.branch_timezone,
        ts.week_start,
        day.work_date,
        day.shift_name || 'Unscheduled',
        day.shift_start_time && day.shift_end_time ? `${day.shift_start_time}-${day.shift_end_time}` : '',
        Number(day.planned_hours.toFixed(2)),
        checkIn || '',
        checkOut || '',
        day.break_minutes,
        day.lunch_deduction_minutes,
        Number(day.regular_hours.toFixed(2)),
        Number(day.overtime_hours.toFixed(2)),
        Number(day.actual_hours.toFixed(2)),
        day.is_leave_day ? `${day.leave_type_name || day.leave_type || 'Leave'}${day.leave_is_half_day ? ' (Half)' : ''}` : '',
        formatDayFlags(day),
      ]);
    }
  }

  const dailyWs = XLSX.utils.aoa_to_sheet(dailyRows);
  XLSX.utils.book_append_sheet(wb, dailyWs, 'Daily Breakdown');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
