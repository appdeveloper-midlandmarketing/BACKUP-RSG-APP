import * as XLSX from 'xlsx';

export interface MonthlyReportExportData {
  clientName: string;
  clientCode: string;
  month: string;
  totalHours: number;
  totalShifts: number;
  totalPatrolScans: number;
  totalIncidents: number;
  branches: Array<{
    name: string;
    address: string | null;
    hours: number;
    shifts: number;
    patrols: number;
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
  patrolScans: Array<{
    branch: string;
    checkpoint: string;
    guard: string;
    scanTime: string;
    verified: string;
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

export function generateClientMonthlyReportExcel(data: MonthlyReportExportData): Buffer {
  const wb = XLSX.utils.book_new();

  // 1. Overview Sheet
  const summaryRows = [
    ['REGION SECURITY GUARDING - MONTHLY CLIENT PERFORMANCE REPORT'],
    ['Approved hours only'],
    ['Client Name:', data.clientName],
    ['Client Code:', data.clientCode],
    ['Report Period:', data.month],
    ['Report Generated (UTC):', new Date().toISOString()],
    [],
    ['METRIC', 'VALUE'],
    ['Total Delivered Hours (Approved hours only)', data.totalHours.toFixed(2)],
    ['Total Completed Shifts (Approved)', data.totalShifts],
    ['Total Verified Patrol Scans', data.totalPatrolScans],
    ['Total Approved Security Incidents', data.totalIncidents],
    [],
    ['BRANCH BREAKDOWN (Approved hours only)'],
    ['Branch Name', 'Address', 'Delivered Hours (Approved)', 'Shifts', 'Patrol Scans', 'Approved Incidents'],
    ...data.branches.map((b) => [
      b.name,
      b.address || 'N/A',
      b.hours.toFixed(2),
      b.shifts,
      b.patrols,
      b.incidents,
    ]),
  ];
  const summaryWs = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Executive Summary');

  // 2. Attendance & Hours Sheet
  const attendanceRows = [
    ['Approved hours only'],
    ['Branch', 'Guard Name', 'Shift', 'Date / Clock In', 'Clock Out', 'Approved Hours', 'Status'],
    ...data.attendances.map((a) => [
      a.branch,
      a.guard,
      a.shift,
      a.clockIn,
      a.clockOut || 'N/A',
      a.hours.toFixed(2),
      a.status,
    ]),
  ];
  const attWs = XLSX.utils.aoa_to_sheet(attendanceRows);
  XLSX.utils.book_append_sheet(wb, attWs, 'Attendance Logs');

  // 3. Patrol Checkpoints Sheet
  const patrolRows = [
    ['Branch', 'Checkpoint Name', 'Guard Name', 'Scan Time (UTC)', 'Verification Status'],
    ...data.patrolScans.map((p) => [p.branch, p.checkpoint, p.guard, p.scanTime, p.verified]),
    [],
    ['Note: A QR scan confirms the physical scan event at the checkpoint, not all site conditions.'],
  ];
  const patrolWs = XLSX.utils.aoa_to_sheet(patrolRows);
  XLSX.utils.book_append_sheet(wb, patrolWs, 'Patrol Logs');

  // 4. Approved Incidents Sheet
  const incidentRows = [
    ['Incident Ref', 'Category', 'Severity', 'Title', 'Branch', 'Reporting Guard', 'Time of Event (UTC)', 'Approved Date (UTC)'],
    ...data.incidents.map((i) => [
      i.reference,
      i.category,
      i.severity.toUpperCase(),
      i.title,
      i.branch,
      i.guard,
      i.date,
      i.approvedAt || 'N/A',
    ]),
  ];
  const incidentWs = XLSX.utils.aoa_to_sheet(incidentRows);
  XLSX.utils.book_append_sheet(wb, incidentWs, 'Approved Incidents');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
